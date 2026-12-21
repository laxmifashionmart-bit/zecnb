# ZECNB · 90-second recording plan

**Opening line** — “What if you could use Zcash on BNB Chain and decide whether to keep your ZEC?”

Use the production interface for navigation and the team’s completed runs for evidence. No additional payment or wallet signature is needed to record the walkthrough.

## Privacy segment

For the existing evidence, keep the transparent labels in the script. You can show the [privacy dashboard](https://zecnb.vercel.app/privacy) alongside the product introduction. After a new shielded mainnet run, use its own verified results, amounts and source labels. Show **Check shielded inputs**, the borrower’s received amount in NoirWallet and the **Closed** V2 position. Keep the return address, wallet history, file, passwords and QR codes off camera. Explain that the vault, amounts, timing and BSC activity are public and linkable. See the [shielded test guide](shielded.md).

## Before recording

- Prepare a clean browser profile at 1920 × 1080. Close unrelated tabs and hide notifications, bookmarks, wallet popups and local file paths. Use a readable zoom level and a steady cursor.
- Open [Trade](https://zecnb.vercel.app/trade), [Demo](https://zecnb.vercel.app/demo), [Borrow](https://zecnb.vercel.app/custody), [Proof](https://zecnb.vercel.app/proof) and [Verify](https://zecnb.vercel.app/verify). Keep a second window with the completed evidence review.
- Check consent for every account and transaction ID to appear in public. Use prepared, redacted copies of the original receipts, screenshots or explorer views. Keep recovery data, signatures, provider references and raw journals out of the video. Share the minimum consented transaction references needed for judges to verify one complete flow.
- Preload the approved transaction lookups. In Proof, **Open JSON** can match all 15 loan steps from a local evidence file. Use the matched links to inspect settlement. Confirm that each explorer, amount and status matches the [evidence checklist](submission.md#evidence-checklist). Use an actual completed explorer view or verified receipt if a provider is unavailable. Avoid displaying a current empty pool as a funded vault.
- Keep a small, readable label visible on each scene. Use **Product walkthrough**, **Mainnet test · recorded**, or **Simulation**. If you cut out wait time, label the cut **Settlement time condensed**.

## Shot list and narration

Read the narration at a conversational pace. Use the remaining time in each shot to let the viewer read the result.

| Time | Capture | Voice-over |
| --- | --- | --- |
| 00–08 | Home. Frame the trade and borrow choices. | What if you could use Zcash on BNB Chain and decide whether to keep your ZEC? |
| 08–19 | Trade. Show CAKE, minimum received and the two transaction stages. | ZECNB lets you buy a token or borrow USDT. For a purchase, choose a BNB Chain token and set your minimum before sending ZEC. |
| 19–33 | Recorded mainnet trade. Show the linked funding delivery, exact spend and verified CAKE receipt in sequence. | We sent one hundredth of a ZEC from NoirWallet. After 1Click delivered USDT, our PancakeSwap trade cleared the minimum of 4.6 CAKE. |
| 33–42 | Simulation. Show **Market drops**, 46.99 against 47 and the retained USDT. | What if the price moves? Here the new quote misses the minimum, so the wallet keeps its USDT. |
| 42–55 | Recorded mainnet loan. Show the 2 USDT supply, reservation and native ZEC output. | For the loan, we used only NoirWallet. Our lender supplied two USDT on BNB Chain. The borrower deposited native ZEC with the custodian. |
| 55–68 | Show the 0.25 USDT transfer and repayment. Keep the label **Transparent ZEC · manual custody** visible. | The custodian confirmed the deposit and released 0.25 USDT. The ZEC stayed on Zcash. Repayment split interest between lender and custodian. |
| 68–82 | Show the Zcash return input matching the deposit output, closed loan and lender withdrawal. | The custodian returned the collateral, less the network fee. Trace the original deposit on Zcash and verify the closed loan on BNB Chain. |
| 82–90 | Proof page. Hold the live URL and GitHub link for at least three seconds. | That’s ZECNB. Try the simulation or inspect the evidence at zecnb dot vercel dot app. |

### On-screen amounts

Keep full precision in evidence views. The large captions can use these values.

- **Trade** — 0.01 ZEC funded the purchase. 6.70 USDT spent. 4.60 CAKE minimum. 4.60937356 CAKE received.
- **Loan** — 0.00109101 ZEC deposited. 0.25 USDT borrowed. 0.25057534 USDT repaid. 0.00107101 ZEC returned.
- **Settlement** — 0.00002 ZEC return fee. Zero debt. Zero residual USDT allowances.

## Submission handoff

[HackQuest](https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon) requires four links. The general submission deadline listed on December 21, 2026 was January 15, 2027 at 23:59 UTC. Check the track page for any changes.

| Link | Status |
| --- | --- |
| [Project codebase](https://github.com/laxmifashionmart-bit/zecnb) | Public |
| [App website](https://zecnb.vercel.app) | Production |
| X post introducing the product | Publish the draft below and paste its URL |
| Video pitch | Record, upload and paste the public video URL |

The track also asks for verifiable ZEC evidence. Include the [mainnet proof page](https://zecnb.vercel.app/proof) together with the approved transaction references for at least one run.

1. Watch the exported cut once without audio and once on a phone. Check captions, legibility, timing and the distinction between simulation and mainnet evidence.
2. Verify the [app](https://zecnb.vercel.app), [repository](https://github.com/laxmifashionmart-bit/zecnb), [proof page](https://zecnb.vercel.app/proof), published video and any required social link in a signed-out browser before submission.
3. Use the [entry copy](submission.md). Supply only approved evidence links. Recheck the current [event instructions](https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon) for deadlines, eligibility and required fields.
4. Keep the mainnet scope explicit. The loan used an operator-controlled transparent vault and team funds. A second EVM wallet participated in the earlier trade. A new recording needs its own published URL. The older simulation clip in this repository covers a different walkthrough.

## X post draft

[Download the 1200 × 630 share image](https://zecnb.vercel.app/share.jpg)

Use native ZEC on BNB Chain with ZECNB. Buy BEP-20 tokens with a minimum output or borrow USDT against ZEC in our custodial pilot. We tested both on mainnet and completed the loan using only NoirWallet. #BNBChain #Zcash https://zecnb.vercel.app
