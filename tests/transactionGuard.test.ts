process.env.TOTP_ENCRYPTION_KEY =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcd";

import speakeasy from "speakeasy";
import { enrollTotp } from "../src/auth/totpService";
import { createPending } from "../src/services/pendingTransactionStore";
import {
  confirmTransactionWith2fa,
  InvalidCodeError,
  TooManyAttemptsError,
} from "../src/middleware/transactionGuard";
import { WalletProvider, RawTransaction } from "../src/interfaces/WalletProvider";

function fakeAdapter(): WalletProvider {
  return {
    chain: "testchain",
    validateAddress: () => true,
    getBalance: async () => "100",
    buildTransaction: async (from, to, amount) => ({
      chain: "testchain",
      from,
      to,
      amount,
      payload: {},
    }),
    signAndBroadcast: jest.fn(async () => "0xDEADBEEF"),
  };
}

describe("transactionGuard", () => {
  it("rejects an invalid code and does NOT call signAndBroadcast", async () => {
    const enrollment = await enrollTotp("guard-test@example.com");
    const adapter = fakeAdapter();
    const rawTx: RawTransaction = { chain: "testchain", from: "a", to: "b", amount: "1", payload: {} };
    const pending = createPending("user-1", "testchain", rawTx, "key-ref-1");

    await expect(
      confirmTransactionWith2fa({
        pendingTxId: pending.id,
        code: "000000",
        user: {
          userId: "user-1",
          totpEncryptedSecret: enrollment.encryptedSecret,
          phoneNumber: null,
          preferred2faMethod: "totp",
        },
        adapter,
      })
    ).rejects.toBeInstanceOf(InvalidCodeError);

    expect(adapter.signAndBroadcast).not.toHaveBeenCalled();
  });

  it("accepts a correct code and signs exactly once", async () => {
    const enrollment = await enrollTotp("guard-test-2@example.com");
    const adapter = fakeAdapter();
    const rawTx: RawTransaction = { chain: "testchain", from: "a", to: "b", amount: "1", payload: {} };
    const pending = createPending("user-2", "testchain", rawTx, "key-ref-2");

    const secretParam = new URL(enrollment.otpauthUrl).searchParams.get("secret")!;
    const code = speakeasy.totp({ secret: secretParam, encoding: "base32" });

    const result = await confirmTransactionWith2fa({
      pendingTxId: pending.id,
      code,
      user: {
        userId: "user-2",
        totpEncryptedSecret: enrollment.encryptedSecret,
        phoneNumber: null,
        preferred2faMethod: "totp",
      },
      adapter,
    });

    expect(result.txHash).toBe("0xDEADBEEF");
    expect(adapter.signAndBroadcast).toHaveBeenCalledTimes(1);

    // Re-confirming the same pendingTxId must fail (idempotency / no replay).
    await expect(
      confirmTransactionWith2fa({
        pendingTxId: pending.id,
        code,
        user: {
          userId: "user-2",
          totpEncryptedSecret: enrollment.encryptedSecret,
          phoneNumber: null,
          preferred2faMethod: "totp",
        },
        adapter,
      })
    ).rejects.toThrow();
  });

  it("cancels the pending tx after too many wrong attempts", async () => {
    const enrollment = await enrollTotp("guard-test-3@example.com");
    const adapter = fakeAdapter();
    const rawTx: RawTransaction = { chain: "testchain", from: "a", to: "b", amount: "1", payload: {} };
    const pending = createPending("user-3", "testchain", rawTx, "key-ref-3");

    const user = {
      userId: "user-3",
      totpEncryptedSecret: enrollment.encryptedSecret,
      phoneNumber: null,
      preferred2faMethod: "totp" as const,
    };

    for (let i = 0; i < 4; i++) {
      await expect(
        confirmTransactionWith2fa({ pendingTxId: pending.id, code: "000000", user, adapter })
      ).rejects.toBeInstanceOf(InvalidCodeError);
    }

    // 5th wrong attempt should trip MAX_CODE_ATTEMPTS and cancel.
    await expect(
      confirmTransactionWith2fa({ pendingTxId: pending.id, code: "000000", user, adapter })
    ).rejects.toBeInstanceOf(TooManyAttemptsError);

    // Even a correct code now should fail, since the tx is cancelled.
    const secretParam = new URL(enrollment.otpauthUrl).searchParams.get("secret")!;
    const validCode = speakeasy.totp({ secret: secretParam, encoding: "base32" });
    await expect(
      confirmTransactionWith2fa({ pendingTxId: pending.id, code: validCode, user, adapter })
    ).rejects.toBeInstanceOf(TooManyAttemptsError);
  });
});
