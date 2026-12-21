# Native ZEC to a BNB Smart Chain wallet

A Zcash holder who wants to use BNB Chain can start with ZEC in Noir and receive USDT directly in a wallet they control. This gives the user a spendable BEP-20 balance without first depositing at an exchange. Receiving USDT requires no BSC transaction from the recipient. Spending it later generally requires BNB for gas.

[Open mainnet funding](https://zecnb.vercel.app/fund) · [Noir adapter](https://github.com/NoirWallet/zcash-wallet-adapter) · [1Click terms](https://docs.near-intents.org/security-compliance/terms-of-service)

## Live quote without a wallet

After installation, run `pnpm exec tsx scripts/zec-quote.ts` using Node 24. This sends two disposable public addresses to 1Click for a dry quote and checks the USDT contract on a finalized BSC block. The probe verifies the provider signature, assets, exact 0.01 ZEC input and returned minimum. It requests no deposit and cannot sign a payment. Network access is required. Quotes change. A passing result proves quote compatibility only.

## Mainnet funding walkthrough

The team’s completed trade began with 0.01 ZEC and delivered 6.764646221631943246 USDT to BSC. [Review the funding and purchase evidence](submission.md#evidence-checklist). A wallet-free alternative is the [simulation](https://zecnb.vercel.app/demo).

Eligible users control both the Zcash and BSC accounts. Public funding needs no invitation. Standalone funding stops at USDT. For a purchase tied to that delivery, start in [Trade](zec-buys.md). Provider availability, minimums, screening, fees, delays and refunds can affect the result.

1. Open [Fund](https://zecnb.vercel.app/fund) in a desktop browser with Web Locks. Connect NoirWallet on Zcash mainnet and authorize a receiving account on BNB Smart Chain (56) that supports personal message signing. A compatible NoirWallet installation can provide both permissions. A separate EVM wallet also works. The team test used transparent ZEC. Where a shielded source is available, the deposit, transparent refund destination and BSC payout still have public identifiers.
2. Enter the exact ZEC amount, a maximum network fee in ZEC and a positive minimum USDT amount. The amount plus fee budget cannot exceed 0.05 ZEC per request. Accept the public transfer terms. **Verify wallet & preview conversion** prompts for a message signature in the receiving wallet. Read the origin, accounts and amounts. Reject an approval or transaction prompt at this stage.
3. Inspect the signed 1Click estimate and minimum. The route requests 0.5% slippage and refuses a minimum below your floor. Prepare a single-use deposit only if the estimate is acceptable. A fresh signed quote and recipient-specific Noir fee estimate are checked again. Reviews expire after 30 seconds. Use **Refresh estimate with verified wallet** to get a new quote for unchanged terms during the original ten-minute authorization. This clears any payment acceptance. A new deposit requires another explicit request. After ten minutes restart wallet verification.
4. Use a new local recovery password of at least 12 characters. Keep it private. Compare the deposit, refund address, BSC recipient, minimum, fee and deadline. Only the final Noir confirmation can spend ZEC. Reject changes or an expired request. Noir controls the actual fee. Reject a final cost above your budget. Never pay the deposit manually.
5. Keep the same browser profile and password. The app stores an encrypted record before opening Noir and prevents a repeat prompt. If the outcome is uncertain, **do not send again**. Inspect Noir history and use its txid to recover if needed. Use **Check provider and BSC** to refresh. Wait for finality. Preserve the private reference for provider support if pending, incomplete, failed or refunded. Independent devices and cleared storage do not share this lock.

## Deposit verification

ZECNB requests a one-hour cutoff. 1Click can return a Zcash deadline exactly 72 hours later. The app accepts this extension only when the signed inactivity timestamp matches it, shows both times and keeps the earlier cutoff and 30-second review. On status reads the provider may omit the original support reference and optional request metadata. The app requires the original verified quote signature, deposit, terms, timestamp, deadlines and amounts. A status lookup has its own request ID.

### When 1Click omits a shielded transaction ID

If 1Click reports success with an empty list of source IDs, keep the original order. Open the saved record on [Fund](https://zecnb.vercel.app/fund?source=shielded). Check the deposit transaction ID in NoirWallet. After 24 Zcash confirmations, select **Check shielded inputs**, then **Check provider and BSC**. This permits ZECNB to ask Blockchair for that transaction during this session, including subsequent purchase reviews. Reloading clears this permission. If the lookup fails, recheck the same deposit later.

The server verifies the original signed quote, exact deposited amount and zero refund. It checks the Zcash ID, time, zero transparent inputs, single matching output, script, amount and shielded value change including the fee. An output already swept by the provider remains verifiable. A conflicting provider ID, multiple IDs or a transparent order cannot use this path. Purchase reviews still require finalized BSC delivery, sufficient available USDT, the binding minimum and an unexpired order.

## Verifiable evidence

After successful verification select **Export linked transaction evidence**. The export links public accounts and transfers. Review it before sharing. Keep recovery data, provider responses and wallet signatures private.

- Check the source txid, amount in zatoshis (8 decimals), deposit output and confirmations against Noir and an independent Zcash explorer or node.
- The provider links the signed order to destination hashes. If 1Click omits the source ID, the export identifies the separate Zcash check and includes its block height, confirmations and fee. The app separately checks finalized BSC receipts, token identity and balance changes. A provider success report alone is insufficient.
- Inspect each transaction on [BscScan](https://bscscan.com). Check chain 56, successful execution, block, recipient and Transfer events for [USDT](https://bscscan.com/token/0x55d398326f99059ff775485246999027b3197955). Sum the verified delivery in base units (18 decimals) and compare with the exported minimum. Document the actual costs and time to settlement. This evidence is separate from the trading receipt verifier.

The [mainnet evidence page](https://zecnb.vercel.app/proof) matches recorded transaction IDs locally and links to public explorers. A match alone cannot establish the 1Click order or verify its signature. For the swap, use the separate BSC purchase receipt in [Verify](https://zecnb.vercel.app/verify).

## Reproduce on your own host

Follow the [installation and hosting instructions](../README.md). Use a dedicated HTTPS deployment, exact APP_ORIGIN, a shared limiter and a chain 56 RPC with finalized and historical reads. Disable request body logging. Use a registered partner's server-only ONECLICK_API_KEY and set ZECNB_ENABLE_PUBLIC_FUNDING=true. Leave the general execution flags off.

Each receiving wallet signs its own origin, recipient, refund address digest, nonce, exact input, fee budget, minimum and eligibility statement. The server verifies the recovered signer and enforces a ten-minute window. Historical authorizations permit status reads only. The former private configuration alone cannot enable the public route.

The operator is responsible for registration, compliance, screening and end-user support. Review [the provider requirements](https://docs.near-intents.org/security-compliance/terms-of-service) for your jurisdictions. The eligibility acknowledgement and upstream transaction checks do not establish legal compliance.

Redeploy and check /api/health for `publicFunding: true` and `inviteRequired: false`. The older `funding` field controls dry previews on /trade. The [purchase flow](zec-buys.md) requires its own separate deployment flag. Run `pnpm test` and, after building, `pnpm exec playwright test tests/e2e/pilot.spec.ts` for synthetic safety and recovery checks. These tests do not transfer assets. To stop access, disable the public funding flag and redeploy. Preserve local history, provider references and wallet records for any in-flight payments. Disabling the flag also stops in-app tracking and cannot cancel a broadcast.
