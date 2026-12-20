# ZECNB

Fund with ZEC. Trade on BNB Chain.

## Independent ZECNB Bridge · test networks

[Inspect the recorded run](https://zecnb.vercel.app/bridge) · [Run the full test and set up NoirWallet](docs/bridge.md) · [Local transaction log](public/bridge-regtest.json)

A one-use multisignature Zcash vault backs a restricted zZEC receipt for our fixed loan. The isolated Zcash regtest and Anvil flow exercises deposit, mint, borrowing, repayment, burn and a native payout through two operator roles. The browser test uses an emulated NoirWallet provider. An installed extension and public testnet settlement still need field testing. The bridge is unaudited and has no mainnet mode. The existing mainnet offer below remains separate.

## Mainnet evidence · BNB Smart Chain

**Use the [wallet-free demonstration](https://zecnb.vercel.app/pool-demo) while the domain warning is active. Do not connect or sign on a flagged site.** The [Omni tracker](https://zecnb.vercel.app/trial#bridge-status) accepts a deposit or withdrawal transaction ID. An intermediate NEAR record does not prove BSC delivery.

Two accounts in NoirWallet tested the lender side of the [fixed loan contract](https://bscscan.com/address/0xe845741908AadfC4841672C9Efaf2E50D099A037). The following transactions were independently checked on chain 56.

| Verified lender action | BSC block | Evidence |
| --- | --- | --- |
| Deploy the loan | 140413129 | [Factory transaction](https://bscscan.com/tx/0x0a7dc4f0da8c9f7844fa8d1f7f0589bc29d272d71fd7bec2bcf7e13c50773919) |
| Approve exactly 0.50 USDT | 140413382 | [Approval](https://bscscan.com/tx/0xe8500c253e6af6865a6e3854c5ae2e7ed21d6b907dc4e71c6436baaa32a652d0) |
| Supply 0.50 USDT | 140413508 | [Funded offer](https://bscscan.com/tx/0x9afdb2e9df2262285e3d3eb38d86e0ebd0633bda56c707a87c9e5e2b4eadbd0d) |

At finalized BSC block 140416234, the contract held 0.50 USDT and the lender allowance was zero. The borrower’s 0.003 ZEC was indexed on the Zcash to NEAR leg. BSC collateral delivery, loan draw, repayment and native redemption were unverified at that snapshot. The [local replay](docs/evidence/local-loan.json) uses disposable chains. The earlier [mainnet CAKE purchase](https://bscscan.com/tx/0x378c6ea35fbe1a909adb91444fd8b229e44f445d610cc6798dc8f521af811d00) is a separate trading flow.

## Demonstrate a ZEC-backed USDT loan

For the separate [small mainnet trial](docs/small-loan.md), use two accounts in NoirWallet on [the production trial page](https://zecnb.vercel.app/trial) or localhost. One supplies 0.50 USDT. The other bridges 0.003 ZEC via Omni and pledges wrapped ZEC. The contract is unaudited and native redemption has not been tested with real funds. Choose **Check route and fees** before spending gas.

Run `pnpm install --frozen-lockfile` and `pnpm dev` with Node 24. Open [the interactive demo](http://localhost:3000/pool-demo). Supply 20 test USDT, post 0.01 simulated ZEC, draw 2 USDT, advance the clock, repay, release collateral and withdraw the stake. Export the receipt to [Verify](http://localhost:3000/verify) to replay the contract locally. No wallet or funds are required.

For the two-chain test, see [native Zcash regtest and the BSC fork](docs/borrow.md#reproduce-without-real-funds). The [recorded local run](docs/evidence/local-loan.json) shows the loan, repayment and collateral return on disposable chains. These hashes are local. No mainnet loan is claimed.

## Noir and lending development branch

[NoirWallet-only testing guide](docs/noir-testing.md) · [Wallet capability matrix](docs/noir-coverage.md) · [Borrowing integration and testing](docs/borrow.md)

Choose **Connect Noir → Check Noir compatibility** for a local check before granting access. Compatible Noir builds can supply both Zcash and BSC accounts. Separate account permissions are required. The original BSC wallet selector remains available. Funding supports a shielded or transparent source. A shielded send still has a public deposit, a transparent refund address and a public payout.

Optional [confidential settlement](https://docs.near-intents.org/integration/distribution-channels/1click-api/authentication) requires a separate 1Click user session. Only sign an empty intent for session authentication. The browser discards the refresh token. A short-lived access token passes through the application server for provider requests and can reveal private 1Click account data. The app never requests history or private balances. Use a dedicated receiving account. Reconnect the same account and renew the session to recover a confidential order. Never proceed through a wallet safety warning.

The [independent ZECNB pool](docs/borrow.md) uses native Zcash multisig custody and lender-supplied BSC USDT. The local two-chain tests exercise deposits, shares, draw, interest, repayment and a Zcash return. Mainnet lending in that pooled market is disabled. The pool has no live deployment or audited operators. The existing public release can differ from this checkout.

## Existing application

Search for a BNB Chain market or paste a BEP-20 contract. Choose a ZEC deposit ceiling or fixed USDT budget and set a minimum in the asset’s own units. The terminal also quotes sales to BSC USDT with a separate USDT floor. Conversion into USDT is separate. If a fresh price fails the floor, the purchase is skipped. There is no automatic trade, guaranteed fill or automatic conversion back to ZEC.

[Fund a BSC wallet with native ZEC](https://zecnb.vercel.app/fund) · [Mainnet test and evidence guide](docs/mainnet.md)

Public mainnet funding routes the selected ZEC source through 1Click to BSC USDT with explicit confirmation in Noir. In [Trade](https://zecnb.vercel.app/trade), select a BEP-20 contract and choose **Review ZEC purchase** to buy with a verified funding delivery. See the [protected purchase guide](docs/zec-buys.md). Mainnet sales, independent wallet-balance trades, returns and shielding are disabled. A wallet-free simulation and isolated EVM tests are available to everyone.

[Test with faucet funds on BSC Testnet](https://zecnb.vercel.app/testnet) · [Steps and safety checks](docs/testnet.md)

The separate testnet page supports user-confirmed chain 97 swaps from tBNB into test USDC, purchases of test CAKE and sales back to test USDC. It cannot move native ZEC.

![ZECNB](docs/evidence/desktop-home.png)

## Run locally

Use Node 24 LTS and pnpm 11.25.0. The validated checkout uses Linux x64 for Anvil. Start from the directory containing package.json. No API key is required for the replay.

~~~sh
pnpm install --frozen-lockfile
pnpm dev
~~~

After installation the one-command replay is `pnpm dev`, then open [localhost:3000/demo](http://localhost:3000/demo). The local web server must be running. No remote API is needed for the simulation. For a production build run `pnpm build && pnpm start`. On hosts requiring an HTTPS proxy set NODE_USE_ENV_PROXY=1 before startup. The Cloud preview is for its owner only.

1. Choose **Limit met**. Review funding and select **Simulate funding**. Wait or step manually. Approve 67 simulated USDT, review the purchase, then simulate it. The receipt shows the enforced minimum and actual simulated output.
2. Choose **Market drops**. Repeat the funding review. The refreshed 46.99 CAKE is below 47.00, so the wallet keeps 67.00 USDT and zero purchase requests are made.
3. Try **Drops after approval**, wallet timeout, unknown status, partial delivery, surplus or expiry. Reload to resume paused. Export a redacted receipt and check it on /verify.

[Mobile refusal](docs/evidence/mobile-Market-drops.png) · [Terminal](docs/evidence/desktop-trade.png) · [Captioned walkthrough](docs/evidence/walkthrough.mp4)

## Trading by contract

1. Start at [Trade](http://localhost:3000/trade). Select the receiving token and paste a BSC address. Compare the full checksum with a trusted issuer. Inspect the decimals and proxy warning. Importing only selects and remembers a contract. Try [DOGE on BSC](http://localhost:3000/trade?chain=56&token=0xbA2aE424d960c26247Dd6c32edC70B295c744C43) for a non-18-decimal example.
2. For wallet-free pricing, enter a fixed USDT budget and minimum. Expand the route comparison. A ZEC-sized preview requires provider credentials, the two wallets and an explicit dry request. Holders can choose **Use existing USDT** or **Sell**. Reviewing a wallet transaction requires an eligible route, sufficient balances, gas and expiry. Review never sends a transaction.
3. [Portfolio](http://localhost:3000/portfolio) reads imported balances and router allowances. [Verify](http://localhost:3000/verify) checks opt-in public evidence and can save a copy in Orders. Recheck local copies independently. [Market replay](http://localhost:3000/demo#markets) works offline from providers, including an unlisted token, a failed floor and USDT-only funding.

[Phase 2 report and evidence](docs/phase-2.md) · [Probe records](docs/evidence/phase2-markets.jsonl)

## Architecture

| Location | Responsibility |
|---|---|
| src/app and src/components | App Router pages, accessible controls, scoped API handlers and chart |
| src/domain | Decimal parsing, versioned terms and digest, transitions, minimum rule, evidence schemas and position accounting |
| src/replay and src/storage | Event-driven synthetic orders, per-tab locking, reload recovery, encrypted live drafts |
| src/adapters | Wallet discovery, provider validation, public market reads, BSC registry checks, transaction planning and chain evidence |
| tests and scripts | Unit, browser, local EVM and pinned fork checks, doctor, verifier and captioned video |
| brand-kit and public | Original ZECNB assets and the navigation, favicon and wave assets used by the app |

Trade data comes from BSC RPC. CoinGecko or GeckoTerminal and DEX Screener provide discovery data where reachable. The indicative chart never sets transaction outputs. All human amounts are parsed to integers for decisions. The required minimum is the greatest of the accepted floor, route floor and the freshly quoted quantity reduced by slippage with upward rounding. Fee and gas currencies stay separate. Trade quotes disclose the target and order inputs to the API and RPC. Quote refresh never initiates a wallet action.

## Commands

~~~sh
pnpm run doctor
pnpm lint
pnpm typecheck
pnpm test
pnpm test:evm
pnpm test:fork
pnpm build
pnpm run scan
pnpm probe:markets
pnpm test:any-fork
pnpm test:browser-fork
pnpm exec playwright install --with-deps chromium webkit
pnpm test:e2e
pnpm verify:receipt docs/evidence/refusal.json
pnpm audit --prod
~~~

pnpm 11 reserves the bare doctor command. Use **pnpm run doctor** for this project. The production browser suite starts a server automatically on 3000 or uses TEST_URL. With a running server and network, `node scripts/smoke.mjs` verifies quote and chart rendering. With ffmpeg installed, `node scripts/walkthrough.mjs` reproduces the captioned cut from browser captures. The default fork command skips unless both variables are set. See [verification](docs/verification.md) for a reproducible example.

## Deployment and rollback

The default Node 24 deployment is read-only on mainnet. The [public funding flow](docs/mainnet.md) has separate setup instructions. Use the Next.js preset in Vercel, or an equivalent Node host with HTTPS, frozen pnpm installation and the build/start commands above. No separate database is needed. The app must have access to its configured RPC and chart domains. Copy .env.example to .env.local for local overrides. Keep server-only production values in the host secret manager. Never commit .env.local or set public credentials.

- Pin APP_ORIGIN to the exact HTTPS origin without a trailing slash. A localhost origin matching the Host header works for development. Use exact origins for each preview environment. Do not accept arbitrary forwarded hosts.
- For read-only deployments keep all ZECNB flags false. The example execution flags are reserved and do not enable a sender. ZECNB_ALLOW_DRY enables only a transparent, signed dry quote when a developer API key and approved inputs are available. Clear the legal and registration conditions first.
- BSC_RPC_URL and BSC_FALLBACK_RPC_URL default to public endpoints. BSC_FORK_* belong only in the test environment. Optional COINGECKO_PLAN takes demo or pro with a matching server-only key. Without a key the public GeckoTerminal feed is used.
- For shared limits use UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN together. Without Upstash, Vercel production requires the project firewall rule described in [integration notes](docs/integrations.md). A missing or unreachable limiter blocks API requests. Single-instance checks use an in-process limit. Configure edge abuse controls, HTTPS, and log redaction. Disable request-body logging and analytics. The proxy issues nonce-based CSP.
- Check /api/health for the intended publicFunding and zecBuys settings, /demo offline from upstream services, /trade with a fresh V2 or V3 quote, /markets, /orders, /privacy and /verify. Confirm funding/prepare rejects requests even when override flags are supplied. Check wallet compatibility with a dedicated account before any public announcement.
- On regression disable public funding and dry previews and restore the previous read-only artifact and its environment. Keep the journal readable. Do not clear user storage or retry operations. No deployment or external account creation is part of this checkout.

[Build status](BUILD_STATUS.md) · [Integrations](docs/integrations.md) · [Privacy and safety](docs/privacy-and-safety.md) · [Verification](docs/verification.md) · [Submission draft](docs/submission.md)
