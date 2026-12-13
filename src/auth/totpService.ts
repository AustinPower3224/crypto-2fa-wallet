import speakeasy from "speakeasy";
import QRCode from "qrcode";
import { encryptSecret, decryptSecret } from "../utils/crypto";

export interface TotpEnrollment {
  /** Encrypted — this is what you persist in the DB for the user. */
  encryptedSecret: string;
  /** Show this QR code to the user once, during enrollment, then discard. */
  qrCodeDataUrl: string;
  otpauthUrl: string;
}

const ISSUER = process.env.TOTP_ISSUER || "CryptoWallet2FA";

/** Call this once when a user enables 2FA. Never log or persist the raw secret. */
export async function enrollTotp(accountLabel: string): Promise<TotpEnrollment> {
  const secret = speakeasy.generateSecret({
    length: 20,
    name: `${ISSUER}:${accountLabel}`,
    issuer: ISSUER,
  });

  const qrCodeDataUrl = await QRCode.toDataURL(secret.otpauth_url!);

  return {
    encryptedSecret: encryptSecret(secret.base32),
    qrCodeDataUrl,
    otpauthUrl: secret.otpauth_url!,
  };
}

/**
 * Verifies a 6-digit code against the user's encrypted secret.
 * `window` allows a small amount of clock drift (1 step = 30s either side).
 */
export function verifyTotpCode(encryptedSecret: string, code: string, window = 1): boolean {
  const base32Secret = decryptSecret(encryptedSecret);
  return speakeasy.totp.verify({
    secret: base32Secret,
    encoding: "base32",
    token: code,
    window,
  });
}
