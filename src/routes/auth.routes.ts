import { Router } from "express";
import { z } from "zod";
import { enrollTotp } from "../auth/totpService";
import { sendSmsCode } from "../auth/smsService";
import { saveTotpEnrollment, savePhoneNumber } from "../db/userSecurityRepo";
import { generalAuthLimiter, smsSendLimiter } from "../utils/rateLimiter";

export const authRouter = Router();

const enrollTotpSchema = z.object({
  userId: z.string().min(1),
  accountLabel: z.string().min(1), // typically the user's email, shown in the authenticator app
});

authRouter.post("/2fa/totp/enroll", generalAuthLimiter, async (req, res) => {
  const parsed = enrollTotpSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const { userId, accountLabel } = parsed.data;
  const enrollment = await enrollTotp(accountLabel);
  saveTotpEnrollment(userId, enrollment.encryptedSecret);

  // Return the QR code for the user to scan NOW. It is not retrievable
  // again after this response — only the encrypted secret is persisted.
  return res.json({ qrCodeDataUrl: enrollment.qrCodeDataUrl });
});

const sendSmsSchema = z.object({
  userId: z.string().min(1),
  phoneNumber: z.string().min(8),
});

authRouter.post("/2fa/sms/send", smsSendLimiter, async (req, res) => {
  if (process.env.SMS_ENABLED !== "true") {
    return res.status(400).json({ error: "SMS 2FA is disabled on this server. Use TOTP instead." });
  }

  const parsed = sendSmsSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const { userId, phoneNumber } = parsed.data;
  savePhoneNumber(userId, phoneNumber);
  await sendSmsCode(phoneNumber);

  return res.json({ status: "sent" });
});
