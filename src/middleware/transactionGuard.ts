import { verifyTotpCode } from "../auth/totpService";
import { verifySmsCode } from "../auth/smsService";
import {
  getPending,
  registerFailedAttempt,
  markConfirmed,
  markCancelled,
} from "../services/pendingTransactionStore";
import { WalletProvider } from "../interfaces/WalletProvider";

export interface UserSecurityRecord {
  userId: string;
  totpEncryptedSecret: string | null;
  phoneNumber: string | null;
  preferred2faMethod: "totp" | "sms";
}

export class TwoFactorRequiredError extends Error {}
export class InvalidCodeError extends Error {}
export class TransactionExpiredError extends Error {}
export class TooManyAttemptsError extends Error {}

/**
 * The single choke point every fund-moving transaction must pass through.
 * No adapter's signAndBroadcast() should ever be called from anywhere
 * else in the codebase.
 *
 * The code is verified against the SPECIFIC pendingTxId, so a code that
 * was valid for one transfer cannot be replayed against another transfer,
 * even one created seconds later by the same user.
 */
export async function confirmTransactionWith2fa(params: {
  pendingTxId: string;
  code: string;
  user: UserSecurityRecord;
  adapter: WalletProvider;
}): Promise<{ txHash: string }> {
  const { pendingTxId, code, user, adapter } = params;

  const pending = getPending(pendingTxId);
  if (!pending || pending.userId !== user.userId) {
    throw new TwoFactorRequiredError("No matching pending transaction for this user.");
  }

  if (pending.status === "CANCELLED") {
    throw new TooManyAttemptsError("Too many failed code attempts; transaction was cancelled.");
  }
  if (pending.status === "EXPIRED") {
    throw new TransactionExpiredError("This transfer's 2FA window has expired. Start over.");
  }
  if (pending.status === "CONFIRMED") {
    // Idempotency guard: never double-broadcast.
    throw new Error("This transaction was already confirmed.");
  }

  const codeIsValid =
    user.preferred2faMethod === "totp"
      ? !!user.totpEncryptedSecret && verifyTotpCode(user.totpEncryptedSecret, code)
      : !!user.phoneNumber && verifySmsCode(user.phoneNumber, code);

  if (!codeIsValid) {
    const updated = registerFailedAttempt(pendingTxId);
    if (updated?.status === "CANCELLED") {
      throw new TooManyAttemptsError("Too many failed code attempts; transaction was cancelled.");
    }
    throw new InvalidCodeError("Invalid verification code.");
  }

  // Code is valid for THIS pendingTxId only — now, and only now, sign + broadcast.
  try {
    const txHash = await adapter.signAndBroadcast(pending.rawTx, pending.privateKeyRef);
    markConfirmed(pendingTxId);
    return { txHash };
  } catch (err) {
    // Signing/broadcast failed after a valid 2FA check — do not silently
    // leave this as AWAITING_2FA (that would let the same code be retried
    // against a network error). Cancel and force the client to rebuild.
    markCancelled(pendingTxId);
    throw err;
  }
}
