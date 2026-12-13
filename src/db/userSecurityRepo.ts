import { db } from "./client";
import { UserSecurityRecord } from "../middleware/transactionGuard";

interface UserSecurityRow {
  user_id: string;
  totp_encrypted_secret: string | null;
  phone_number: string | null;
  preferred_2fa_method: "totp" | "sms";
}

export function getUserSecurity(userId: string): UserSecurityRecord | null {
  const row = db
    .prepare<[string], UserSecurityRow>(
      "SELECT user_id, totp_encrypted_secret, phone_number, preferred_2fa_method FROM user_security WHERE user_id = ?"
    )
    .get(userId);

  if (!row) return null;

  return {
    userId: row.user_id,
    totpEncryptedSecret: row.totp_encrypted_secret,
    phoneNumber: row.phone_number,
    preferred2faMethod: row.preferred_2fa_method,
  };
}

export function saveTotpEnrollment(userId: string, encryptedSecret: string): void {
  db.prepare(
    `INSERT INTO user_security (user_id, totp_encrypted_secret, preferred_2fa_method, totp_enrolled_at)
     VALUES (?, ?, 'totp', ?)
     ON CONFLICT(user_id) DO UPDATE SET totp_encrypted_secret = excluded.totp_encrypted_secret,
                                         totp_enrolled_at = excluded.totp_enrolled_at`
  ).run(userId, encryptedSecret, Date.now());
}

export function setPreferredMethod(userId: string, method: "totp" | "sms"): void {
  db.prepare(
    `UPDATE user_security SET preferred_2fa_method = ? WHERE user_id = ?`
  ).run(method, userId);
}

export function savePhoneNumber(userId: string, phoneNumber: string): void {
  db.prepare(
    `INSERT INTO user_security (user_id, phone_number, preferred_2fa_method)
     VALUES (?, ?, 'sms')
     ON CONFLICT(user_id) DO UPDATE SET phone_number = excluded.phone_number`
  ).run(userId, phoneNumber);
}
