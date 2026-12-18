# Privacy, funding and failure handling

**Read-only release.** Neither this UI nor the server has a mainnet send, allowance or purchase path. The wallet adapter can read accounts and balances, and the user can ask the EVM extension to switch networks. Those are meaningful permissions. Review the wallet name and origin. Do not share seeds, viewing keys, wallet files or recovery secrets. No ownership challenge or generic signature is needed.

## Who sees what

- Noir handles proof generation and would control authorization. The app can see the connected addresses and reported balances in memory. A shielded selection does not prove an actual shielded spend.
- A Zcash transparent deposit and refund are public. The provider would see source amount, refund, destination and other request details. Registration, applicable restrictions, end-user disclosures and verifiable unmasked origin information must be resolved before production, including indirect use through RHEA.
- The server and RPC can associate activity with technical metadata. Balance checks disclose the EVM account. A V2 quote sends a spend amount, not a minimum. Server requests for public markets are cacheable, private POSTs are bounded and use no-store. Public market timestamps are retrieval times or labeled candle times, not proof of a current execution price.
- BSC accounts, amounts, transfers, approvals, gas, path, on-chain minimum and deadline are public. Timing and amounts can link transfers. A shielded source cannot make BSC private.
- Only synthetic replay history and favorite token identities use plaintext local storage. A live draft is voluntary, encrypted with AES-256-GCM, a random 12-byte nonce, a fresh 16-byte salt and PBKDF2-SHA256 at 600,000 iterations. Its local storage key discloses the BSC account and chain to this browser. It contains no provider responses. Clearing storage destroys drafts. Passphrases stay on device. Use a dedicated profile. An unlocked compromised device or malicious extension can read the screen.
- An exported simulation file discloses quantities and decisions. A dedicated public evidence file also exposes account and hash relationships. Verify only with consent. No URL grants access to live records. No third-party analytics or tracking pixels. Serve over HTTPS and suppress body, query, per-order path, wallet, quote and RPC logs at any reverse proxy. Rotate credentials if exposed.
- Under 1Click §4.1(e) keep API data no longer than 24 hours except for strictly necessary static transaction history. This release persists no such history. Discard transient data at session end. Do not retain raw responses for diagnostics.

## Guards and recovery

Treat provider status as reported, never final proof. The verifier uses finalized canonical BSC blocks and exact emitters. A conflicting RPC, missing archive block, reorg, unknown provider state, duplicate log, unrelated credit or balance mismatch prevents confirmation. RPC providers are trust dependencies. A compromised single RPC can lie. For live execution require independent operator approval of the RPC set and agreement on critical reads.

1. On rejection cancel the review. If the wallet might have broadcast, check its own history and the original provider reference. Do not repeat a deposit or purchase. On a replacement reconcile the account and nonce, actual calldata, canonical receipt and gas.
2. Continue checking a pending delivery even after a purchase expires. A timeout is not a refund. Distinguish reported refunds from verified Zcash receipts. Verify the original source, recipient, token, transaction hashes, confirmations and separate available balance. An old balance cannot cure underdelivery.
3. Keep USDT if the quote drops, BNB is missing, the account changes or simulation fails. Approval can remain active. Inspect the exact V2 spender in Portfolio. Revoke separately using wallet controls if appropriate. Gas may be spent even on a revert.
4. Returning to ZEC is unsupported. A CAKE sale, new reverse quote and separately authorized shielding of eligible funds would each require review. A transparent receipt does not prove shielding. Never sweep unrelated funds.
5. A provider outage must block new commitments. Preserve evidence, disable dry previews, and leave read-only monitoring available. The local replay and arithmetic verifier require no provider. Paid endpoints require a shared rate limiter on multi-instance hosts. Monitor 429s and provider terms before retrying.

## Release lock

All real actions hard-fail even if the example flags are changed. A query parameter or localStorage cannot authorize them. Future release work must require both a provider-specific server gate and explicit owner authorization, encrypted pending operation journal, per-action idempotency, replacement reconciliation, fresh wallet/network checks, spending limits and a separately reviewed recovery drill. Never attach a server signer. Keep dry preview off during any origin, timing or policy dispute.
