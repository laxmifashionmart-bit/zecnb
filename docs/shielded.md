# Phase 12 · NoirWallet mainnet test

[Privacy dashboard](https://zecnb.vercel.app/privacy) · [Shielded trade](https://zecnb.vercel.app/trade?source=shielded) · [Shielded V2 vault](https://zecnb.vercel.app/custody?privacy=shielded) · [Choose evidence](https://zecnb.vercel.app/proof#disclose)

The first two recorded mainnet runs used transparent ZEC. The subsequent shielded runs completed on mainnet. [Results](submission.md) include the amounts from those runs. Deploying the website does not create, fund or migrate a pool. A custodian must deploy V2 through NoirWallet. V1 positions, withdrawals and balances stay on [V1](https://zecnb.vercel.app/custody).

## Set up once

Use the desktop NoirWallet extension on mainnet with Zcash and BNB Smart Chain (56). Authorize one account at a time. The borrower needs a synchronized shielded balance, BNB for BSC fees, and USDT to cover loan interest. Use separate accounts you control for the borrower and the custodian. The latter can also supply USDT. Only use team funds in this unaudited pilot.

If the shielded balance is zero, shielding in NoirWallet is a separate transaction with a fee. Wait for wallet sync before testing. Shielding existing transparent funds leaves a visible entry into the shielded pool. Amounts and timing can link that entry with a later spend. A fresh BSC receiving account reduces address reuse. Funding it from an identifiable BSC account creates a public link.

On every BSC action, review the chain, pool, token, amount, allowance and fees. Confirm the action in NoirWallet and use **Check settlement** before advancing. Keep the same browser profile for a native payment. Never resend an uncertain transaction. First reconcile the original ID in NoirWallet and the finalized pool state.

For V2 BSC transactions on NoirWallet 2.3 or later, ZECNB checks chain 56, the account and contract, simulates the call and rechecks its cost before the prompt. The request includes only the sender, destination, zero BNB value and calldata. NoirWallet sets the final gas parameters. Compare the maximum fee in the extension with the reviewed limit and decline any excess. The app cannot enforce this limit inside the extension.

## Gas and recovery

1. Check your account and BSC chain 56 in NoirWallet. Open [Get BNB for gas](https://zecnb.vercel.app/trade?gas=1&source=shielded). Request an estimate to see the current 1Click minimum. The quote sends the amount without your wallet addresses. Leave enough ZEC for any later purchase and both Zcash fees.
2. To proceed, review native BNB as the payout, your BSC recipient, the Zcash refund address, the minimum BNB and your maximum ZEC fee. Approve the ownership message. Only the later NoirWallet payment prompt spends ZEC. The site never spends BNB to receive this top-up.
3. Pay the fresh deposit once. Use **Check provider and BSC** on the current record, or reopen it through [Fund](https://zecnb.vercel.app/fund). Optional automatic checks run only while the tab is visible. When the provider omits a shielded transaction ID, use **Check shielded inputs** after 24 confirmations and check delivery again.
4. The server verifies the original order, finalized destination transactions and exact increase in the recipient’s native BNB at each block. Contract payouts use recipient calldata and block balances. This is not an internal transfer trace. Unrelated activity, missing historical state or an ambiguous payment can prevent verification. Keep the original record and reconcile wallet activity instead of paying again.
5. **Archive & return to trade** moves the completed record into local encrypted history. It keeps the one-use deposit marker. The current tab preserves its trade draft until reload. In [Portfolio](https://zecnb.vercel.app/portfolio), select the same account, open the saved record and enter its local password. Exports and [receipt checks](https://zecnb.vercel.app/verify) are optional. The gas top-up never grants purchase authorization.

## Test A · Shielded ZEC to CAKE

1. Open [Trade](https://zecnb.vercel.app/trade?source=shielded), choose CAKE and connect NoirWallet for both networks. Verify **Shielded** and the shielded balance. CAKE on BSC is `0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82`.
2. If funded, use **0.01 ZEC** as the test input with room for fees. Leave **Budget · USDT** blank to use the guaranteed USDT minimum. Set a CAKE minimum you accept from the current market, 50 bps slippage, a BNB fee budget within your balance and expiry two hours ahead. Old price floors may no longer qualify. The hard ZEC ceiling including the fee budget is 0.05 ZEC.
3. Review the purchase and the ZEC fee budget. The optional 1Click confidential session covers only the middle swap. It requires another signature. A shielded source works independently. Confirm the ordinary BSC ownership message and save a recovery password. Check the fresh single-use address, refund destination, amounts, price protection and deadline.
4. Authorize the payment **once** in NoirWallet. Confirm the source is shielded and the actual fee fits the reviewed budget. The extension controls the final fee. Save the Zcash ID privately.
5. After 24 Zcash confirmations, use **Check shielded inputs** on the funding record, then **Check provider and BSC**. If 1Click omits the deposit ID, this allows [independent verification](mainnet.md#when-1click-omits-a-shielded-transaction-id) via Blockchair for this transfer until reload. Require zero transparent inputs and the exact single deposit output. A provider success alone does not establish shielded funding. If needed, restore the record at [Fund](https://zecnb.vercel.app/fund?source=shielded).
6. Review the current PancakeSwap route and exact USDT approval. Confirm the protected swap only at an acceptable minimum. Verify the CAKE balance change, residual allowance, and purchase receipt. If the route misses the floor, keep the USDT. Funding has already settled.

## Test B · Shielded ZEC collateral and return

Use [Shielded V2](https://zecnb.vercel.app/custody?privacy=shielded) throughout. Select **Disconnect / switch account** between roles. The test below uses a 0.25 USDT draw. The custodian controls ZEC and can withhold it. BSC cannot force a return.

| Role | Action | Expected result |
| --- | --- | --- |
| Custodian | Use a dedicated, fresh transparent vault address and BNB for deployment and gas. Connect, select **Set up as custodian** and review **Deploy custody pool**. | Verify V2 and save the resulting pool address. Deployment sends no USDT or ZEC. |
| Custodian | Invite the borrower’s BSC address. If a separate lender supplies funds, invite its BSC address as well. | Check membership for each account. |
| Lender | Load the same V2 pool under **Supply**, approve exactly 2 USDT and supply it in the next transaction. | The new pool has 2 USDT available. A smaller supply can cover a smaller loan. |
| Borrower | Load the verified pool. Set **0.25 USDT**. Reserve at least **0.000575342465753424 USDT** for interest and at least **0.00003 BNB** for gas. Check actual fees. | Total debt is **0.250575342465753424 USDT** for seven days, including early repayment. |
| Borrower | Enter a unique password of at least 16 characters. **Save encrypted loan file**, select the saved file, re-enter the password and **Unlock loan file**. Check the return address in NoirWallet. | The file opens locally. Back it up. Share the encrypted file privately with the custodian and the password by a separate secure channel. Never send a seed, wallet password or viewing key. |
| Borrower | Review and reserve. Check the exact ZEC quote, then deposit once from **Shielded** to the displayed transparent vault. | NoirWallet shows the requested source. Save the Zcash ID separately. The funding window is 24 hours and new sends stop two hours before expiry. |
| Borrower | After 24 Zcash confirmations, report the original deposit and share its ID privately with the custodian. | The app checks zero transparent inputs, the exact unspent vault output, fee and timing. Only a commitment to the ID is submitted on BSC. |
| Custodian | Refresh, select the borrower in **Borrower queue**, unlock the same file and enter **Private deposit ID**. Check the actual transfer and return address before paying. | The app matches both commitments and rechecks the deposit and LTV before releasing 0.25 USDT. |
| Borrower | Check the USDT increase. Approve exactly the displayed debt, then repay. | The debt is zero. The operator now owes the native ZEC return. |
| Custodian | Reload the borrower, file and private ID as needed. Authorize the return, settle it on BSC, then send the native return once. | NoirWallet spends from the transparent vault to the committed shielded address. Check the private memo and fee. The borrower receives the collateral less that fee. |
| Custodian | Wait 24 confirmations. Enter the return ID, confirm payout, then share that ID privately. | **Awaiting borrower receipt**. Public checks establish the net value entering the shielded pool. |
| Borrower | Refresh, unlock the original file, match the return ID, address, amount and memo in NoirWallet. Enter the return ID and **Acknowledge receipt** only after receiving the exact funds. | The position becomes **Closed**. Only the borrower can complete this step. |
| Custodian / lender | Collect the spread and withdraw the lender balance. Check both accounts, pool balances and allowances. | Reconcile the loan, interest and actual fees. |

A V2 quote targets 35% loan-to-value with a 40% check. Each pool permits one reservation per borrower, up to 32. The app caps V2 fee estimates at 0.0002 ZEC per native transfer. A three-action ZIP 317 transaction can cost 0.00015 ZEC. The V1 limit stays at 0.0001 ZEC. If a wallet fee differs on the return, reject the prompt and review again. A return amount inconsistent with the observed fee needs reconciliation.

## Recovery and verification

- The encrypted file holds the borrower, pool, return address and a random secret. The browser checks it against the reservation. It is separate from the private transaction journal. Keep the password and file until receipt is confirmed. Closing or switching accounts clears the open file. A lost file cannot be reconstructed from BSC.
- If a confirmed deposit used transparent inputs, the app blocks a V2 draw. Cancel the undrawn reservation, then report the exact original deposit for refund only. If a transfer is ambiguous, a file is lost, or a proof cannot be verified, reconcile directly with the custodian using wallet records. Do not create another payment.
- BSC exposes the vault, loan and collateral amounts, participants and timing. The contract stores scoped salted commitments instead of the borrower’s return address and raw Zcash transaction IDs. Anyone can still correlate unique amounts and timing. A commitment authenticates a private reference. It does not independently prove a Zcash transfer.
- ZECNB and Blockchair see IDs used for receipt checks. The custodian sees the return address. V2 journals omit raw Zcash IDs. Keep those IDs in your wallet. [Choose references](https://zecnb.vercel.app/proof#disclose) accepts local journals or individual IDs, previews the selection and exports only selected chain and ID pairs. Sharing them can link both chains. Recorded proof matches apply only to the previous team examples.
- For a demo, show the shielded-input check, protected trade receipt, borrower acknowledgment and closed position. Hide passwords, entire wallet histories, private loan files, IDs and addresses unless deliberately shared. Describe the public vault and manual trust model.

## Reproduce the automated checks

Run `pnpm test`, `pnpm test:shielded` and `pnpm build`. The V2 contract test reads public BSC bytecode and writes only to a disposable Anvil chain. Start the production build with `pnpm exec next start -H 127.0.0.1 -p 3367`. In another terminal run `pnpm exec tsx scripts/custody-shielded-test.ts --browser` with Chromium installed. It uses three NoirWallet 2.3 fixtures and synthetic Zcash receipts. The scenario supplies 2 USDT, draws 0.25 USDT and checks the exact debt, payout commitments, closure, lender yield, spread and zero remaining allowances. For native Zcash consensus checks use `ZCASHD=/absolute/path/to/zcashd pnpm exec tsx scripts/shielded-regtest.ts` with a compatible local zcashd. The isolated checks use no customer funds.
