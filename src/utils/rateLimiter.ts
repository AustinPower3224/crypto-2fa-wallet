import rateLimit from "express-rate-limit";

/** Applies to enrollment / login — generous but bot-resistant. */
export const generalAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 50,
  standardHeaders: true,
  legacyHeaders: false,
});

/**
 * Applies specifically to the "confirm transfer with code" endpoint.
 * A 6-digit TOTP code has 1,000,000 combinations; without a tight limit
 * here it's brute-forceable well within the code's validity window.
 * This is in addition to the per-pendingTx MAX_CODE_ATTEMPTS cancel logic.
 */
export const codeConfirmLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many verification attempts. Wait a minute and try again." },
});

/** Applies to "send me an SMS code" — avoid turning this into an SMS bomb. */
export const smsSendLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 3,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many SMS requests. Try again later." },
});
