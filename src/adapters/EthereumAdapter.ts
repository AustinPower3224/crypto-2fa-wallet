import { ethers } from "ethers";
import { RawTransaction, WalletProvider } from "../interfaces/WalletProvider";
import { KeyManager } from "../services/keyManager";

/**
 * Works for Ethereum and any EVM-compatible chain (Polygon, BSC, Arbitrum,
 * etc.) — just point `rpcUrl` at the right network. Register one instance
 * per chain in walletService's adapter map.
 */
export class EthereumAdapter implements WalletProvider {
  readonly chain: string;
  private provider: ethers.JsonRpcProvider;
  private keyManager: KeyManager;

  constructor(chainName: string, rpcUrl: string, keyManager: KeyManager) {
    this.chain = chainName;
    this.provider = new ethers.JsonRpcProvider(rpcUrl);
    this.keyManager = keyManager;
  }

  validateAddress(address: string): boolean {
    return ethers.isAddress(address);
  }

  async getBalance(address: string): Promise<string> {
    const balanceWei = await this.provider.getBalance(address);
    return ethers.formatEther(balanceWei);
  }

  async buildTransaction(from: string, to: string, amount: string): Promise<RawTransaction> {
    if (!this.validateAddress(to)) {
      throw new Error(`Invalid destination address for ${this.chain}: ${to}`);
    }

    const nonce = await this.provider.getTransactionCount(from, "pending");
    const feeData = await this.provider.getFeeData();
    const network = await this.provider.getNetwork();

    return {
      chain: this.chain,
      from,
      to,
      amount,
      payload: {
        nonce,
        chainId: Number(network.chainId),
        maxFeePerGas: feeData.maxFeePerGas?.toString() ?? null,
        maxPriorityFeePerGas: feeData.maxPriorityFeePerGas?.toString() ?? null,
        value: ethers.parseEther(amount).toString(),
        gasLimit: 21000, // simple native transfer; bump for contract calls
      },
    };
  }

  async signAndBroadcast(rawTx: RawTransaction, privateKeyRef: string): Promise<string> {
    const payload = rawTx.payload as {
      nonce: number;
      chainId: number;
      maxFeePerGas: string | null;
      maxPriorityFeePerGas: string | null;
      value: string;
      gasLimit: number;
    };

    const signer = await this.keyManager.getSigner(privateKeyRef);

    // Build the unsigned tx exactly as will be broadcast, then sign over it.
    const txRequest: ethers.TransactionRequest = {
      to: rawTx.to,
      value: payload.value,
      nonce: payload.nonce,
      chainId: payload.chainId,
      gasLimit: payload.gasLimit,
      maxFeePerGas: payload.maxFeePerGas ?? undefined,
      maxPriorityFeePerGas: payload.maxPriorityFeePerGas ?? undefined,
      type: 2,
    };

    const serialized = ethers.Transaction.from(txRequest).unsignedSerialized;
    const signature = await signer.sign(ethers.getBytes(serialized));

    // NOTE: a real KMS-backed signer returns a proper tx signature (r,s,v),
    // not a personal_sign over the payload. This is illustrative — swap in
    // your KMS's raw-transaction signing call here.
    const populated = { ...txRequest, signature };
    const txResponse = await this.provider.broadcastTransaction(
      ethers.Transaction.from(populated as ethers.TransactionLike).serialized
    );
    return txResponse.hash;
  }
}
