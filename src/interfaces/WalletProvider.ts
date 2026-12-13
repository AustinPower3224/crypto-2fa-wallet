/**
 * Every supported blockchain implements this interface. The 2FA guard and
 * the rest of the app never talk to a specific chain SDK directly — only
 * through this contract. Add a new chain by writing one adapter class.
 */

export interface RawTransaction {
  chain: string;
  from: string;
  to: string;
  amount: string; // decimal string, smallest-unit-agnostic (adapter decides)
  /** Chain-specific unsigned payload (nonce, gas, UTXOs, etc.) */
  payload: Record<string, unknown>;
}

export interface WalletProvider {
  readonly chain: string;

  /** Returns the native-token balance for an address, as a decimal string. */
  getBalance(address: string): Promise<string>;

  /** Validates an address is well-formed for this chain. No network call. */
  validateAddress(address: string): boolean;

  /**
   * Builds an unsigned transaction. Does NOT touch any private key.
   * Safe to call before 2FA has been verified.
   */
  buildTransaction(from: string, to: string, amount: string): Promise<RawTransaction>;

  /**
   * Signs and broadcasts a previously-built transaction. This is the one
   * method that touches key material, and it must only ever be invoked
   * by transactionGuard AFTER a 2FA code has been verified for this
   * specific pending transaction.
   *
   * `privateKeyRef` is a reference/handle into your key store (KMS key id,
   * HSM slot, hardware wallet derivation path) — never a raw private key.
   */
  signAndBroadcast(rawTx: RawTransaction, privateKeyRef: string): Promise<string>; // returns tx hash
}
