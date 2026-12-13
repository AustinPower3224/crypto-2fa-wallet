import speakeasy from "speakeasy";

process.env.TOTP_ENCRYPTION_KEY =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcd"; // 64 hex chars, test-only

import { enrollTotp, verifyTotpCode } from "../src/auth/totpService";

describe("totpService", () => {
  it("enrolls a user and verifies a freshly generated code", async () => {
    const enrollment = await enrollTotp("test@example.com");
    expect(enrollment.encryptedSecret).toBeTruthy();
    expect(enrollment.qrCodeDataUrl.startsWith("data:image/png;base64,")).toBe(true);

    // Decrypt-free check: generate a code the same way the user's authenticator
    // app would, using the otpauth url's secret param.
    const secretParam = new URL(enrollment.otpauthUrl).searchParams.get("secret")!;
    const code = speakeasy.totp({ secret: secretParam, encoding: "base32" });

    expect(verifyTotpCode(enrollment.encryptedSecret, code)).toBe(true);
  });

  it("rejects an incorrect code", async () => {
    const enrollment = await enrollTotp("test2@example.com");
    expect(verifyTotpCode(enrollment.encryptedSecret, "000000")).toBe(false);
  });
});
