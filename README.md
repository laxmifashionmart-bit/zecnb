# ZECNB

[![Use ZEC on BNB Chain](public/share.jpg)](https://zecnb.vercel.app)

**Buy a BEP-20 token with native ZEC, or borrow BNB Chain USDT against it.**

[Open ZECNB](https://zecnb.vercel.app) · [Check mainnet evidence](https://zecnb.vercel.app/proof) · [Try the simulation](https://zecnb.vercel.app/demo) · [Hackathon submission](docs/submission.md)

ZECNB connects Zcash and BNB Smart Chain (BSC, chain 56). It solves two different problems for ZEC holders. A buyer can set a minimum token output before committing ZEC and keep the delivered USDT if the trade no longer qualifies. A borrower can keep exposure to ZEC by placing it in transparent custody while a lender supplies USDT on BSC.

## One wallet across both chains

[NoirWallet mainnet test guide](docs/shielded.md) · [Shielded trade](https://zecnb.vercel.app/trade?source=shielded) · [V2 loan](https://zecnb.vercel.app/custody?privacy=shielded) · [Visibility by participant](https://zecnb.vercel.app/privacy) · [Choose transaction references](https://zecnb.vercel.app/proof#disclose)

Trading can check for a single matching public deposit with no transparent Zcash inputs. The separate [V2 custody contract](contracts/CustodyShielded.sol) records commitments to the borrower's shielded return address and payment references. A borrower confirms receipt in NoirWallet before closing. The vault, amounts, timing and BSC participants are public. The custodian holds the ZEC and sees the private handoff. Both a protected purchase and a V2 loan have completed on mainnet with NoirWallet on both chains.

[Get BNB for gas](https://zecnb.vercel.app/trade?gas=1) converts a separate ZEC payment into native BNB through 1Click. The first estimate uses no wallet addresses. Before any payment, the user approves a signed quote request and reviews a fresh single-use deposit. [Portfolio](https://zecnb.vercel.app/portfolio) shows wallet balances, tracked assets, vault positions and local activity. Opening an archived order requires its local password. See the [gas and recovery guide](docs/shielded.md#gas-and-recovery).

## Review in a browser

No extension, funds or sign-in are needed for these checks.

| Open | What to check |
| --- | --- |
| [Trade](https://zecnb.vercel.app/trade) | Search for CAKE or import a BSC token by contract. Compare its identity, routes and minimum output. A quote alone moves no funds. |
| [Price protection](https://zecnb.vercel.app/demo) | Run **Market drops**. The simulation quotes 46.99 CAKE against a 47 CAKE floor and leaves 67 USDT in the wallet. Export the receipt and load it in [Verify](https://zecnb.vercel.app/verify). |
| [Borrow](https://zecnb.vercel.app/custody?privacy=shielded) · [Earn](https://zecnb.vercel.app/custody?privacy=shielded&mode=supply) | Inspect the native ZEC custody pilot. A fresh pool starts empty. Borrowing depends on funded liquidity and collateral. |
| [Proof](https://zecnb.vercel.app/proof) | Compare the shielded results, or enter an ID from one of the earlier transparent runs to match it locally. Open a match in an explorer to inspect the transaction. Use [Verify](https://zecnb.vercel.app/verify) for simulation receipts or a separate on-chain check of supported BSC trade receipts. |

## What ran on mainnet

These are historical results from four team-funded tests. Market quotes and pool liquidity change.

| Flow | Input | Result |
| --- | --- | --- |
| Shielded purchase | 0.0015 ZEC from shielded funds | 1Click delivered 0.92710231431241584 USDT. The wallet approved and spent exactly 0.91 USDT for **0.648940777462279624 CAKE**. |
| Shielded V2 loan | 2 USDT supplied, 0.00115101 ZEC pledged | The borrower drew **0.25 USDT**, repaid 0.250575342465753424 USDT and confirmed 0.00111501 ZEC in the shielded wallet. The loan closed. |
| Protected purchase | 0.01 native ZEC | 1Click delivered 6.764646221631943246 USDT. An exact 6.70 USDT approval and PancakeSwap V3 swap returned **4.609373555159131046 CAKE**, above the 4.60 minimum. |
| Custodial loan | 2 USDT supplied, 0.00109101 native ZEC deposited | The borrower drew **0.25 USDT**, repaid 0.250575342465753424 USDT and received 0.00107101 ZEC after the 0.00002 ZEC return fee. The loan closed and the lender withdrew. |

In the earlier transparent runs, the loan used NoirWallet for both networks. The team controlled both loan accounts. One served as lender and custodian. The trade used NoirWallet for Zcash and a separate EVM wallet for BSC. These small tests establish functionality. They provide no evidence of audited safety, third-party deposits or sustainable net yield.

[Evidence checklist and exact accounting](docs/submission.md#evidence-checklist) · [Build history](BUILD_STATUS.md)

## Run locally

Use Node.js 24 and pnpm 11.25.0. Linux x64 is the tested environment for the Anvil integration tests. The simulation needs no API key or wallet.

```sh
git clone https://github.com/laxmifashionmart-bit/zecnb.git
cd zecnb
pnpm install --frozen-lockfile
pnpm dev
```

Open [localhost:3000/demo](http://localhost:3000/demo). Choose **Limit met** to simulate a completed purchase or **Market drops** for the refusal. [Market scenarios](http://localhost:3000/demo#markets) also include an unlisted asset and funding without a purchase. The [pool simulation](http://localhost:3000/pool-demo) models a separate lending design. Reproduce the actual custody contract with the fork test below.

The local custody interface can request **real mainnet signatures** on loopback. For a no-funds review, leave wallets disconnected and use the simulations and isolated tests.

## Reproduce the checks

Run commands from the repository root. Stop the development server before the production build. The basic checks below run without a funded wallet.

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm test:evm
pnpm verify:receipt docs/evidence/refusal.json
pnpm build
pnpm run scan
pnpm exec playwright install --with-deps chromium webkit
pnpm test:e2e
```

The browser suite starts a local production server on port 3000 unless `TEST_URL` is set. The following tests need network access. Anvil executes transactions on a disposable local chain using synthetic balances. Set `BSC_FORK_RPC_URL` if a public node limits requests. A provider with historical state is required for pinned blocks.

| Command | Coverage |
| --- | --- |
| `pnpm test:custody` | Recompile and compare the lending artifact. Test two lenders, two borrowers, overbooking, repayment, interest, expiry and refund authorization using fixture Zcash IDs. |
| `pnpm test:any-fork` | Import newly deployed tokens, simulate trades, execute router calls and exercise a price move on a BSC fork. |
| `pnpm test:browser-fork` | Run the fork through the browser after a production build. Set `CHROMIUM_PATH` if Chromium is outside `/usr/bin/chromium`. |
| `pnpm test:fork` | Original pinned fork test. Requires both `BSC_FORK_RPC_URL` and `BSC_FORK_BLOCK`. See [verification](docs/verification.md). |
| `pnpm run doctor` · `pnpm probe:markets` | Inspect upstream availability and market data. |
| `pnpm exec tsx scripts/zec-quote.ts` | Request a signed 1Click dry quote with disposable addresses. Requires provider availability. No deposit is requested. |

For the browser test with real Zcash software and disposable regtest coins, follow [the custody test instructions](docs/custody.md#reproduce-isolated-checks). The test injects a Noir-compatible provider. The [protected buy guide](docs/zec-buys.md) includes a historical CAKE fork and the [Phase 2 report](docs/phase-2.md) documents additional market coverage.

## Integration guide

### Wallets

The [Zcash Wallet Adapter](https://github.com/NoirWallet/zcash-wallet-adapter) connects NoirWallet for funding in [wallet.ts](src/adapters/wallet.ts). A compatible NoirWallet installation also exposes an EIP-1193 provider for BSC. Zcash and BSC require separate permissions. The [custody adapter](src/adapters/custody-wallet.ts) uses NoirWallet’s Zcash and EVM interfaces and checks chain, account, pool code and state before transaction review. Wallets sign locally. No seed or signing key is needed on the server.

[NoirWallet capabilities](docs/noir-coverage.md) · [Wallet testing](docs/noir-testing.md)

### Funding and trading

1. [Fund](https://zecnb.vercel.app/fund) converts native ZEC to BSC USDT. [Trade](https://zecnb.vercel.app/trade) binds a purchase to the verified delivery. The [1Click adapter](src/adapters/pilot.ts) checks the signed terms, recipient, limits and provider status. The app checks BSC transfers and balances separately.
2. The [market engine](src/adapters/engine.ts) identifies tokens by contract and checks supported PancakeSwap V2 and V3 routes. CoinGecko, GeckoTerminal and DEX Screener supply discovery data. Charts never determine execution amounts.
3. The [purchase adapter](src/adapters/buy.ts) requotes the path and tests the user floor, route minimum, slippage, expiry, impact and gas budget. BSC execution uses BNB for gas. If the purchase stops after delivery, the wallet keeps its USDT. Any outstanding approval requires separate review.

The mainnet purchase path covers eligible routes after verified funding. Existing-balance sales and reverse conversion to native ZEC are separate from the tested flow. [Portfolio](https://zecnb.vercel.app/portfolio) reads balances and allowances. [Activity](https://zecnb.vercel.app/orders) provides recovery tools.

[Funding setup](docs/mainnet.md) · [Protected purchases](docs/zec-buys.md) · [Provider configuration](docs/integrations.md)

### Custodial lending

[CustodyPool.sol](contracts/CustodyPool.sol) manages BSC membership, USDT shares, reservations, debt, repayment and interest. The [loan calculations](src/domain/custody.ts) target 35% loan-to-value. The pilot charges seven days of interest at a 12% annual rate. The lender portion uses 8% annually on repaid principal and the custodian receives the difference. The app and custodian check a 40% maximum against fresh market data. A borrower can reserve at most the available liquidity within the 2 USDT pilot cap. The pool permits one reservation per borrower and 32 over its lifetime.

The custodian controls native ZEC on Zcash throughout the loan. The app checks transparent transaction outputs through [Blockchair](src/adapters/custody-proof.ts). The custodian independently checks the deposit, releases USDT and signs the native return after repayment. BSC cannot enforce a Zcash payout. A custodian can lose or withhold collateral, and a borrower default can lock lender capital. The unaudited, invitation-only pilot is for testing with the operator’s own funds.

Deposits, payouts and BSC records are public and linkable in this flow. An optional shielded funding source in the trading product does not hide BSC activity. Sharing IDs or journals can connect accounts across chains. Keep original wallet journals and recovery data private.

[Custody runbook](docs/custody.md) · [Privacy model](docs/privacy-and-safety.md)

## Deployment

Use the Next.js preset on Vercel or a Node.js 24 host with HTTPS. Run `pnpm build` and `pnpm start` for a self-hosted production server. No application database is required. Start with [.env.example](.env.example) and keep provider secrets in the host’s server-only configuration.

| Setting | Purpose |
| --- | --- |
| `APP_ORIGIN` | Exact HTTPS origin with no trailing slash for public funding. Set a separate exact value per environment. |
| `BSC_RPC_URL`, `BSC_FALLBACK_RPC_URL` | BSC providers for transaction simulation, finalized and historical state. Public defaults may have rate or history limits. |
| `BSC_ARCHIVE_RPC_URL` | Optional server-only BSC archive for historical delivery and purchase checks. Set this to replace the public archive fallbacks. |
| `ONECLICK_API_KEY`, `ZECNB_ENABLE_PUBLIC_FUNDING`, `ZECNB_ENABLE_ZEC_BUYS` | A registered provider key and explicit funding flag enable public funding. The buy flag additionally enables protected purchases. Leave both flags off for simulation. |
| `COINGECKO_PLAN`, `COINGECKO_API_KEY` | Optional matching demo or pro plan credentials. Public discovery uses GeckoTerminal by default. |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Configure both for a shared limiter. Vercel production without Upstash requires the [project firewall rule](docs/integrations.md). |
| `NODE_USE_ENV_PROXY` | Set to `1` in environments that require the Node.js HTTPS proxy. Exclude loopback from proxying for local tests. |

Check [API health](https://zecnb.vercel.app/api/health) for `publicFunding` and `zecBuys`. These flags govern the trading product. Custody requests follow a separate [origin policy](src/domain/trial-origin.ts) for the production domain and loopback. A custodian deploys a pool and shares its address with invited participants. The `ZECNB_POOL_*` settings belong to the separate multisignature project.

Keep logs free of request bodies, credentials and recovery data. To pause new purchases, turn off the buy flag and redeploy while keeping status tracking available for existing transfers. A deployment rollback cannot undo a broadcast transaction. Preserve the journal and reconcile existing activity before retrying.

## Other implementations

- [BSC testnet](docs/testnet.md) uses chain 97 test assets.
- [Fixed loan](docs/small-loan.md) uses Omni-wrapped collateral. Its separate lender-side mainnet test did not establish a full loan cycle.
- [Multisignature lending](docs/borrow.md) and [independent bridge](docs/bridge.md) have isolated local tests. The recorded [local loan](docs/evidence/local-loan.json) and [bridge log](public/bridge-regtest.json) use test chains.
- [Earlier verification logs](docs/evidence) and the [captioned simulation](docs/evidence/walkthrough.mp4) document development. The [recording plan](docs/recording.md) covers the two completed mainnet flows.
