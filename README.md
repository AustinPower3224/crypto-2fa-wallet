# crypto-2fa-wallet

A chain-agnostic 2FA authorization layer for crypto wallets. Any outgoing
transfer has to pass through a one-time code challenge (TOTP by default,
SMS optional) before it gets signed and broadcast. Built with an adapter
pattern so adding a new blockchain means writing one new adapter class,
not touching the auth flow.

## Why TOTP instead of SMS by default

SMS codes can be intercepted via SIM-swap attacks, SS7 exploits, or
carrier social engineering. TOTP (RFC 6238, the same thing Google
Authenticator / Authy use) is generated locally on the user's device and
never travels over the network, so it's the stronger default. This repo
ships both:

- `src/auth/totpService.ts` — default, recommended
- `src/auth/smsService.ts` — optional, via Twilio, for users who insist on SMS

You can enable one or both per-user.

## Architecture

```
src/
  interfaces/
    WalletProvider.ts       <- the contract every chain adapter implements
  adapters/
    EthereumAdapter.ts      <- EVM chains (ETH, Polygon, BSC, etc. share this)
    BitcoinAdapter.ts       <- BTC (UTXO model)
  auth/
    totpService.ts          <- generate/verify TOTP secrets & codes
    smsService.ts            <- optional Twilio OTP channel
  middleware/
    transactionGuard.ts      <- blocks any transfer until 2FA passes
  services/
    walletService.ts          <- orchestrates adapters + guard
    pendingTransactionStore.ts<- holds a tx "parked" waiting for a code
  db/
    schema.sql
    client.ts
  routes/
    auth.routes.ts
    wallet.routes.ts
  utils/
    crypto.ts                 <- envelope encryption helpers for secrets at rest
    rateLimiter.ts
server.ts
```

### Flow for moving funds

1. Client calls `POST /wallet/transfer/initiate` with `{ chain, to, amount }`.
2. Server validates balance/address, creates a **pending transaction** row
   (status `AWAITING_2FA`), and returns a `pendingTxId`. Nothing is signed yet.
3. Client calls `POST /wallet/transfer/confirm` with `{ pendingTxId, code }`.
4. `transactionGuard` verifies the TOTP/SMS code against the user's secret.
   - Wrong code → rate-limited retry counter increments, request rejected.
   - Too many failures → pending tx is cancelled, user is forced to restart.
   - Correct code → guard calls the matching chain adapter's `signAndBroadcast()`.
5. Adapter signs with the user's key (retrieved from an encrypted keystore,
   never stored in plaintext) and submits the transaction to the network.

This means a stolen session token or API key is **not enough** to move
funds — the attacker also needs the live TOTP code or SMS code.

## Adding a new chain

Implement `WalletProvider` (see `src/interfaces/WalletProvider.ts`):

```ts
class SolanaAdapter implements WalletProvider {
  async getBalance(address: string): Promise<string> { ... }
  async buildTransaction(from: string, to: string, amount: string): Promise<RawTx> { ... }
  async signAndBroadcast(rawTx: RawTx, privateKeyRef: string): Promise<string> { ... }
  validateAddress(address: string): boolean { ... }
}
```

Register it in `src/services/walletService.ts`'s adapter map and it's live
in the 2FA flow automatically — the guard middleware doesn't know or care
which chain it's protecting.

## Security notes (read before deploying this anywhere real)

- **Never store private keys in plaintext.** This repo stores only a
  `privateKeyRef` — a reference to a key held in a KMS / HSM / hardware
  wallet. `src/utils/crypto.ts` shows envelope-encryption helpers for the
  case where you must hold key material yourself, but a managed KMS
  (AWS KMS, GCP KMS, HashiCorp Vault) is strongly preferred over anything
  custom.
- **Rate-limit code attempts** (`src/utils/rateLimiter.ts`) — without this,
  a 6-digit TOTP code is brute-forceable.
- **TOTP secrets at rest** must be encrypted (see `totpService.ts`), not
  stored as plain base32.
- **Pending transactions expire.** A tx parked waiting for a code should
  not be confirmable an hour later — `pendingTransactionStore.ts` enforces
  a TTL.
- **Bind the 2FA challenge to the exact transaction**, not just "a code was
  entered recently." The code verification is scoped to one `pendingTxId`
  so an attacker who captures a valid code for transfer A can't replay it
  against a different transfer B they just created.
- **Use HTTPS everywhere**, obviously, and consider mutual TLS for
  service-to-service calls if the KMS/signer is a separate service.
- This is a reference implementation / starting point, not an audited
  production system. Get a real security audit before handling real funds.

## Setup

```bash
npm install
cp .env.example .env     # fill in your values
npm run db:init
npm run dev
```

See `.env.example` for required variables (Twilio creds only needed if you
enable SMS; TOTP needs nothing external).

## License

MIT
