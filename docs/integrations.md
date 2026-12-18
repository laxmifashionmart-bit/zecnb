# Integration record · 18 December 2026 UTC

| Service | What was checked | Boundary |
| --- | --- | --- |
| Noir 0.2.12 | Client-only WalletStore, NoirZcashWalletAdapter, mainnet transparent checksum, balance and account events. getMaxTransfer requires a real recipient, funding source and fee tier. | No extension or controlled account provided. No destination-specific fee inferred. Wallet network is configured and checked via adapter state and mainnet address. No source transaction or proof of shielded origin. |
| RHEA crosschain-sdk 0.1.9, aggregation 2.1.11 | The SDK's source catalog (chain 900010) listed native ZEC, 8 decimals, platform nearIntents. Destination catalog 56 exposed both exact contracts with 18 decimals. The optional reader uses createNoirSwapClient and exact input, rejects missing expiry and insufficient net. | A catalog is not a quote. No approved router, sender, refund or receiver. The SDK can build a deposit as part of execution. No automatic executor calls. The quote reader is unwired pending permission. No tested refund or reverse route. |
| 1Click SDK 0.1.26 | Public /v0/tokens included native ZEC and BSC USDT, no listed BSC CAKE at check time. Exact-output dry preview uses destination base units, buffered amountIn, signed fields, wallet-selected transparent refund and X-API-Key. | No developer key or approved addresses. Dry quotes, status and actual fees untested. No firm quote or deposit endpoint enabled. No testnet. |
| BSC / viem 2.58.14 | Both RPCs returned 56. Code, WETH, factory, decimals, token order, nonzero reserves, V2 fee math and exact-input routing checked on the same block. Finalized header available. | BscScan presented a browser challenge. Interface checks and fork behavior do not establish complete deployed source equivalence. |
| GeckoTerminal | Public API v2, network bsc, pinned CAKE/USDT and WBNB/USDT V2 pools. Base and quote checked by address, USD pool statistics and token-currency OHLCV. 100 hourly candles observed. | A read-only chart is not a fill. The API can rate-limit or lag. A project-specific CoinGecko demo/pro key opts into its onchain origin. That path is untested. |
| Wallet interoperability | EIP-6963 discovery, EIP-1193 fallback, manual chain switch to 0x38 and account invalidation. | Browser tests use a synthetic injected provider. Desktop extensions and mobile wallets remain unverified. |

### Contracts and routes

Review block 140010936. Registry bsc-56-v2.1 is restricted to chain 56. All three tokens answered 18 decimals. The checksummed values are generated in [registry.ts](../src/domain/registry.ts). Addresses are matched by identity, never by tickers.

| Role | Address |
|---|---|
| USDT | `0x55d398326f99059ff775485246999027b3197955` |
| CAKE | `0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82` |
| WBNB | `0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c` |
| Router | `0x10ed43c718714eb63d5aa57b78b54704e256024e` |
| Factory | `0xca143ce32fe78f1f7019d7d551a6402fc5350c73` |
| USDT / CAKE | `0xa39af17ce4a8eb807e076805da1e2b8ea7d0755b` |
| USDT / WBNB | `0x16b9a82891338f9ba80e2d6970fdda79d1eb0dae` |
| WBNB / CAKE | `0x0ed7e52944161450477ee417de9cd3a859b14fd0` |

At review the direct pool held about 364,453 USDT and 261,743 CAKE. The first intermediate pool held about 5.80M USDT and 13,401 WBNB. The second held about 15,529 WBNB and 4.84M CAKE. These snapshots expire. The app checks each pool again, limits each input to 1% of its reserve, rejects impact above 150 bps including fees, and limits order slippage to 500 bps. No transfer-tax, arbitrary token, Smart Router or arbitrary calldata support.

### Comparison

[Benchmark](evidence/benchmark.txt) at finalized block 140014119, 06:05:18 UTC. These are router estimates only, truncated to nine decimals, before any additional deterioration. All amounts start on BSC. No addresses are needed to run this benchmark.

