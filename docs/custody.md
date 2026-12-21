# Native ZEC custody pilot · V1

For new loans with shielded inputs and returns, use the separate [V2 guide](shielded.md). Existing V1 balances and loans remain in the original contract.

[Borrow](https://zecnb.vercel.app/custody) · [Supply](https://zecnb.vercel.app/custody?mode=supply) · [Mainnet evidence](https://zecnb.vercel.app/proof#loan)

This pilot uses an operator-controlled Zcash wallet and a separate USDT pool on BNB Smart Chain (chain 56). Each pool has a distinct custodian, its own lender shares and a permission list. Anyone can read the contract. Only the custodian and invited addresses can supply. Invited non-custodian addresses can borrow. No account numbers, wallet credentials, user addresses or private keys are configured by developers.

**Use only your own funds under different accounts.** This code is unaudited. The custodian can withhold or lose collateral, approve false deposits or falsely report a payout. The BSC contract cannot independently check Zcash. There is no default insurance, forced liquidation or enforced return on the Zcash side. A default can lock lender capital indefinitely. Transparent Zcash destinations, Zcash transaction IDs and loan records are public and linkable. Do not collect third-party funds.

## Completed mainnet run

The team supplied 2 USDT and borrowed 0.25 USDT against 0.00109101 native ZEC. After a repayment of 0.250575342465753424 USDT, the custodian returned 0.00107101 ZEC and paid the 0.00002 ZEC network fee from the original collateral. The same operator collected the spread and withdrew the lender balance. The pool was empty at closure. [Review the settlement amounts and verification steps](submission.md#evidence-checklist).

## Two-USDT demonstration

Supply 2 USDT once, using the verified contract and the Supply action. Do not transfer directly to the contract. The dashboard reads the actual funded balance. The maximum new loan is the smaller of unreserved cash and remaining exposure under the 2 USDT cap, rounded down to cents. A new vault starts with zero available. For example, a 1.25 USDT reservation leaves 0.75 USDT for everyone else. A single borrower can request the full 2 USDT if it is free. The contract refuses stale reservations, duplicate slots and overbooking.

The app targets 35% loan-to-value with a fresh ZEC price in USDT from at least two venues. USD pairs use the corresponding USDT/USD conversion. It rounds collateral up, sets a minimum of 0.0005 ZEC before adding a unique reservation suffix and caps each request at 0.01 ZEC. If the price falls too far, request less. The 40% maximum is a client and operator check. The pool cannot verify the Zcash chain or market price. Never prepay ZEC to a vault before the USDT reservation is finalized.

## Before signing

- Production and loopback custody pages can request **real mainnet transactions**. Use the same browser profile, origin and device through settlement. The [isolated checks below](#reproduce-isolated-checks) use temporary test funds.
- Use NoirWallet with both Zcash mainnet and BSC 56. Select a dedicated custodian account with a fresh transparent t1 address. Confirm you control it, can receive transparent funds, and can send native ZEC to a t1 address. Keep that account and its backup available. Never reuse a vault across pools. Only the custodian signs native returns. No operator daemon is running.
- Every signer needs BNB for gas. The recorded pool deployment cost 0.00008242145 BNB. Gas prices vary. Check the actual fee in Noir. Deployment is capped at 0.0003 BNB and individual subsequent BSC calls at 0.0001 BNB. Supply only available BSC USDT, up to 2 USDT per pool. Money escrowed in an older trial is unavailable here.
- Borrowers need the displayed USDT interest upfront (0.004602739726027397 USDT for a 2 USDT draw or 0.000575342465753424 for 0.25 USDT), at least 0.00003 BNB before reserving, and the exact assigned ZEC plus the fee. Fees vary. Allow extra BNB for all steps. Never resend a deposit sent to Omni. No funds move between the two products.

## Live sequence

Review the call, account, contract or recipient, amount and fee before each signature. Every BSC request requires **Check settlement** after finality. If the hash is missing, recover it from Noir. Save a private journal after each phase. The site does not store your keys.

1. **Custodian** — Connect NoirWallet and select **Set up as custodian**. Verify the t1 vault in Noir, inspect the predicted pool, then review the one-time deployment. It uses the chain-56 deterministic factory. After confirmation, verify the pool code, custodian address and vault on screen. Share only the final pool address with the other accounts you control.
2. **Membership** — In **Custodian**, invite each borrower's and additional lender's BSC address. Verify the address on a separate channel. No automatic registration. Removing access blocks new activity while preserving repayments, refunds and available lender withdrawals.
3. **Lenders** — Connect, enter the verified pool address and independently compare its custodian and vault. Choose **Supply**. Approve the exact amount and then supply. The custodian can also supply. For this demo, approve exactly 2 USDT and supply 2 USDT in the next transaction. Confirm the available balance. Funding rounds close while any reservation or debt exists.
4. **Borrower** — Load that same pool, choose **Borrow** and enter the desired USDT amount in cents or choose **Use max**. Review the exact collateral and reserve a loan. Confirm the Zcash return address. A 24-hour reservation earmarks the requested USDT. After settlement the originating browser offers one deposit request. Every reservation has a unique exact ZEC amount. Use the exact wallet request once, only with over two hours left in the reservation. Never estimate or copy a displayed vault address for a manual deposit.
5. **Borrower** — Save the Zcash ID in Noir. Wait for 24 confirmations. Report the ID through the pool. The app checks Blockchair for the exact amount, time and transparent output. If indexing lags, retry verification of the same ID. Never send more ZEC to resolve a pending request.
6. **Custodian** — Refresh the queue, select that borrower, and verify the **actual received output** in Noir against the report. Check the block, amount, ID, vault, recipient, available balance and history for duplicate use. Confirm **Pay borrower**. The pool pays the reserved USDT directly to the borrower. The app checks fresh market prices for new exposure and requires at most 40% initial LTV. The operator is trusted to enforce underwriting.
7. **Borrower** — Refresh and check delivery. Approve the exact displayed debt and then repay. For a full 2 USDT draw, this is 2.004602739726027397 USDT. The seven-day charge applies even for immediate repayment. For that full draw the pool credits 0.003068493150684931 USDT to lenders in proportion to their shares and 0.001534246575342466 USDT to the custodian. The annualized bases are 12% for the borrower and 8% for the lender portion of a funded loan. Actual lender yield depends on utilization, withdrawals, fees and repayment.
8. **Custodian** — Wait for finalized repayment, refresh that borrower's position, authorize one return and check settlement. Verify the recipient in Noir. Send the native return once. The app deducts the quoted Zcash network fee, capped at 0.0001 ZEC. Save the payout ID. After 24 confirmations verify it in Noir, then confirm the payout ID on BSC. The borrower independently checks receipt and the closed position.
9. **Settlement** — Lenders can withdraw available USDT and the custodian can collect the separate spread. Download journals from all wallets. Check each transaction on the corresponding chain. The [proof page](https://zecnb.vercel.app/proof) only matches the recorded team runs. New transactions require direct explorer or node checks.

## Recovery and limits

One loan per borrower per pool, at most 32 lifetime reservations, 2 USDT supply cap and 0.01 USDT minimum supply. A reserved or reported loan can be cancelled before release. If ZEC has already been sent, report its ID even after cancellation and use the custodian refund flow. If a report is wrong, correct it before acceptance. Approval and supply or repayment are separate transactions. Revoke unused allowances.

Use the original browser for payment requests. If storage is missing, a request may have been sent, wallet results disagree, the fee changed or an indexer is unavailable, stop and reconcile the native and BSC histories with the custodian. Do not repeat an uncertain send. A new browser can reload on-chain state using the verified pool address and report an existing transaction. One-time send controls depend on the local journal and do not prevent an operator from manually sending from their own wallet. A custodian must reconcile unsettled collateral, including any spent outputs or change, before proceeding. Keep a separate reserve for fees and recovery. Never treat a dashboard flag as proof of payment.

## Reproduce isolated checks

Follow [the quick start](../README.md#run-locally) to install dependencies on Linux x64. The following commands use a temporary Anvil instance. They read public BSC state and cannot spend from a real wallet. Use `BSC_FORK_RPC_URL` for a provider that serves recent historical blocks when the public endpoint is unavailable.

```sh
pnpm test
pnpm test:custody
```

The contract test runs with two lenders, two borrowers, synthetic USDT balances and fixture Zcash transaction IDs. For the browser test, use a trusted zcashd 6.20.0 executable and Chromium. In one terminal, run the application on port 3367.

```sh
pnpm build
pnpm exec next start -H 127.0.0.1 -p 3367
```

In a second terminal at the repository root, confirm both binaries are on the path and start the test.

```sh
export ZCASHD="$(command -v zcashd)"
export CHROMIUM_PATH="$(command -v chromium)"
pnpm exec tsx scripts/custody-test.ts --snapshot --browser
```

The browser uses temporary Zcash regtest funds, two contexts with a Noir-compatible fixture, local copies of the BSC factory and USDT code, and fixture pricing and explorer data. It tests the original deposit output, repayment and native return. The application running on port 3367 is a normal production build. Only the scripted browser contexts are isolated. Stop the local server after the test.
