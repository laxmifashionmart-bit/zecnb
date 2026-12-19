# Borrowing against ZEC

Open [/borrow](http://localhost:3000/borrow) after following the repository setup. The planner, market reads, 1Click dry quotes and account monitor work without a wallet or a partner credential. Leave the public funding and buy flags off for development.

## Routing and custody

1. The intended source is native ZEC, which would leave Noir for a bridge. The collateral on NEAR Intents is the representation `nep141:zec.omft.near`, with eight decimals. Posting collateral would place it at risk of liquidation.
2. [Templar's ZEC market](https://api.templarfi.org/v1/markets/izec-ixlmusdc.v1.tmplr.near) lends its suppliers' Stellar USDC on Intents, with seven decimals. ZECNB checks the exact market, asset IDs, oracle contract, decimals, active status, opening terms, USDC availability and ZEC bridge limits. Market and price data must be at most one minute old. Check the [risk schedule](https://docs.templarfi.org/guide/risk-parameters.html).
3. The payout estimate uses 1Click exact input from that USDC balance to [BSC USDT](https://bscscan.com/token/0x55d398326f99059fF775485246999027B3197955). Repayment uses the opposite direction with exact output. These are signed dry quotes with unrelated disposable addresses. The service checks signature, asset, amount, limits, freshness, endpoints and request fields. The estimates expire in 30 seconds. BSC USDT is not itself the loan debt.
4. The existing [Trade page](http://localhost:3000/trade) also offers direct and gas quote comparisons. The regular mainnet trade remains a separately authorized conversion to USDT and a protected V2/V3 purchase. BNB is required for BSC execution. Gas quotes do not fund a wallet or deduct a reserve.
5. A real payoff must account for the current open interest snapshot, any outstanding fees and funds still in flight. Confirm zero debt and withdrawal finality separately. The local rehearsal projects interest at constant APY. It has no effect on a real position. A bridge fee estimate excludes Zcash transaction fees and any changes since the snapshot.

## Data and security

- An ordinary visitor can use a calculation with no wallet. A monitoring request shares the entered public NEAR account with ZECNB and Templar. Stop monitoring to clear it. The optional encrypted local draft holds only the two amounts and duration. There are no background alerts after closing the page.
- The local opening cap is the lower of 35% LTV and the protocol limit, further capped by available liquidity. The 35% cap is a ZECNB planning choice. It does not guarantee a safe loan. The stress chart varies the ZEC price alone.
- The optional server-only TEMPLAR_API_KEY enables an EIP-191 universal-account lookup and unsigned partner inspection where the service grants access. The inspection only displays method names, recipients and summary metrics. It cannot sign or relay provider-supplied transactions. Never use a production key on an untrusted preview.
- Read-only monitoring and unsigned previews are separate from live borrowing. No collateral address, contract signature, debt, transfer, repayment or withdrawal is created. The relay rejected the uncredentialed integration check. A prior deployment review also identified a retained full-access permission on the market account. Confirm current authority, deployed code and audit coverage independently before enabling borrowing. See [Templar security](https://docs.templarfi.org/guide/security-overview.html).
- Live work still requires a tested account creation and recovery flow, scoped relay permissions, independent decoding and user review of each transaction, bridge deposit and refund verification, delivery and repayment proofs, and confirmed collateral return. A successful provider response alone cannot certify these steps.
- A Zcash shielded source can hide the source address. Provider metadata, the public collateral position, BSC transfers, timestamps and matching amounts can link activity. Incognito does not hide public contract calls. No viewing key is needed.

## Reproducible checks without spending

Run `pnpm test`, `pnpm test:evm`, `pnpm build` and `pnpm test:e2e`. The browser tests supply isolated market and wallet fixtures. They do not exercise an installed extension.

- In Borrow, review the market timestamp, USDC debt, liquidity and liquidation price. Increase the price drop until the risk warning appears. Set an amount above the starting limit and confirm the app refuses it.
- Try both quote buttons. Review the minimum USDT payout and the opposite conversion cost. Let a quote expire. Check that no address for sending money appears.
- Rehearse the deposit, borrowing and conversion. Add collateral, partially repay, then fully repay. Confirm withdrawal is unavailable with outstanding debt. Reset and restore a saved plan. The simulation must never produce a blockchain hash.
- To monitor an existing position, use an account you are comfortable disclosing. Verify failed reads do not display a zero loan. Test Stop monitoring.
- In Connect Noir, use Check Noir compatibility before authorizing an account. See the [wallet feature matrix](noir-coverage.md) for device tests.

## Mainnet checks before a funded test

Run `pnpm exec tsx scripts/borrow-check.ts 0.011 1` for a read-only probe of a hypothetical 0.011 ZEC position with 1 USDC debt. It reads the market code hash, full-access key count, assets, oracle, collateralization ratios and liquidity at one finalized NEAR block. It also checks bridge limits, Templar relay configuration and two independent signed 1Click dry quotes. No user address, signature, collateral or live loan is required.

The planner compares each Noir balance separately with the larger of the deposit minimum and the withdrawal minimum plus the withdrawal fee. Network fees are extra. Request both quote directions to compare the estimated repayment with the minimum payout. The gap disappears when either estimate expires or the amounts change.

The server only reports a verified relay read after it receives valid mainnet universal-account configuration. HTTP 403, disabled accounts and invalid configuration leave market reads available without advertising that access. A successful configuration read does not establish signing authority, sponsorship, repayment capability or withdrawal safety. Keep credentials server-side. See the [relay scopes](https://api.templarfi.org/docs?spec=relayer) and [Templar security model](https://docs.templarfi.org/guide/security-overview.html).