| Budget | Direct V2 CAKE | Via WBNB | Impact in bps |
|---|---:|---:|---|
| 50 USDT | 35.813773369 | 35.800577493 | 27 / 51 |
| 67 USDT | 47.988223813 | 47.972512886 | 27 / 51 |
| 100 USDT | 71.617747353 | 71.600009458 | 28 / 51 |

The direct pool gave more CAKE for all three at this block. Each pool charges 25 bps in the reserve calculation. At 50 million wei/gas a 350k gas allowance for a swap plus 80k per approval and 25% margin budgets 0.000021875–0.000031875 BNB. This is a conservative provision, not actual gas. A live quote is valid for at most 20 seconds with 3 seconds of future drift. The purchase deadline is capped by the original expiry and 90 seconds from the quote block. An approval reset can require a second wallet action and a requote.

No end-to-end funding comparison was possible at any size. No invented live addresses, provider quotes or costs. Direct ZEC → CAKE would need a documented route and target-denominated floor. ZEC → USDT → CAKE incurs a wallet fee, provider spread and fees, BSC approval where needed and swap gas. It allows a fresh separate purchase decision. Check both quotes within one window using the same approved origin and net budgets, include gas in the comparison and disclose any better alternative. Never call deposit creation to benchmark. Current limits list no general Zcash minimum, with provider and liquidity checks still required.

### Sources and version decisions

Reviewed the [Noir adapter](https://github.com/NoirWallet/zcash-wallet-adapter), [provider API](https://docs.zknoir.com/developers/provider-api/) and [SDK](https://docs.zknoir.com/noir-sdk-integration/). Subpath imports avoid initializing other wallets. pnpm omits unrelated lending and perps trees under the pinned RHEA umbrella package. Its aggregation export points to the separate aggregation DEX package. Recheck exclusions before adding new SDK features.

[1Click terms](https://docs.near-intents.org/security-compliance/terms-of-service), [quickstart](https://docs.near-intents.org/integration/distribution-channels/1click-api/quickstart/introduction), [chains](https://docs.near-intents.org/resources/chain-support), [assets](https://docs.near-intents.org/resources/asset-support), [quotes](https://docs.near-intents.org/api-reference/oneclick/request-a-swap-quote), [swap types](https://docs.near-intents.org/integration/distribution-channels/1click-api/swap-types), [signatures](https://docs.near-intents.org/integration/distribution-channels/1click-api/verify-quote-signature), [status](https://docs.near-intents.org/api-reference/oneclick/check-swap-execution-status), [fees](https://docs.near-intents.org/resources/fees) and [limits](https://docs.near-intents.org/resources/swap-limits). Section 4.1(h) leaves shielded origin unresolved even with a transparent deposit. This applies through aggregators. 4.1(e) limits caching to 24 hours with a narrow static-history exception. There is no persistent quote cache here. Signature verification covers selected fields and timestamp, not status, correlation IDs or all request options. The app also checks request equality and disallows additional options. Test production defaults before enabling any dry previews.

[BSC finality](https://docs.bnbchain.org/bnb-smart-chain/developers/json_rpc/bsc-api-list/), [V2 source](https://github.com/pancakeswap/pancake-swap-periphery/blob/master/contracts/PancakeRouter.sol), [router explorer](https://bscscan.com/address/0x10ED43C718714eb63d5aA57B78B54704E256024E#code), [Pancake token list](https://github.com/pancakeswap/token-list/blob/main/src/tokens/pancakeswap-extended.json), [top pools](https://docs.coingecko.com/reference/top-pools-contract-address), [OHLCV](https://docs.coingecko.com/reference/pool-ohlcv-contract-address). Chart attribution is linked in the terminal. TradingView Lightweight Charts™ is Apache-2.0. Manrope and DM Mono are self-hosted through Fontsource under the SIL Open Font License.
