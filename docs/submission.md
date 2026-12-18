# Bringing ZEC to BNB Chain

ZECNB lets Zcash holders fund their own BNB Smart Chain wallet with native ZEC from Noir. The new [mainnet funding page](https://zecnb.vercel.app/fund) uses 1Click to deliver USDT on chain 56, checks a user-defined minimum and verifies finalized token transfers. This brings ZEC holders into BSC payments and markets while keeping the spending decision in their hands.

Run `pnpm exec tsx scripts/zec-quote.ts` for a live signed quote without a wallet. Follow the [reproduction and verification guide](mainnet.md). A funded test and consented transaction hashes are still pending. The [protected buy flow](zec-buys.md) extends verified funding to eligible PancakeSwap markets.

# Phase 2 judge walkthrough

Open /trade with no wallet. Paste the DOGE contract from the [probe table](phase-2.md). Read the full checksum and eight-decimal precision. Import, enter 25 USDT and compare the available paths. Market results change. Raise the floor above the estimate to see the refusal before funding. Choose USDT to show the no-swap branch.

For the decisive test, run `pnpm build` then `pnpm test:browser-fork`. The harness uses a loopback fork and disposable accounts. Follow the two IRIS deployments, empty indexers, production import, exact approvals and router calls, saved evidence, reload and sales. All local balances are synthetic. No native ZEC moved. The last price move demonstrates on-chain protection after a quote.

For an offline demo, open /demo#markets, try Unlisted token, Funding only, Price drop, Unavailable market and Sell holding. Export a simulated receipt and load it on /verify. The classic scenarios and the original walkthrough remain available below.

# Draft submission · ZECNB

**Fund with ZEC. Trade on BNB Chain.**

Zcash holders face a timing problem. A BNB Chain purchase can become unacceptable while ZEC funding settles. ZECNB records the minimum token output the user wants and checks again after USDT arrives. If the market falls short, the wallet keeps the delivered USDT. The terminal shows a public BSC route, an isolated replay of both outcomes, and a locally tested router minimum. Eligible users can fund their own wallets on /fund. A funded run is still needed for settlement evidence.

## X draft

We’re building ZECNB for Zcash holders trading on BNB Chain. Set a minimum before funding. If the fresh quote falls short, skip the purchase and keep the USDT. Try both outcomes in a wallet-free simulation. [link]

## 90-second walkthrough

| Time | Shot and caption |
|---|---|
| 0–10 | Show the interactive landing page and simulation. What happens when the market moves while ZEC is on the way? Set 67 USDT for at least 47 CAKE. |
| 10–27 | Review the separate network fee, deposit and funding decision. Show the simulation banner and clock. No wallet is sending ZEC. |
| 27–43 | Show the matching USDT credit check and fresh 47.113 estimate. Explain why the exact allowance requires another quote. |
| 43–56 | Review the 47 CAKE minimum, simulated purchase and receipt. |
| 56–72 | Select Market drops. Show 46.99 CAKE against 47.00 and 67 USDT remaining, with zero purchase requests. |
| 72–90 | Export the simulation, recheck its arithmetic and invite viewers to /demo. Distinguish replay from live proof. |

The local captioned cut uses browser captures with waits condensed. Before a contest submission, replace the appropriate shots with consented evidence from a dedicated wallet, explicitly labeling every edit that skips settlement time. Never show private wallet screens.

## Track evidence

[HackQuest](https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon) and [BNB Chain](https://www.bnbchain.org/en/blog/introducing-the-bnb-chain-privacy-hackathon-with-65-000-in-base-prizes) checked 18 December 2026. Submission closes 15 January 2027 at 23:59 UTC, 16 January at 05:29 IST. Recheck before release. Aim for 12 January RC and 14 January package.

| Criterion | Evidence | Missing |
|---|---|---|
| Functionality | Replay, real pool reads and isolated fork trade | Verifiable ZEC funding through final delivery |
| Practical ZEC adoption | Native asset resolution, Noir connection code and minimum-first workflow | Actual supported wallet transfer |
| BNB Chain value | Exact-input purchase with a strict floor, retained USDT after refusal | Dedicated public evidence |
| UX and adoption potential | Mobile and desktop checks, reproducible instructions, receipt verifier | Consented usability study |

### Study plan

Recruit three ZEC holders with consent, using only simulation. Include a new BSC user, a regular DEX user and someone who normally transacts from a shielded balance. Give each the same budget and floor. Have them identify the minimum, explain what becomes public, run Market drops, state what they own afterward and locate the receipt. Measure correct answers, time, assistance and mistaken refund or privacy expectations. Do not collect addresses. Report anonymized observations only with consent. No participants or results yet.

### Required links

GitHub codebase, public app, X introduction and published video pitch are all pending owner approval. Local evidence is in [evidence](evidence). No submission was made.
