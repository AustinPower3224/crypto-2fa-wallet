import { RawTransaction, WalletProvider } from "../interfaces/WalletProvider";
import { KeyManager } from "../services/keyManager";

interface Utxo {
  txid: string;
  vout: number;
  value: number; // satoshis
}

/**
 * Minimal Bitcoin adapter using a block-explorer style REST API
 * (e.g. Blockstream's esplora API) for UTXO lookups and broadcast.
 * Swap `apiUrl` for your own node's RPC + a UTXO indexer in production.
 *
 * Real transaction construction/signing for Bitcoin needs a PSBT library
 * (e.g. bitcoinjs-lib). This file shows the shape of the adapter and the
 * UTXO selection logic; wire in bitcoinjs-lib's Psbt class where noted.
 */
export class BitcoinAdapter implements WalletProvider {
  readonly chain = "bitcoin";
  private apiUrl: string;
  private keyManager: KeyManager;

  constructor(apiUrl: string, keyManager: KeyManager) {
    this.apiUrl = apiUrl;
    this.keyManager = keyManager;
  }

  validateAddress(address: string): boolean {
    // Basic shape check for mainnet P2PKH/P2SH/Bech32. Use bitcoinjs-lib's
    // `address.toOutputScript` for a real validation in production.
    return /^(bc1|[13])[a-zA-HJ-NP-Z0-9]{25,62}$/.test(address);
  }

  async getBalance(address: string): Promise<string> {
    const utxos = await this.fetchUtxos(address);
    const totalSats = utxos.reduce((sum, u) => sum + u.value, 0);
    return (totalSats / 1e8).toFixed(8);
  }

  private async fetchUtxos(address: string): Promise<Utxo[]> {
    const res = await fetch(`${this.apiUrl}/address/${address}/utxo`);
    if (!res.ok) throw new Error(`Failed to fetch UTXOs: ${res.status}`);
    return res.json() as Promise<Utxo[]>;
  }

  async buildTransaction(from: string, to: string, amount: string): Promise<RawTransaction> {
    if (!this.validateAddress(to)) {
      throw new Error(`Invalid destination address for bitcoin: ${to}`);
    }

    const amountSats = Math.round(parseFloat(amount) * 1e8);
    const utxos = await this.fetchUtxos(from);

    // Naive largest-first coin selection with a flat fee estimate.
    // Replace with proper fee-rate-based estimation in production.
    const FLAT_FEE_SATS = 2000;
    const sorted = [...utxos].sort((a, b) => b.value - a.value);
    const selected: Utxo[] = [];
    let total = 0;
    for (const utxo of sorted) {
      selected.push(utxo);
      total += utxo.value;
      if (total >= amountSats + FLAT_FEE_SATS) break;
    }

    if (total < amountSats + FLAT_FEE_SATS) {
      throw new Error("Insufficient UTXOs to cover amount + fee");
    }

    const changeSats = total - amountSats - FLAT_FEE_SATS;

    return {
      chain: "bitcoin",
      from,
      to,
      amount,
      payload: {
        inputs: selected,
        outputs: [
          { address: to, valueSats: amountSats },
          ...(changeSats > 0 ? [{ address: from, valueSats: changeSats }] : []),
        ],
        feeSats: FLAT_FEE_SATS,
      },
    };
  }

  async signAndBroadcast(rawTx: RawTransaction, privateKeyRef: string): Promise<string> {
    // Wire this up with bitcoinjs-lib's Psbt:
    //   const psbt = new Psbt({ network });
    //   for (const input of rawTx.payload.inputs) psbt.addInput(...);
    //   for (const output of rawTx.payload.outputs) psbt.addOutput(...);
    //   sign each input via the KMS-backed signer, then psbt.finalizeAllInputs();
    //   const hex = psbt.extractTransaction().toHex();
    //   POST hex to `${this.apiUrl}/tx` to broadcast, response body is the txid.
    const signer = await this.keyManager.getSigner(privateKeyRef);
    void signer; // placeholder until Psbt wiring is added
    throw new Error(
      "BitcoinAdapter.signAndBroadcast is a stub — wire in bitcoinjs-lib Psbt signing here."
    );
  }
}
