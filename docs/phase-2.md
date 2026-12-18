# ZECNB Phase 2 evidence report

This release supports open BEP-20 discovery, contract import, route simulation and exact BSC transaction review. It has no mainnet sender. No mainnet funds moved. Test transactions used a local fork with disposable accounts and synthetic USDT. Those results say nothing about native ZEC delivery.

## Decisive acceptance run

[Isolated test transcript](evidence/phase2/fork.txt) · BSC chain ID 56 · forked at block 140020707, 18 December 2026, 06:54:49 UTC. All IRIS addresses below are local test deployments. They are not public token listings or addresses to fund. The local blocks and transaction identifiers in the screenshots exist only on that disposable fork.

The harness started the production build and then deployed a fresh six-decimal token from a randomized disposable creator. It created liquidity through the actual PancakeSwap V2 factory on the fork. Both discovery feeds were empty and candles were unavailable. Playwright entered the address in the production selector, inspected the returned contract and selected **Use existing USDT**. The browser never had a signing provider. A separate loopback-only test client independently checked the exact approval and swap calldata shown by the UI and submitted it to Anvil. The verifier checked the canonical block, call, deadline, approval, logs, remaining allowance and before/after balances. Playwright saved the receipt, reloaded Orders and checked the transaction hash. It sold the holding for USDT and verified the sale.

The second IRIS contract was created after the first round trip. It had nine decimals and only a WBNB pair. The same server and browser repeated the flow without a list update, restart, reconfiguration or redeployment. A third contract had only a V3 pool. The harness exercised this one through the engine directly. All buys used 25 synthetic USDT. Minimums below are raw output units.

| Local contract on 56 | Decimals | Discovery | Buy | Sell | Enforced minimum, buy / sell | Result |
|---|---:|---|---|---|---|---|
| `0x11261d2AAe28f775618a3558F36AfA862Af3Ca4b` | 6 | Pasted address | V2 direct | V2 direct | 24812194 / 24750783423071315939 | Browser + fork. Received 24.936878 IRIS, sold for 24.875159219167151697 USDT |
| `0x3D6c7fB530711d5CD596f9eDfEfC380255b1DD43` | 9 | Pasted address | V2 via WBNB | V2 via WBNB | 57336098 / 24627181973907688806 | Browser + fork. Received 0.057624219 IRIS, sold for 24.750936657193657091 USDT |
| `0x78F1A3086C1806E359cDD4f88C42Ee99088EbCFc` | 8 | Direct RPC | V3 direct 500 | V3 direct 500 | 2486194127 / 24850131526601984663 | Engine + fork. Received 24.98687564 IRIS, sold for 24.97500655939897956 USDT |
| `0x3Dc06e1AF6aCd921613d7F5e3BB41fB7429b56C3` | 6 | Pasted address | No pool | None | No call | Browser + fork. Funding and execution refused |
| `0xb9A7fD674410121c6b21832073499C8b95A7e469` | 6 | Direct RPC | Thin V2 pair | None | No call | Fork. 50 USDT input reserve, depth check failed |
| `0x1B54A08223f004781669DfF148D3b2Fdb59D05F0` | 6 | Direct RPC | V2 | Sale blocked | No call | Fork. Simulated round trip failed |
| `0xe7e957801dA1c49E95c84FD2CaE3012ada2b2e06` | 6 | Direct RPC | V2 | Unsupported | No call | Fork. 10% transfer tax rejected |

The test also raised the floor above the fresh quote in the browser. No signature or funding request was possible. For the separate on-chain test a second account spent 8,000 simulated USDT after preparation. The first account's protected swap reverted, its input was unchanged and its gas cost was 386352000000000 wei. A failed purchase cannot reverse an earlier conversion. An unused approval can remain after a revert.

## Public BSC probes

[Raw probe records](evidence/phase2-markets.jsonl) include the contract and code hash, block, time, path, ordered fee tiers, pool addresses and input/output depths, number of quotes, impact, simulation gas and reverse output. All probes used chain 56 on 18 December 2026 and 25 USDT, with 50 bps tolerance. The selected path shows the intermediate if any. Each simulated sale used the reverse path and fee order after the simulated buy. The depth column is the first hop's input depth in USDT, rounded down. V3 uses virtual active liquidity. It is different from the indexer's USD liquidity figure.

