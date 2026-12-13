import crypto from "crypto";
import twilio from "twilio";
import { constantTimeEquals } from "../utils/crypto";

/**
 * Optional SMS OTP channel. Prefer TOTP (totpService.ts) — SMS is kept
 * here only for users/products that require it. SMS codes are short-lived
 * and single-use, stored only as a hash, never in plaintext.
 */

interface PendingSmsCode {
  codeHash: string;
  expiresAt: number;
  attempts: number;
}

// In-memory store keyed by phone number. Swap for Redis in a multi-instance
// deployment so codes survive across server processes.
const pendingCodes = new Map<string, PendingSmsCode>();

const CODE_TTL_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 5;

function hashCode(code: string, phone: string): string {
  return crypto.createHash("sha256").update(`${code}:${phone}`).digest("hex");
}

function getTwilioClient() {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!sid || !token) {
    throw new Error("Twilio credentials are not configured (TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN).");
  }
  return twilio(sid, token);
}

export async function sendSmsCode(phoneNumber: string): Promise<void> {
  const code = crypto.randomInt(100000, 999999).toString();
  pendingCodes.set(phoneNumber, {
    codeHash: hashCode(code, phoneNumber),
    expiresAt: Date.now() + CODE_TTL_MS,
    attempts: 0,
  });

  const client = getTwilioClient();
  await client.messages.create({
    to: phoneNumber,
    from: process.env.TWILIO_FROM_NUMBER,
    body: `Your verification code is ${code}. It expires in 5 minutes. Never share this code with anyone.`,
  });
}

export function verifySmsCode(phoneNumber: string, submittedCode: string): boolean {
  const entry = pendingCodes.get(phoneNumber);
  if (!entry) return false;

  if (Date.now() > entry.expiresAt) {
    pendingCodes.delete(phoneNumber);
    return false;
  }

  if (entry.attempts >= MAX_ATTEMPTS) {
    pendingCodes.delete(phoneNumber);
    return false;
  }

  entry.attempts += 1;

  const isValid = constantTimeEquals(hashCode(submittedCode, phoneNumber), entry.codeHash);
  if (isValid) {
    pendingCodes.delete(phoneNumber); // single use
  }
  return isValid;
}
