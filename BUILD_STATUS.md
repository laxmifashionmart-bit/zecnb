# ZECNB · build log
- [x] Feasibility and official SDK review
- [x] Local order engine and replay journeys
- [x] Read-only adapters and settlement checks
- [x] Browser, EVM and security verification
- [x] Release package

Fresh workspace. No acceptance directory provided. Using section 10. Real execution disabled.

## Engineering record
- 05:37 UTC · Reviewed adapter types, provider terms, chain metadata and deadlines. BscScan challenge noted.
- 05:41 · Both V2 paths passed same-block identity and reserve checks at 140010936.
- 05:44 · Initial 47 unit cases passed after correcting the Fast Check module import.
- 05:50 · Desktop replay checks passed with both outcomes, allowance skip and offline tracking.
- 05:52 · Explicit local mining resolved premature receipt lookup on fork 140012351. No live send.
- 05:54 · Public GeckoTerminal returned all curated price rows and 100 hourly CAKE candles.
- 06:00 · 59 deterministic unit and adapter cases passed. First dependency scan led to narrowing the RHEA installation.
- 06:02 · Clean frozen install in a separate folder. Production dependency audit reported no known vulnerabilities.
- 06:03 · First full production build succeeded. Rechecking HTTP origins and browser assertions.
- 06:05 · Live benchmark at finalized block 140014119, direct and WBNB paths for three BSC budgets.
- 06:07 · Fixed same-origin checks and reload pause following the first browser suite. Adjusted ambiguous wallet button locators.
- 06:09 · Clean-dependency production build completed. No TypeScript errors. Build ID tYjprBVeCgEDMiMOAexXr.
- 06:12 · All 27 production browser cases passed. The auto-wake sandbox could not reach upstream market APIs. Switched to ordinary Node startup with proxy inheritance. Non-loopback /demo and preview-origin quote both returned HTTP 200.
- 06:13 · Observed both live paths and chart on the final server, no browser errors. Market favorites and invalid contract filtering passed. Verified the redacted file through the CLI and inspected frames from the 90-second MP4.
- 06:15 · Repeated isolated fork at block 140015340. Confirmed failed approval, exact approval, intermediate-route simulation, successful direct purchase, stale minimum revert and deadline revert.

## Checked release

Linux x86-64, Node 24.22.3, pnpm 11.25.0, Next 16.5.3, React 19.3.1, TypeScript 5.9.3, viem 2.58.14, Zod 4.6.7, TanStack Query 5.108.7, Vitest 5.1.2, Playwright 1.66.0, Anvil 1.7.1. Git history is local only. Use git rev-parse HEAD for the packaged revision. No push or public deployment.

The handoff contained the brand ZIP and master specification, with no separate acceptance directory. The reference runner and JSON were unavailable. The section 10 examples are tested independently with additional property and adapter checks. Browser tests used installed Chromium, a 390×844 mobile Chromium viewport and Playwright WebKit with locally supplied user-space shared libraries. No physical phone or real extension was used.

| Reproduction command | Result |
|---|---|
| pnpm install --frozen-lockfile | Clean install passed. Native test toolchain targets Linux x64. |
| NODE_USE_ENV_PROXY=1 pnpm run doctor | Public registry, native metadata, gas, finality, markets and candles available. No project secrets configured. |
| pnpm lint, pnpm typecheck | Passed. |
| pnpm test | [59 passed](docs/evidence/unit.txt) |
| pnpm test:evm | [Passed on local doubles](docs/evidence/local-evm.txt) |
| BSC_FORK_RPC_URL=https://bsc-rpc.publicnode.com BSC_FORK_BLOCK=140015340 pnpm test:fork | [Passed on isolated BSC state](docs/evidence/fork-latest.txt) |
| pnpm build | [Production build passed](docs/evidence/build.txt) |
| pnpm test:e2e | [27 passed](docs/evidence/browser.txt) |
| pnpm audit --prod, pnpm run scan | No known production advisories on the pruned lockfile. Basic credential patterns and provider configuration checks passed across 82 files. This is not an independent security audit. |
| pnpm verify:receipt docs/evidence/refusal.json | Arithmetic and transitions match. No live transfer proof. |
| node scripts/smoke.mjs | [Public reads and rendering passed](docs/evidence/live-reads.txt). A later quote favored WBNB, illustrating why the app requotes. |
| node scripts/walkthrough.mjs | [Captioned replay walkthrough](docs/evidence/walkthrough.mp4), no real money. |

On this host the project scripts were also invoked using their local node_modules/.bin equivalents. The browser suite used TEST_URL=http://localhost:3000. For a proxied cloud shell, use NODE_USE_ENV_PROXY=1. The private server must be restarted after sleep. CI is configured, not remotely executed.

## Readiness and remaining work

- Replay, redacted simulation receipt verification and public BSC quotes are ready for review. No external services are needed for a replay after installation. Offline operation covers a loaded page, not a cached PWA.
- Live chart and both V2 read paths were observed. The dedicated BSC evidence verifier needs archival access and authorized real transactions for a positive production test. A firewall challenge prevented independent explorer source inspection.
- Noir and EVM connection code is present. Account invalidation tested with an injected test wallet. Confirm desktop extensions, balances, supported transparent refund, origin network and recipient-specific fee on a dedicated wallet before use. Mobile wallet compatibility unknown.
- Native ZEC previews have no live evidence. 1Click dry previews require approved credentials, registration and wallet-controlled inputs. No keys, quotes or deposits were invented. No firm preparation, signing or live broadcast is enabled. The RHEA quote reader remains isolated until the provider and origin rules are cleared. Return to ZEC and shielding remain unsupported.
- Full transaction lifecycle is not released. The planner, event model, settlement and receipt checks are testable. Outstanding live work includes binding actual provider evidence to a durable encrypted operation journal, production replacement/reorg handling, wallet-controlled submission and per-provider server authorization, separately reviewed refund and return flows, and verified live fills feeding position accounting. The portfolio currently shows actual wallet balances when connected and incomplete basis without verified fills.
- Hackathon evidence is incomplete. A real authorized ZEC flow, dedicated wallet tests, consented usability results and the four public links remain pending. No claims of production safety, live settlement, anonymity or sponsor endorsement.
