import { v4 as uuidv4 } from "uuid";
import { RawTransaction } from "../interfaces/WalletProvider";

export type PendingStatus = "AWAITING_2FA" | "CONFIRMED" | "CANCELLED" | "EXPIRED";

export interface PendingTransaction {
  id: string;
  userId: string;
  chain: string;
  rawTx: RawTransaction;
  privateKeyRef: string;
  status: PendingStatus;
  attempts: number;
  createdAt: number;
  expiresAt: number;
}

const TTL_SECONDS = parseInt(process.env.PENDING_TX_TTL_SECONDS || "300", 10);
const MAX_ATTEMPTS = parseInt(process.env.MAX_CODE_ATTEMPTS || "5", 10);

/**
 * Holds transactions that have been built but not yet signed, while they
 * wait for a 2FA code. Swap this Map for a Redis hash or a DB table with a
 * TTL index in a multi-instance deployment — a pending tx must not survive
 * a server restart silently, and must not be confirmable from a different
 * instance than the one that created it unless state is shared.
 */
const store = new Map<string, PendingTransaction>();

export function createPending(
  userId: string,
  chain: string,
  rawTx: RawTransaction,
  privateKeyRef: string
): PendingTransaction {
  const now = Date.now();
  const pending: PendingTransaction = {
    id: uuidv4(),
    userId,
    chain,
    rawTx,
    privateKeyRef,
    status: "AWAITING_2FA",
    attempts: 0,
    createdAt: now,
    expiresAt: now + TTL_SECONDS * 1000,
  };
  store.set(pending.id, pending);
  return pending;
}

export function getPending(id: string): PendingTransaction | undefined {
  const pending = store.get(id);
  if (!pending) return undefined;

  if (pending.status === "AWAITING_2FA" && Date.now() > pending.expiresAt) {
    pending.status = "EXPIRED";
  }
  return pending;
}

export function registerFailedAttempt(id: string): PendingTransaction | undefined {
  const pending = store.get(id);
  if (!pending) return undefined;
  pending.attempts += 1;
  if (pending.attempts >= MAX_ATTEMPTS) {
    pending.status = "CANCELLED";
  }
  return pending;
}

export function markConfirmed(id: string): void {
  const pending = store.get(id);
  if (pending) pending.status = "CONFIRMED";
}

export function markCancelled(id: string): void {
  const pending = store.get(id);
  if (pending) pending.status = "CANCELLED";
}