| Target and contract | Decimals | Block and UTC | First depth | Buy / reverse sale | Buy floor raw | Verification |
|---|---:|---|---:|---|---:|---|
| USDC `0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d` | 18 | 140019318 · 06:44:19 | 6,129,254,878 | V3 direct 100 / direct | 24842834570055597186 | Direct RPC, read-only round trip passed |
| BTCB `0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c` | 18 | 140019333 · 06:44:25 | 1,407,295 | V3 direct 100 / direct | 554616373264816 | Direct RPC, read-only round trip passed |
| DOGE `0xbA2aE424d960c26247Dd6c32edC70B295c744C43` | 8 | 140019338 · 06:44:28 | 16,248,010 | V3 WBNB 100, 2500 / WBNB 2500, 100 | 54362873883 | Direct RPC, read-only round trip passed |
| WBNB `0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c` | 18 | 140019343 · 06:44:30 | 16,248,087 | V3 direct 100 / direct | 57719387410155871 | Direct RPC, read-only round trip passed |
| CAKE `0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82` | 18 | 140019347 · 06:44:32 | 16,248,210 | V3 WBNB 100, 500 / WBNB 500, 100 | 17924975453788062750 | Direct RPC, read-only round trip passed |
| USDT `0x55d398326f99059fF775485246999027B3197955` | 18 | 140019352 · 06:44:34 | — | Funding only | 25000000000000000000 | Direct RPC, no self-swap or approval |

The application checks a bounded set of PancakeSwap routes. Liquidity, eligibility and prices can change. A state overlay does not prove that every sale will succeed. A simulation can miss a future blacklist, a delayed fee, a rebase, a conditional transfer or a proxy change.

## Browser evidence

These screenshots show the final production build against a **local fork with synthetic balances**. The [repeat run](evidence/phase2/repeat.txt) used block 140022114 and fresh addresses. For example, the six-decimal token was `0xe2d3aDb53C33A24368065DaB9E2Ca832404745A3`. The earlier table corresponds to the first transcript. The image widths are 390 and 1440, taken at viewport heights 844 and 900 with full-page capture. Indexers were intentionally unavailable.

| Screen | Mobile | Desktop |
|---|---|---|
| Selector | [390](evidence/phase2/selector-390.png) | [1440](evidence/phase2/selector-1440.png) |
| Contract inspection | [390](evidence/phase2/import-390.png) | [1440](evidence/phase2/import-1440.png) |
| Route comparison | [390](evidence/phase2/routes-390.png) | [1440](evidence/phase2/routes-1440.png) |
| No route | [390](evidence/phase2/blocked-390.png) | [1440](evidence/phase2/blocked-1440.png) |
| Verified local receipt | [390](evidence/phase2/success-390.png) | [1440](evidence/phase2/success-1440.png) |
| Floor refused | [390](evidence/phase2/skipped-390.png) | [1440](evidence/phase2/skipped-1440.png) |

## Native ZEC boundary

The Noir connection, transparent refund validation, 1Click catalog lookup, exact-input and exact-output request construction and signed response checks are implemented. The public catalog check passed. A funded native ZEC transfer was never requested. This environment lacks a registered 1Click API key and approved dry access. A signed live provider response and connected Noir wallet would be required to verify an actual deposit-specific wallet fee. There is no authorized 1Click testnet. No live funding, approval, purchase, sale, reverse payout or shielding is enabled. The production API rejects writes. Read-only status recovery can check an existing quote with credentials. It cannot bootstrap a deposit.

When a registered provider and product authorization are available, the funding review and attribution adapters still require provider terms, origin eligibility and end-to-end validation. A durable local journal can enforce same-browser revisions. A separate device has no shared replay protection. There is no live submission handler or production replacement tracker in this build. USDT is the settlement asset. Native BNB is reserved for gas. Return to native ZEC needs a separately validated provider, transparent receipt disclosure and separate consent. A shielded receipt is never assumed.

## Reproduction

See [setup and safety](integrations.md) and [verification](verification.md). Use Node 24, pnpm 11.25 and Linux x64. No external credentials are required for wallet-free replay, arithmetic tests, local EVM checks or public probes. The fork test requires BSC RPC access and the production browser harness requires Chromium. Each run creates new addresses and local transaction hashes. Do not look those hashes up on a public network.

## Release scope and changed files

