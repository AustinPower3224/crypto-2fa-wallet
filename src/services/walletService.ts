import { WalletProvider } from "../interfaces/WalletProvider";
import { EthereumAdapter } from "../adapters/EthereumAdapter";
import { BitcoinAdapter } from "../adapters/BitcoinAdapter";
import { LocalDevKeyManager, KeyManager } from "./keyManager";
import { createPending, PendingTransaction } from "./pendingTransactionStore";

/**
 * Central registry mapping a chain name -> its WalletProvider adapter.
 * To support a new chain: write the adapter, register it here. Nothing
 * else in the app needs to change.
 */
export class WalletService {
  private adapters = new Map<string, WalletProvider>();

  constructor(keyManager: KeyManager) {
    this.adapters.set(
      "ethereum",
      new EthereumAdapter("ethereum", process.env.ETHEREUM_RPC_URL || "", keyManager)
    );
    // Any other EVM chain is the same adapter class, different RPC + chain name:
    // this.adapters.set("polygon", new EthereumAdapter("polygon", process.env.POLYGON_RPC_URL!, keyManager));

    this.adapters.set(
      "bitcoin",
      new BitcoinAdapter(process.env.BITCOIN_API_URL || "", keyManager)
    );
  }

  getAdapter(chain: string): WalletProvider {
    const adapter = this.adapters.get(chain);
    if (!adapter) {
      throw new Error(`Unsupported chain: "${chain}". Register an adapter for it first.`);
    }
    return adapter;
  }

  listSupportedChains(): string[] {
    return Array.from(this.adapters.keys());
  }

  /**
   * Step 1 of a transfer: build the unsigned tx and park it awaiting 2FA.
   * Does not touch any key material.
   */
  async initiateTransfer(params: {
    userId: string;
    chain: string;
    from: string;
    to: string;
    amount: string;
    privateKeyRef: string;
  }): Promise<PendingTransaction> {
    const { userId, chain, from, to, amount, privateKeyRef } = params;
    const adapter = this.getAdapter(chain);

    if (!adapter.validateAddress(to)) {
      throw new Error(`Invalid destination address for ${chain}`);
    }

    const balance = await adapter.getBalance(from);
    if (parseFloat(balance) < parseFloat(amount)) {
      throw new Error(`Insufficient balance: have ${balance}, need ${amount}`);
    }

    const rawTx = await adapter.buildTransaction(from, to, amount);
    return createPending(userId, chain, rawTx, privateKeyRef);
  }
}

// Default singleton wired with the local-dev key manager. Replace
// LocalDevKeyManager with your KMS-backed implementation for production
// and swap it in here (or via a DI container, if the app grows).
export const walletService = new WalletService(new LocalDevKeyManager());
