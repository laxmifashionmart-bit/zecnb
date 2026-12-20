# Independent ZECNB lending pool

**Development build. No mainnet pool or vault has been deployed. Do not send funds.** The separate, earlier ZEC purchase on BSC is evidence of trading only. It does not prove borrowing.

## Demo for a lender and a borrower

**Staking** means depositing BSC USDT in a lending pool. The return comes from borrowing interest. A lender takes credit and liquidity risk. There is no consensus staking reward. ZEC stays in the external vault while the loan is open and can be seized on liquidation.

- [Stake](http://localhost:3000/stake) opens the supply calculator. For a configured deployment the position displays lifetime net earnings, current stake value and cash available for withdrawal. Earnings include unpaid interest and losses. The formula is redeemed USDT plus the current share claim minus total deposits. **Use available shares** accounts for pool cash and share-price rounding. A subsequent block can change the maximum.
- [Borrow](http://localhost:3000/borrow) opens the borrowing calculator and the NoirWallet flow for a configured pool. Check the vault script and the lender cash balance before sending native coins. All exits depend on vault signers.
- [Run loan demo](http://localhost:3000/pool-demo) runs the compiled pool bytecode and a test token in an isolated browser EVM. The operator votes, ZEC deposit and payout are simulated. No addresses or hashes from this exercise can be used to fund a position. Reset or refresh discards the state.

With the defaults, the lender starts with 100 test USDT and supplies 20. The borrower starts with a separate 1 USDT interest reserve. At the illustrative 600 USDT per ZEC, 0.01 ZEC permits up to 2.40 USDT. A 2 USDT draw changes the borrower balance from 1 to 3 and pool cash from 20 to 18. After 30 simulated days the borrower repays about 2.013194 USDT and the sole supplier redeems about 20.013194 USDT. The real-time fork run accrues much less interest because only seconds elapse.

Use **Export simulation** after step seven. Open the JSON in [Verify](http://localhost:3000/verify). Verification reruns the seven steps against the local EVM and compares each balance. A match establishes reproducible arithmetic and contract transitions only. No wallet permission, signature or public transaction is involved.

Run `pnpm demo:loan` to create `out/ZECNB-loan-demo.html`. Open the file in a browser for the full offline demo. The verifier below the pool replays an exported loan without contacting a server.

After Solidity changes, regenerate the ABI and browser artifacts with `pnpm exec tsx scripts/pool-abi.ts` and format the ABI with `pnpm exec prettier --write src/domain/pool-abi.ts`. The pool contract tests compare both artifacts to a fresh compilation.

## What users do

Open [Borrow](http://localhost:3000/borrow). Without deployment settings, the calculator shows hypothetical amounts and a dated price from at least two of Coinbase, Kraken and Binance. A missing or disputed price hides the capacity estimate. No default lender balance or liquidity is assumed.

With a reviewed deployment, borrowers and suppliers use the EVM provider in NoirWallet on chain 56. Zcash access is requested separately for posting and returning collateral. No other extension, NEAR account, conversion, hosted lending service or lending API key participates. The older trade integration still uses its existing wallet adapter.

1. A supplier chooses **Supply**, reviews a limited approval to the pool, waits for **Check settlement**, then reviews the supply transaction. The pool receives BSC USDT and issues nontransferable shares. **Redeem** accepts shares and pays the corresponding assets if enough cash is available. A small withdrawal may be needed until loans are repaid.
2. A borrower chooses **Request vault**. Two operators register a distinct three-key P2SH script for the borrower’s BSC address. Before posting, have the operators independently confirm the script, the payout policy and key custody. Select **Post ZEC**, verify the source and fee in Noir, and confirm only once. The UI caps one send at 0.05 ZEC including the quoted network fee. Top-ups use the same vault.
3. After at least 24 Zcash confirmations and two operator votes, **Check settlement** reads the credit for the connected account and transaction ID on finalized BSC. A wallet hash alone is insufficient. If interrupted, reconnect the same account in the same browser and inspect Activity before retrying. Pending records include address, transaction data and amounts in local browser storage until cleared. They are visible to users of that profile.
4. **Borrow** pays BSC USDT directly from pooled cash. One draw per open position. The reviewed price can fall at most 0.5% before the request must be repriced. The independent LTV limit always applies. BNB is required for user BSC transactions, including repayment.
5. **Repay** takes partial payments. **Pay off** allows a limited interest buffer of 0.004% plus two raw units. The pool charges at most current debt. Check the exact outstanding balance after finality and **Revoke** any leftover allowance. A new approval may require a separate reset.
6. Only a position with zero debt can select **Return ZEC**. This deducts the requested collateral and records a claim to a transparent mainnet t1 address. Signers must pay the claim outside BSC. Confirm the actual Zcash receipt in Noir. Collateral return is neither instant nor guaranteed.

## Trust and economics

- [ZecPool.sol](../contracts/ZecPool.sol) fixes the BSC token to [Binance-Peg USDT](https://bscscan.com/token/0x55d398326f99059fF775485246999027B3197955) with 18 decimals. Amounts on Zcash are in zatoshis. The constructor fixes the pool cap, three vault voting addresses and three distinct reporters. There is no contract upgrade or key-rotation method. Loss of quorum can lock funds. A pause blocks new risk, including liquidations, while preserving repayment, redemptions, collateral credit and exit processing.
- The contract accrues 8% annual nominal interest compounded per second. Assets are accounted cash plus accrued debt. Supplier shares earn a proportional claim, with no protocol spread. Yield depends on utilization. Interest receivable may never be collected. Direct token donations do not change share pricing.
- Initial LTV is at most 40%. From 65% LTV a liquidator can repay the loan for collateral credit with a 5% bonus. Surplus remains with the borrower. If collateral cannot cover debt and bonus, the contract reduces repayment to the recoverable amount, assigns the remaining collateral and charges the loss to suppliers. No automatic buyer, insurance, liquidation reserve or guaranteed exit exists. Interest accrues during outages.
- Prices are USDT per ZEC scaled by 10^8. A reporter must post observations within 120 seconds. Borrowing and liquidation require two consistent reports within 2%, both at most 300 seconds old. Three fresh reports use the median if a pair agrees. Operators must run independent price processes. Shared exchange dependencies, thin markets and the BSC token diverging from global USDT are risks.
- **ZEC custody is external.** Native coins stay in transparent Zcash multisig outputs. BSC enforces matching votes and single-use outpoints, but it cannot verify Zcash consensus or prevent colluding signers from spending funds or voting false credit. Vault operators can delay or deny exits. A shielded source may hide a sender. BSC account links, script hashes, deposit IDs, withdrawal destinations, timing and amounts are public. Never put signing keys or wallet seeds on the website.

## Reproduce without real funds

Use Node 24, pnpm 11.25.0, Linux x86-64 and Chromium. Leave all mainnet activation flags unset. The browser test starts its own loopback chain and injects a test provider into a fresh Playwright browser. No user wallet is used.

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm test:evm
pnpm build
pnpm exec next start -H 127.0.0.1 -p 3217
```

In a second terminal, run `pnpm test:pool-browser` for the emulated Zcash path. Set `CHROMIUM_PATH` if the browser is outside `/usr/bin/chromium`. To exercise real Zcash transaction validation, use a local [Zcash daemon](https://z.cash/download/) compatible with the regtest RPCs. Version 6.20.0 was tested. Set `ZCASHD` to its executable path.

```sh
ZCASHD=/path/to/zcashd pnpm test:pool-zcash
ZCASHD=/path/to/zcashd pnpm test:pool-browser
```

These tests create an isolated temporary regtest chain, mine test funds and dispose of temporary keys. The combined run translates only the address prefixes for the emulated wallet. It checks the same script hashes and amounts against the actual regtest outputs. It supplies 20 test USDT, posts 0.01 test ZEC, draws 2 test USDT, repays with a funded fee reserve, revokes residual allowance, settles a return with two signatures and redeems lender shares. All operators run on one test machine. No installed Noir extension, shielded proof or public-chain execution is implied.

### Native test ZEC with BSC USDT bytecode

Use the production build running on loopback port 3217 from the steps above. Provide access to a BSC RPC that supports recent historical reads. The default upstream is BNB Chain’s public RPC. All writes go to loopback Anvil. The test funds two disposable accounts by overriding the local fork’s USDT balances. It keeps the deployed BSC token bytecode intact.

```sh
POOL_FORK=1 ZCASHD=/path/to/zcashd POOL_RECORD=local-loan.json pnpm test:pool-browser
```

The [saved run](evidence/local-loan.json) used BSC block 140399105. The USDT balance checks and Zcash output checks use independent chain reads. The test confirms that a single signature cannot spend the vault output. It records the deposit, nine local EVM wallet calls, loan balances, payout and final debt. This diagnostic file belongs to the local run and is separate from the browser simulation export. It cannot be verified on public explorers.

## Operator tools

Run `pnpm pool:operator <command> ...` from an isolated operator workstation. Commands print unsigned proposals. They do not broadcast or store signing secrets. Verify the destination and decoded calldata on an independent device. Run the Zcash checks against an independently synced mainnet node with a transaction index. Use `ZECNB_ZCASH_CLI` for the trusted local CLI path. Do not enable legacy signing RPCs on production servers for this test.

| Command and arguments | Result |
| --- | --- |
| `reference` | Compares public exchange observations. Does not update the contract. |
| `deploy CAP_USDT OP1 OP2 OP3 REPORTER1 REPORTER2 REPORTER3` | Compiles an unsigned BSC deployment with six distinct public addresses. |
| `requests START_BLOCK`, `releases START_BLOCK` | Lists pending and historical request events from a recent finalized range. Reconcile against current state. |
| `bind BORROWER PUB1 PUB2 PUB3` | Builds a sorted 2-of-3 script with three distinct compressed public keys. Independently verify key ownership and backup before voting. Never reuse keys or scripts. |
| `credit BORROWER TXID VOUT ZEC` | Checks an exact confirmed unspent vault output and prepares one credit vote. |
| `publish` | Prepares one fresh price report. A separate independently operated quorum is needed. |
| `status OWNER` | Reads finalized debt, shares, liquidity and the latest exit ID. |
| `liquidate BORROWER MAX_USDT MIN_ZEC` | Reviews current cost and minimum collateral, preparing an allowance reset, limited approval or liquidation. Recheck after each step. |
| `release EXIT_ID` | Reads the finalized destination and amount. |
| `unsigned-return EXIT_ID DEPOSIT_TXID VOUT DEPOSIT_OWNER FEE_TXID FEE_VOUT` | Creates and decodes an unsigned exact-input payout. The dedicated P2PKH fee input must be 15,000–50,000 zatoshis. No change or private keys. |
| `paid EXIT_ID TXID VOUT` | Checks the exact confirmed payout before preparing one completion vote. |
| `halt`, `resume` | Prepares a quorum vote for the current pause nonce. |

The external operator process must reserve each exit and input in a shared durable journal before signing. Compare every signed transaction against that record, use two independent devices, and reconcile after timeouts. Never pay the same claim twice or send change to an address eligible for collateral credit. Split, combined, partial and post-liquidation payouts need separate reviewed coin selection. The exact-input helper cannot prepare those transactions. Old confirmed outputs alone are insufficient evidence that a particular exit has just been paid.

## Mainnet dependencies still outstanding

No live deployment, operating quorum, lender capital or independent security audit is included. Before public deposits, review the contract and custody design, address key rotation and service failure, establish independent signers, durable payout reconciliation, fee reserves, a monitored oracle and liquidation coverage. Verify the installed Noir version supports t3 sends, fees, account changes, signatures and recovery. Use a restricted, explicitly authorized pilot before any public offering. Do not bypass wallet security warnings.

After a reviewed deployment, verify the constructor roles, cap and bytecode against the reviewed build. Configure the checksummed `ZECNB_POOL_ADDRESS`, Keccak hash of the deployed runtime code (including immutables) in `ZECNB_POOL_CODE_HASH`, and `BSC_RPC_URL`. Operator CLI proposals use `ZECNB_OPERATOR` as the public sender address for gas simulation. The app is read-only until `ZECNB_ENABLE_POOL=true`. This flag only controls the UI. A deployed contract can be called directly. No secrets belong in these settings.
