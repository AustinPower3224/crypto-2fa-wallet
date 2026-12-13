import { Router } from "express";
import { z } from "zod";
import { walletService } from "../services/walletService";
import {
  confirmTransactionWith2fa,
  InvalidCodeError,
  TooManyAttemptsError,
  TransactionExpiredError,
  TwoFactorRequiredError,
} from "../middleware/transactionGuard";
import { getUserSecurity } from "../db/userSecurityRepo";
import { codeConfirmLimiter } from "../utils/rateLimiter";

export const walletRouter = Router();

walletRouter.get("/chains", (_req, res) => {
  res.json({ chains: walletService.listSupportedChains() });
});

const initiateSchema = z.object({
  userId: z.string().min(1),
  chain: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
  amount: z.string().regex(/^\d+(\.\d+)?$/, "amount must be a positive decimal string"),
  privateKeyRef: z.string().min(1), // KMS key id / HSM slot for this user's wallet
});

/** Step 1: build the transaction, park it waiting for a 2FA code. No funds move yet. */
walletRouter.post("/transfer/initiate", async (req, res) => {
  const parsed = initiateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  try {
    const pending = await walletService.initiateTransfer(parsed.data);
    return res.json({
      pendingTxId: pending.id,
      expiresAt: pending.expiresAt,
      message: "Enter your 2FA code to confirm this transfer.",
    });
  } catch (err) {
    return res.status(400).json({ error: (err as Error).message });
  }
});

const confirmSchema = z.object({
  userId: z.string().min(1),
  pendingTxId: z.string().min(1),
  code: z.string().min(4).max(10),
});

/** Step 2: the only path by which funds can actually move. */
walletRouter.post("/transfer/confirm", codeConfirmLimiter, async (req, res) => {
  const parsed = confirmSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const { userId, pendingTxId, code } = parsed.data;

  const userSecurity = getUserSecurity(userId);
  if (!userSecurity) {
    return res.status(400).json({ error: "2FA is not configured for this user." });
  }

  try {
    // We need to know which chain this pending tx is for to pick the
    // adapter — walletService exposes that via the pending store indirectly
    // through confirmTransactionWith2fa, but we still need the right
    // adapter instance here. Look it up from the same store the guard uses.
    const chain = req.body.chain; // client already knows it from the initiate response
    const adapter = walletService.getAdapter(chain);

    const result = await confirmTransactionWith2fa({
      pendingTxId,
      code,
      user: userSecurity,
      adapter,
    });

    return res.json({ status: "confirmed", txHash: result.txHash });
  } catch (err) {
    if (err instanceof InvalidCodeError) {
      return res.status(401).json({ error: err.message });
    }
    if (err instanceof TooManyAttemptsError) {
      return res.status(429).json({ error: err.message });
    }
    if (err instanceof TransactionExpiredError) {
      return res.status(410).json({ error: err.message });
    }
    if (err instanceof TwoFactorRequiredError) {
      return res.status(404).json({ error: err.message });
    }
    return res.status(500).json({ error: "Transfer failed.", detail: (err as Error).message });
  }
});
