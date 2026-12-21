# ZECNB · build status

[Live app](https://zecnb.vercel.app) · [Reproduction guide](README.md#reproduce-the-checks) · [Submission](docs/submission.md) · [Recording plan](docs/recording.md)

## Mainnet acceptance

Two separate team-funded mainnet tests completed. The [evidence checklist](docs/submission.md#evidence-checklist) covers the exact transfers, fees and settlement amounts. Private wallet journals and identifying transaction records are excluded from this summary.

| Product | Mainnet result | Verification boundary |
| --- | --- | --- |
| Native ZEC funding and protected CAKE purchase | 1Click delivered 6.764646221631943246 USDT from 0.01 ZEC. PancakeSwap V3 returned 4.609373555159131046 CAKE for 6.70 USDT with a 4.60 CAKE minimum. | The team checked the BSC receipt, balances and zero residual router allowance. Matching the ZEC transfer to the delivery also depends on 1Click records. |
| Native ZEC custody pilot | A 2 USDT supply supported a 0.25 USDT draw against 0.00109101 ZEC. The borrower repaid and received 0.00107101 ZEC after the return fee. The custodian collected the spread and the lender withdrew. | Review covered 17 BSC transactions including setup and two Zcash transactions. The return spent the deposited output. A second BSC RPC confirmed the lender balance. The closed pool held no cash, active debt, reserves, shares or fees. |
| Multiuser contract tests | Two borrowers and two lenders exercised reservations and repayment on a disposable local BSC fork. | The mainnet loan had one borrower and one lender who also served as custodian. No third-party funds or public scale tests were involved. |

The contract used in the mainnet custody test matched the runtime artifact from revision `f18a2bb`. Its BSC accounting is separate from the operator's manual custody on Zcash. The pilot remains unaudited. The pilot used only team funds.

## Phase 12 · Shielded inputs and returns

- 260 unit tests and 99 Playwright cases passed, together with lint, TypeScript, production build, client secret scan, contract tests, receipt checks and both V1 and V2 custody browser exercises.

- The [V2 guide](docs/shielded.md) covers the new deployment, account roles, selective disclosure and recovery. A web deployment alone creates no lending instance. Both previous mainnet examples remain V1 or transparent.
- An isolated BSC test used pinned token and factory bytecode with disposable balances. Separate browser sessions with simulated wallet providers exercised the V2 deposit through borrower acknowledgment, including rejected mismatched IDs and redaction checks.
- A separate Zcash consensus test used a fresh zcashd 6.20.0 regtest node. An Orchard sender paid 109,101 zatoshis to one public vault with zero transparent inputs. The return spent that output and the recipient wallet read 94,101 zatoshis and the memo. Each transaction had 24 confirmations and a 15,000-zatoshi fee. These are local test amounts.
- No mainnet shielded transfer, live V2 pool address or new wallet authorization is asserted.

## Part 11 submission build · December 21, 2026

- 227 unit tests and 90 Playwright cases passed on the production build across desktop and mobile Chromium and WebKit. An additional layout sweep checked 18 views at widths of 360, 390, 768, 1040 and 1280 pixels.
- The protected swap and lending EVM tests, two-lender and two-borrower BSC fork, sample receipt replay, lint, type check, build and client secret scan passed.
- The updated custody interface completed a separate 2 USDT lifecycle with a NoirWallet-compatible browser fixture, a local copy of BSC bytecode and a Zcash regtest node. This differs from the earlier 0.25 USDT mainnet draw.
- Local proof matching found all four trade and fifteen custody transaction IDs in the team evidence file with no API calls. The IDs remain separate from the public app. Matching is an index into previously recorded results. Use explorer receipts for independent confirmation.

## Route status

- [Trade](https://zecnb.vercel.app/trade) and [Fund](https://zecnb.vercel.app/fund) support eligible wallet-confirmed funding. Protected buys require verified funding and a qualifying route.
- [Custody](https://zecnb.vercel.app/custody) is the invitation-only lending pilot with NoirWallet for Zcash and BSC. The completed test pool has no outstanding loan or available supply at the recorded snapshot.
- [Proof](https://zecnb.vercel.app/proof) matches transaction IDs locally and links to chain explorers. [Verify](https://zecnb.vercel.app/verify) handles supported receipt files. Wallet use and user intent cannot be inferred solely from transaction records.
- [Demo](https://zecnb.vercel.app/demo) and [Pool demo](https://zecnb.vercel.app/pool-demo) use simulations. The multisignature pool, independent bridge and wrapped-collateral trial are separate implementations. Their artifacts cannot establish a native custody loan.
- The [recording plan](docs/recording.md) covers the live interface and prior evidence. Final video publication and contest submission are separate owner actions.

## Earlier engineering logs

The dated notes and Phase 1–2 logs below preserve the status at each checkpoint. Claims about pending funding, execution locks, evidence, local-only history and earlier test counts describe those snapshots. See the current mainnet results above and rerun the [test commands](README.md#reproduce-the-checks) for the current checkout.

### Protected ZEC buys · 2026-12-18

[Wallet-confirmed purchasing](docs/zec-buys.md) binds the target and user limits to the funding request, gates spending on verified delivery and adds a persistent BSC receipt sequence. The isolated wallet fork at block 140033425 verified V2 and V3 purchases of newly deployed six- and nine-decimal assets with synthetic funds. No live mainnet payment or purchase is claimed.

### Public wallet funding · 2026-12-18

[Mainnet funding](docs/mainnet.md) is now open to eligible users with their own wallets. A new deployment setting explicitly enables the public route. Removed the invitation and receiver allowlist. The BSC signature is bound to the funding terms and recipient. Previous authorizations can only recover status. The 0.05 ZEC request ceiling, public-origin requirement, USDT minimum, explicit Noir confirmation and trading locks remain in effect. Live settlement evidence is still outstanding.

### Original funding pilot · 2026-12-18

Added the [owner-only mainnet test](docs/mainnet.md) with a receiving-wallet challenge, signed 1Click review, explicit Noir payment, encrypted recovery and finalized BSC USDT verification. Wallet and provider fixtures exercise the safety gates. A live dry quote passed with disposable addresses and a finalized USDT contract check. The partner credential, executable order, owner payment and linked settlement evidence remain unverified. The trading and payout locks remain in force.

### Phase 2 migration checklist · baseline 48e5fe5

- [x] Separate legacy CAKE bind, fixed paths, evidence and draft reader from new address-bound orders.
- [x] Replace fixed quote, display decimals, API checks, chart keys, logos and holdings.
- [x] Verify V2/V3 infrastructure, both directions, behavior simulation, exact approvals, signed floors and settlement.
- [x] Connect discovery, funding previews, persistent history, portfolio and verifier. Preserve Noir, encrypted drafts, replay and all write locks.
- [x] Run arithmetic, after-build import, fork, desktop, mobile, integration and regression checks.

Baseline clean. The production build, 59 unit cases, 27 browser cases and isolated EVM checks passed before edits. No standalone 36-case handoff. Previous wallet reads are real. 1Click is a credentialed dry adapter. Purchases execute on Anvil only. History and order progression are synthetic.

#### Phase 2 engineering record

- Retained the existing app, lockfile, routes, brand assets and wallet adapters. The former fixed quote and encoder are available to historical tools and regression tests.
- Verified router, factory, quoter and intermediate code hashes and pinned selectors on BSC. Compared V2 and V3 spot depth and actual-size outputs with a block hash recheck. Added temporary state simulation and a dedicated existing-balance review.
- Rechecked 1Click, Noir, CoinGecko, DEX Screener and BSC finality references. Public 1Click catalog resolves native ZEC and exact BSC USDT. No registered API key, approved origin or funded wallet was supplied. No authorization to send or deploy.
- Deployed fresh six- and nine-decimal IRIS contracts inside a disposable fork after the production build. Both passed UI import, review, actual local swaps, canonical receipts, reload and sale. A separate eight-decimal V3-only pool passed. The initial V3 test placed liquidity out of range. The engine rejected it until the fixture funded the active range. Fixed hex normalization for decoded V3 calls.
- Fixed an overflow in the mobile transaction summary, a missing accessible replay selector label, a missing-price discovery edge case, a stale allowance race in the test and a chart-library rounding error. Explicitly pass the chart base for small price steps.
- [Full report](docs/phase-2.md) · [Public probes](docs/evidence/phase2-markets.jsonl) · [Isolated fork transcript](docs/evidence/phase2/fork.txt).

#### Phase 2 verification

Final build passed. Frozen install, lint, typecheck, 112 unit and adapter cases, 33 browser cases, receipt verification, isolated EVM, original fork, dynamic engine fork and production browser fork passed. Six public read-only checks, live browser smoke and the repeat provider diagnostics passed. No known production advisories or flagged bundle patterns. [Results and logs](docs/phase-2.md#verification-results) · [Changed files](docs/evidence/phase2/changed-files.txt).

#### Scope at the Phase 2 checkpoint

No live native ZEC transfer, payable quote, physical wallet signature, funded production swap or reverse delivery was tested. Writes remain disabled. Live operation would require a separate release and authorization after provider and wallet validation. No mainnet transaction or production deployment occurred.

### Phase 1 archive

- [x] Feasibility and official SDK review
- [x] Local order engine and replay journeys
- [x] Read-only adapters and settlement checks
- [x] Browser, EVM and security verification
- [x] Release package

Fresh workspace. No acceptance directory provided. Using section 10. Real execution disabled.

### Phase 1 engineering record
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

### Phase 1 release snapshot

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

### Phase 1 readiness at handoff

- Replay, redacted simulation receipt verification and public BSC quotes are ready for review. No external services are needed for a replay after installation. Offline operation covers a loaded page, not a cached PWA.
- Live chart and both V2 read paths were observed. The dedicated BSC evidence verifier needs archival access and authorized real transactions for a positive production test. A firewall challenge prevented independent explorer source inspection.
- Noir and EVM connection code is present. Account invalidation tested with an injected test wallet. Confirm desktop extensions, balances, supported transparent refund, origin network and recipient-specific fee on a dedicated wallet before use. Mobile wallet compatibility unknown.
- Native ZEC previews have no live evidence. 1Click dry previews require approved credentials, registration and wallet-controlled inputs. No keys, quotes or deposits were invented. No firm preparation, signing or live broadcast is enabled. The RHEA quote reader remains isolated until the provider and origin rules are cleared. Return to ZEC and shielding remain unsupported.
- Full transaction lifecycle is not released. The planner, event model, settlement and receipt checks are testable. Outstanding live work includes binding actual provider evidence to a durable encrypted operation journal, production replacement/reorg handling, wallet-controlled submission and per-provider server authorization, separately reviewed refund and return flows, and verified live fills feeding position accounting. The portfolio currently shows actual wallet balances when connected and incomplete basis without verified fills.
- Hackathon evidence is incomplete. A real authorized ZEC flow, dedicated wallet tests, consented usability results and the four public links remain pending. No claims of production safety, live settlement, anonymity or sponsor endorsement.
