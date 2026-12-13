/**
 * Abstraction over wherever private key material actually lives.
 *
 * In production this should be backed by a real KMS/HSM (AWS KMS, GCP KMS,
 * HashiCorp Vault Transit, or a hardware wallet signer service). The point
 * of this interface is that `signAndBroadcast` in each adapter never
 * receives a raw private key — only an opaque `privateKeyRef` that this
 * class resolves into a signature, without ever exposing the key bytes to
 * the rest of the app.
 *
 * The `LocalDevKeyManager` below is for local development ONLY. It is
 * intentionally loud about that so nobody copy-pastes it into production.
 */

export interface KeyManager {
  /** Returns a signer capable of signing raw bytes for the given key ref. */
  getSigner(privateKeyRef: string): Promise<{ sign(message: Uint8Array): Promise<string> }>;
}

export class LocalDevKeyManager implements KeyManager {
  constructor() {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "LocalDevKeyManager must not be used in production. Wire up a real KMS/HSM provider."
      );
    }
  }

  async getSigner(privateKeyRef: string) {
    // Local dev only: privateKeyRef is an env var name pointing at a test key.
    // Replace this entire class with a KmsKeyManager / VaultKeyManager in prod.
    const { ethers } = await import("ethers");
    const rawKey = process.env[privateKeyRef];
    if (!rawKey) {
      throw new Error(`No dev key configured for ref "${privateKeyRef}"`);
    }
    const wallet = new ethers.Wallet(rawKey);
    return {
      async sign(message: Uint8Array) {
        return wallet.signMessage(message);
      },
    };
  }
}