[File manifest since 48e5fe5](evidence/phase2/changed-files.txt) · [Local production terminal](http://localhost:3000/trade) · [Wallet-free replay](http://localhost:3000/demo#markets)

| Area | Changes |
|---|---|
| Selection and display | Trade, Markets, Portfolio, token selector, chart and watchlists use BSC contract identity. Search merges GeckoTerminal or CoinGecko with DEX Screener. A paste or deep link goes straight to BSC read calls. Full contract and warnings are shown before import. |
| Engine and preflight | Asset, route and engine adapters enumerate bounded V2 and V3 markets, compare output, check depth and simulate the round trip. Market terms bind specific contracts, decimals, account, budget, deadline, gas cap and minimum. The encoded minimum takes the largest of the user limit, binding route limit and rounded-up slippage limit. |
| Funding and recovery | The funding, settlement and conversion adapters separate dry pricing, fee and source checks, verified USDT attribution and purchase review. The credit state machine and encrypted journal track reservations and revisions. A balance by itself cannot prove delivery. |
| Verification and positions | The proof reader, CLI, Orders, Verify and portfolio calculations separate saved details from verified fills. The browser shows unknown basis for imported balances. A separate calculation checks ordered, independently verified fills against the observed quantity. It does not automatically trust saved browser copies. |
| Checks and operations | Added a reproducible market probe, disposable Solidity fixtures, production browser fork test, offline scenarios, integration and browser cases, evidence and setup instructions. The lockfile and brand assets are unchanged. |

### Replay fixtures

All rows here use chain 56 as a simulation setting. The addresses and figures below come from fixtures. They provide no evidence of available liquidity or settlement.

| Asset | Decimals | Scenario and route | Minimum and outcome |
|---|---:|---|---|
| IRIS `0x2222222222222222222222222222222222222222` | 6 | Unlisted fixture, V2 via WBNB. Separate sale reverses the path. | Buy 2.123456 with limit 2.12. Sell 2.12 for 24.76 USDT with limit 24.6362. The drop to 2.119999 skips the buy. |
| IRIS `0x3333333333333333333333333333333333333333` | 6 | Unavailable fixture | No route, zero funding requests. |
| CAKE `0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82` | 18 | Original 67 USDT replay | 47.113 clears 47. A 46.99 quote skips the purchase, including after approval. |
| USDT `0x55d398326f99059fF775485246999027B3197955` | 18 | Funding-only fixture | 25 USDT retained, no approval, purchase or sale. |

### Remaining boundaries

- Native BNB output and automatic unwrap are unavailable. Native BNB pays gas. WBNB is a separate BEP-20. Other exchanges, unsupported fee tokens and bonding curves have no execution adapter. The current route set covers PancakeSwap V2 and V3, direct or via a single verified intermediate. Output and gas are compared separately.
- The public runtime supports inspection, previews and verification. Execution remains deliberately absent. The isolated harness uses loopback only. A production release requires explicit authorization and integration of wallet submission, replacement tracking and recovery with the approved provider. The current replay and fork tests do not validate those production operations.
- No standalone 36-case reference bundle was in the checkout or attachments. The original repository tests and the arithmetic cases from the briefs were exercised. Physical phones, wallet extensions, an approved 1Click account and live transfers were unavailable. The optional authenticated CoinGecko plan was not exercised. No public deployment, remote CI or independent security audit took place.

## Verification results

[Build and test output](evidence/phase2/checks.txt) · [API checks](evidence/phase2/api.txt) · [Engine-only fork](evidence/phase2/engine.txt) · [Browser fork](evidence/phase2/repeat.txt)

| Check | Result |
|---|---|
| Baseline | Production build, original 59 unit tests, 27 browser tests and isolated EVM checks passed before editing. |
| Install and production build | Frozen pnpm install, ESLint, TypeScript and webpack production build passed. Served /trade over port 3000. |
| Unit and adapter | 112 of 112 passed across three files, including all eight Phase 2 precision fixtures. |
| Browser | 33 of 33 passed. Desktop Chromium, mobile Chromium and mobile WebKit each ran 11 cases. Keyboard, touch-sized controls, stale quotes, disconnected wallets, offline replay, receipt checks and hard gates were covered. |
| Local EVM and original fork | Passed. The CAKE regression ran on BSC state at block 140020483. The legacy refusal verified as a simulation. |
| Dynamic fork | Browser and engine runs passed. The separate final engine run at block 140022620 repeated both V2 paths, V3, four refusals and the adverse move. |
| Public reads | Six chain-56 checks. The DOGE API returned a simulated eligible path at 140022095 and below_minimum at 140022103. An initial feed check was unavailable. The repeat doctor returned 100 candles, two fresh RPC snapshots, finalized headers and provider catalog metadata. The live browser smoke check passed with no client errors. |
| Security checks | Eight disabled endpoints refused requests and seven malformed quote requests were rejected. The production dependency audit reported no known vulnerabilities. A scan of 97 source and client files found no known key patterns or private provider configuration. |

Use the [reproduction steps](verification.md#phase-2-reproduction) to repeat the checks. The terminal uses public RPC and indexers by default. Records of earlier prices are point-in-time observations.
