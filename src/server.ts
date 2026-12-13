import "dotenv/config";
import express from "express";
import helmet from "helmet";
import { authRouter } from "./routes/auth.routes";
import { walletRouter } from "./routes/wallet.routes";
import { generalAuthLimiter } from "./utils/rateLimiter";

const app = express();

app.use(helmet());
app.use(express.json());
app.use(generalAuthLimiter);

app.get("/health", (_req, res) => res.json({ status: "ok" }));

app.use("/auth", authRouter);
app.use("/wallet", walletRouter);

// Generic error handler — never leak stack traces to clients.
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: "Internal server error." });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`crypto-2fa-wallet listening on port ${PORT}`);
});
