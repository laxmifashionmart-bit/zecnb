# Test a 0.50 USDT loan with NoirWallet

[The mainnet trial](https://zecnb.vercel.app/trial) sends **real mainnet requests** to NoirWallet. Use two accounts you control for this test. There is no pre-funded market. The lender supplies the entire loan, the borrower posts collateral, and successful repayment pays the lender 0.00075 USDT in interest. Across your own two accounts, interest is an internal transfer. Gas and bridge fees are expenses.

**Experimental and unaudited.** The lender can lose 0.50 USDT. The borrower can lose the full 0.003 ZEC plus fees. The native Zcash round trip through Omni has not been verified with real funds. Do not accept deposits from others for this test.

## What happens to ZEC

No ZEC sale is required. Native ZEC goes to the [Zcash connector](https://nearblocks.io/address/zcash-connector.bridge.near) via a recipient-specific address. NEAR Omni Bridge uses a light client, relayers and external signers. The loan holds [Omni wrapped ZEC on BNB Chain](https://bscscan.com/token/0x44b1BB720082209bDbBBED58eF2d9988984b0BFc). The independent loan contract has no admin key or price oracle. The bridge and token are upgradeable. Their operator, liquidity or signer failures could strand funds. No independent exit during an outage has been demonstrated.

The BSC draw transaction must show the lock and [USDT](https://bscscan.com/token/0x55d398326f99059fF775485246999027B3197955) payment together. Repayment returns the wrapped token. Getting native ZEC back requires a separate irreversible burn on [the bridge](https://bscscan.com/address/0x073C8a225c8Cf9d3f9157F5C1a1DbE02407f5720) and a successful Zcash payout. Never send assets manually to any listed contract.

## Check either account without a wallet

While the security warning is active, **do not connect, sign or send funds on the public site**. The fee check and both account lookups work without wallet permission. On `/trial`, enter the complete lender and borrower BSC addresses in that order. Choose **Check lender without wallet** or **Check borrower without wallet**. Verify balances, allowances, loan state, deadline and derived contract address. Each check reads a fresh finalized block. A balance alone cannot establish which bridge transfer it came from. Stop there for a read-only test. Do not send tokens directly to the predicted address.

The browser queries BNB Chain’s public RPC and falls back to PublicNode on transport errors. The providers can see the IP, requested public addresses and transaction data being checked. A failed RPC lookup does not submit a transaction. If both endpoints are unreachable, check network access. Treat an unexpected chain, code hash, loan identity or block mismatch as a reason to stop.

NoirWallet still authorizes the account, identifies the active network and handles wallet requests. The trial now reads finalized BSC balances and code, estimates gas, simulates and verifies receipts independently of Noir’s RPC support. The app rechecks the wallet before signing. Running `pnpm test:trial` tests the full flow on a private fork with a wallet fixture that denies general BSC RPC reads.

## If a deposit stalls

Keep Noir history and the original browser profile. Use **Track existing transfer** with the Zcash ID (64 hex digits, no 0x prefix) and check the borrower balance separately. An Omni record showing Zcash → NEAR only confirms indexing of that leg. Do not repeat the deposit. If it stays pending, use the **Dev Support** link in the [Omni repository](https://github.com/Near-One/omni-bridge) to request an official private support channel. Keep transaction IDs, addresses and exported journals out of public chats.

An expired undrawn offer has no debt. Its USDT stays in the contract until cancellation. The lender can use **Review recover unborrowed USDT** after confirming the offer is undrawn and the site is safe. Cancelling does not recover or reverse the Zcash transfer. Resolve the bridge status before planning another loan. The app stops offering new deposits in the final hour and stops new draws in the last two minutes.

## Before spending anything

On the [live loan page](https://zecnb.vercel.app/trial), choose **Check route and fees** before connecting. The sample uses synthetic addresses and cannot send funds. Stop if the check fails or your wallet shows a security warning. Skip the local installation steps when using the website.

### Optional local build

Use Node 24 and pnpm 11.25.0 on the computer with NoirWallet. From the project root, run

```sh
pnpm install --frozen-lockfile
pnpm trial:check
pnpm build
pnpm exec next start -H 127.0.0.1 -p 3247
```

The check recompiles the contract and compares it with the app artifact. It reads mainnet fees, checks the token mapping and contract hashes, and compares two deposit address derivations for synthetic accounts with registration skipped. It cannot establish delivery. **Stop if it fails.** No credentials, NEAR account, Templar, Rhea, 1Click or MetaMask are required.

Go to [the local loan page](http://127.0.0.1:3247/trial). Verify the origin. Stop on a wallet security warning, unknown destination, unexpected data or unlimited approval. Never share seed phrases or keys. Use the same browser profile and origin throughout.

## Required balances

| Noir account | Starting balances |
| --- | --- |
| Lender | 0.50 USDT on BSC and BNB for deployment, approval and supply |
| Borrower | 0.003 ZEC plus the Noir miner fee, zero Omni ZEC, at least 0.00075 BSC USDT to cover interest and at least 0.0001 BNB |

A starting gas budget of 0.0002 BNB per account is illustrative. Review current gas before each signature. The app checks affordability and rejects estimates over 0.001 BNB per transaction. The wallet controls final gas. Each new loan requires an unused ordered lender and borrower pair. An undrawn offer can be cancelled and funded again.

A read-only quote at BSC block 140401835 estimated **0.002883 wrapped ZEC in** and **0.002563 native ZEC back**. That is 0.000437 ZEC in estimated round-trip costs before Noir miner fees and BNB. Fees can change. This small test is expensive relative to the loan.

## Test sequence

For every action, verify the terms, acknowledge the risks, select **Confirm in NoirWallet**, inspect the wallet request, then use **Check settlement**. An approval only sets an allowance. Review the same action again to execute. Each BSC call sends zero BNB value plus gas.

1. In NoirWallet select BNB Smart Chain mainnet (56) and the lender account. Enter both BSC addresses in the labelled fields. Connect and check **Loan addresses**. The address is determined by the two accounts, the loan bytecode and the deployment factory.
2. Use **Review deploy loan**. Verify the factory `0x4e59b44847b379578588920cA78FbF26c0B4956C`. After finality, choose **Review supply USDT** twice. Approve exactly 0.50 USDT to the displayed loan, then fund it. Check **Offer funded** and zero remaining allowance. Do not cancel while the bridge is in progress. The lender can cancel until drawn. After 24 hours anyone can return the undrawn principal to the lender.
3. Switch to the borrower in Noir and reconnect with the same pair. Confirm that the BSC recipient and Zcash refund address are yours. **Review bridge native ZEC** once. The app requires over an hour left on the offer. Inspect the 0.003 ZEC payment and miner fee. The bridge receives your transparent refund address and public BSC address even if you choose a shielded source. The loan is publicly visible.
4. Save the native transaction ID. Wait for bridge delivery. Use **Check latest bridge status** and **Check settlement**. Inspect the BSC mint independently. The app observes the wrapped balance, which alone cannot prove its source. Do not send a second payment. If the offer expires, cancel the unused offer and fund again or request a native return of the delivered wrapped balance.
5. With at least 0.0025 wrapped ZEC, use **Review borrow USDT** twice. Approve the exact collateral up to 0.003 ZEC, then lock it and receive 0.50 USDT. Check the borrower balance increased by 0.50, debt is 0.50075, and collateral allowance is zero. The app requires two fresh agreeing price sources and at least 500 USDT per ZEC for new exposure. There is no automatic liquidation or contract price floor.
6. **Repay immediately for the demonstration.** Use **Review repay and unlock** twice. Approve exactly 0.50075 USDT, then repay. The lender receives principal plus the entire fixed fee even on early repayment. Verify zero debt, zero approval and returned wrapped collateral. The term is seven days from draw plus a 48-hour grace period. After grace the lender can take all collateral if still unpaid.
7. **Review return to Zcash**. Check the transparent destination and expected fees. A finalized BSC burn only starts the withdrawal. Verify the native receipt independently in Noir and save the Zcash transaction ID.
8. Export **Activity → Export wallet journal** from each account. Save both journals privately, the loan address, native payment ID, BSC mint, approvals, draw, repayment, burn, final native payout and before/after balances. Journals link the two chains. They are local records, not independent verification.

## Recovery and reproduction

After an interruption, reconnect with the same addresses and inspect activity in both accounts and on-chain before acting. If the wallet returned no ID, use the matching transaction hash to resume. Only clear an unsigned request after confirming nothing was broadcast. If a transaction was replaced or a bridge transfer stalls, preserve the original IDs and check the provider's records. Never resend to force settlement. Stale approvals can be revoked. A failed market quote or bridge API does not gate BSC repayment, cancellation or default recovery. Return to Zcash still requires a working bridge.

With the production build running as above on Linux x64 with Chromium, run `pnpm test:trial` in a second terminal. Set `CHROMIUM_PATH` if Chromium is outside /usr/bin. This uses a disposable local Anvil fork with synthetic balances, emulated wallet and incoming mint. At fork height 140401770 the browser completed deployment, funding, collateral lock, payout, repayment, release and the BSC burn. Separate snapshots tested cancellation and the default deadline. This exercise did not move mainnet funds or test external relayer settlement.
