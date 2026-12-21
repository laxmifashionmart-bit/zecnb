# Protected purchases with native ZEC

[Open Trade](https://zecnb.vercel.app/trade) · [Funding and evidence](mainnet.md) · [Resume an order](https://zecnb.vercel.app/fund)

The mainnet purchase flow starts in Trade. A holder can select a BEP-20 contract without a developer listing, fund a controlled BNB Smart Chain account through 1Click and use that verified delivery to buy on PancakeSwap V2 or V3. The standalone Fund page still delivers USDT without a trade. Sales, spending unrelated wallet balances and returns to ZEC remain outside the live authorization.

## Mainnet result

The team’s [completed purchase](submission.md#evidence-checklist) received 4.609373555159131046 CAKE against a minimum of 4.60 CAKE. This used a verified 1Click USDT delivery followed by a PancakeSwap V3 swap through WBNB. The team used NoirWallet for Zcash and a separate EVM wallet for the BSC steps.

## Wallet walkthrough

1. Connect desktop NoirWallet and authorize a BNB Smart Chain (56) account with BNB for gas. Compatible NoirWallet versions can provide the EVM account, or you can connect a separate EVM wallet. Use only accounts you control, where eligible. See [funding and privacy](mainnet.md).
2. In **Buy with ZEC**, search or paste a contract. Check the full address with the issuer. Token names are unreliable. Choose a ZEC input, minimum token quantity, slippage in basis points, total BNB gas budget and local expiry. Allow over 30 minutes for settlement. The 0.05 ZEC limit includes the Zcash fee budget. Wallets control final fees.
3. To spend a specific USDT amount, enter it as the budget. Otherwise the final guaranteed USDT minimum becomes the fixed spend. Select **Review ZEC purchase**, connect both accounts, and set the ZEC network fee ceiling and a positive minimum USDT delivery. The latter must cover a fixed budget. Your BSC message binds the contract, decimals, implementation, minimum, expiry and budgets. It cannot spend funds.
4. Review the signed estimate, then prepare and check the actual single-use deposit. Compare the firm USDT spend, surplus, token minimum, impact, route, network fees and timing. An unavailable route, failed simulation, insufficient BNB or missed floor prevents the Noir request. Only confirm in Noir if the selected source, exact amount and public deposit address match. Never pay the deposit manually.
5. Use **Check provider and BSC**. The app matches the source hash, signed provider order, exact recipient, finalized USDT transfers and balance changes. A pre-existing USDT balance cannot replace a short delivery. If funding is delayed, wait and check history. Never pay again.
6. After verified arrival, choose **Review next purchase step**. Check the original account, verified router, exact spend, gas and minimum. If needed, individually review and confirm a zero reset, exact USDT approval and the swap. Reject unfamiliar calls, fee changes or unlimited allowances. After each submission, wait for finality and use **Verify finalized transaction**. The app never initiates the next step on its own.
7. A price or route change can block execution or require another review. Revoke any unused allowance through the order or the wallet. Conversion is irreversible. A skipped purchase leaves USDT in the wallet and a reverted transaction can still cost gas. Token behavior and liquidity can change after simulation.
8. To resume after closing a tab, use **Fund** in the original browser profile and enter your local recovery password. Recheck delivery and reconnect the same BSC wallet. If a wallet outcome is unknown, inspect wallet history and enter a matching transaction hash. A replacement must match the sender, nonce and exact protected call. Never resubmit an ambiguous prompt. Clearing site data destroys local recovery. Separate devices do not share locks.
9. Save both the linked funding evidence and the public purchase receipt before closing the record. Check the purchase JSON on /verify. Sharing evidence can reveal the relationship between the Zcash and BSC accounts.

## NoirWallet approval recovery

When **Transaction hash saved** appears, choose **Verify finalized transaction**. The app uses the saved hash, including after a reload. Only choose **Use a replacement hash** if the wallet replaced the transaction with the same nonce and call. If the wallet returned no hash, check its history and paste the original hash once available. Never resend to resolve an uncertain outcome.

When connected through **NoirWallet · BNB Chain**, ZECNB checks chain 56, the selected account, pending nonce, reviewed fee budget and exact call before prompting. NoirWallet prepares the nonce and fees. The wallet simulation and signing request both contain only the sender, destination, zero BNB value and reviewed calldata. ZECNB retains the server simulation and gas budget checks. A rejected wallet simulation stops before a send or pending record. The UI displays the failing RPC method, numeric error code when supplied, and a short explanation. It excludes raw wallet payloads. Check the final fee in NoirWallet and reject any amount above the reviewed limit. ZECNB checks the actual nonce and protected call against the finalized transaction and deducts the actual gas cost from the next step’s budget.

If an older client stopped with error 4200 explicitly rejecting the nonce **before signing**, reopen the existing order under **Fund**. Verify the original delivery and connect the same NoirWallet account. Only if the approval has no hash, no outstanding wallet request and no submission in wallet history, confirm the rejection and choose **Check rejected approval**. This checks the expired review against finalized and current BSC state, including the pending nonce and the exact router allowance. It never sends a transaction. Successful recovery removes only that pending approval from the encrypted order. Review the next step separately. For uncertain outcomes use the original transaction hash and keep the pending record.

## Price and spend limits

The funding leg uses a 1Click exact-input quote with 50 bps tolerance and a user-defined USDT minimum. The purchase uses integer token units and enforces the greatest of the user floor, the accepted pre-funding minimum, and the fresh output reduced by slippage and rounded upward. The verified router call encodes that minimum and a deadline of at most 90 seconds. V2 uses a recipient balance delta. V3 uses exact input on supported standard tokens. Unsafe, unverified, illiquid or unsupported contracts and routes are blocked. USDT itself is funding-only.

Before a wallet prompt, the app checks the latest quote against the reviewed one. Both must qualify. The estimate may move by up to 5 basis points (0.05%) or the chosen slippage, whichever is smaller. This tolerance does not increase slippage. The original swap call must still enforce every required minimum. A refreshed price below the reviewed minimum, a higher required swap minimum, a new route or action, a changed nonce or gas price, or a larger gas limit requires another review.

If the wallet and chain report different nonces, check the same account on BNB Smart Chain for pending transactions. Wait for finality before reviewing again. Never force a nonce or repeat a deposit. After order expiry, any unspent USDT stays in your wallet. Revoke any unused allowance.

## Deployment and tests

Follow [public funding setup](mainnet.md). Set the server-only ZECNB_ENABLE_ZEC_BUYS=true on the HTTPS deployment and redeploy. Check /api/health for publicFunding and zecBuys. To pause new purchases, disable the buy flag and redeploy. Keep funding enabled for tracking, in-flight receipt checks and allowance revocation. There is no server signer. Use a provider that supports historical reads, finalized blocks, eth_simulateV1, gas estimates and pending nonces.

Run `pnpm test`, `pnpm build`, and `pnpm test:e2e`. The browser tests use simulated wallets and provider data. Run `ZEC_BUY_FORK=1 pnpm test:any-fork` on Linux with Anvil and a fork-capable BSC endpoint. This mode sends transactions only to a local fork using disposable accounts, synthetic delivery and newly deployed 6- and 9-decimal assets. The default `pnpm test:any-fork` includes the adverse price test. No fork receipt proves a real cross-chain purchase. Live end-to-end evidence requires the user's wallet confirmations.

To reproduce the CAKE approval and purchase on an isolated historical fork, run `BSC_FORK_BLOCK=140196752 ZEC_BUY_CAKE=1 pnpm test:any-fork` with an archive endpoint. It uses synthetic funds, a 6.70 USDT spend, a 4.60 CAKE minimum, 50 bps slippage and a 0.0001 BNB gas cap. The test fixes the local gas price at 0.05 gwei to model the BSC fee quote. It verifies both finalized calls, the exact debit and the protected purchase receipt.
