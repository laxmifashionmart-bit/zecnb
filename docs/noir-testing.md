# ZECNB • NoirWallet-only test guide

Original production build [19afdc3](https://github.com/laxmifashionmart-bit/zecnb/commit/19afdc3a0a0a222a09371d7e69561773ca568c71) · [Production site](https://zecnb.vercel.app) · [Noir documentation](https://docs.zknoir.com/)

**Stop at any security warning.** The production app carries a warning about a previous MetaMask flag. While that notice or a browser or wallet warning is present, do not connect to the public site, sign, or send funds. Never disable protection. Skip any site your browser blocks. Review the local checkout before testing the extension with a dedicated empty account. No seed phrase, private key, viewing key, wallet password or extension backup belongs in ZECNB.

## 1. Check public data without wallet access

1. Open [Borrow](https://zecnb.vercel.app/borrow). Look for **Rehearsal**, a UTC timestamp, a ZEC price, a variable borrowing APY and USDC liquidity. An unavailable or stale market must pause new plans.
2. Enter **0.10** ZEC, **15** USDC and **30d**. These amounts are hypothetical. If 15 exceeds the displayed cap, choose a smaller amount. Check interest, projected debt, loan to value, health factor and liquidation price. Type a bigger number than the displayed starting limit and confirm deposit rehearsal is blocked. Restore the valid amount.
3. Move **ZEC price drop** toward 95% until liquidation risk appears. Return it to 0%. The stress test changes the chart only.
4. Click **Quote BSC payout** and **Quote USDT repayment**. The payout is Stellar USDC on NEAR Intents to USDT on BNB Chain. Repayment runs the opposite way. Confirm each dry quote expires and contains no deposit address. A provider refusal is a failed quote, never a payment.
5. Optionally save an **Encrypted draft** using a unique local passphrase of at least 12 characters, reload, reopen the section, enter the passphrase and restore. Confirm the input values return. Delete the draft when finished.
6. Choose **Rehearse collateral deposit** → **Rehearse borrowing 15 USDC** (or the chosen amount). Under **BNB Chain delivery**, get a fresh **Quote BSC payout**, then click **Rehearse conversion to BSC USDT** while valid. Confirm the simulated minimum matches that quote.
7. Enter **0.02** in **Adjustment amount** and choose **Add ZEC**. Confirm the locked amount rises to **0.12 ZEC**. Enter **1** and click **Repay USDC**. Outstanding debt should fall by 1 USDC. Withdrawal must remain unavailable while debt is positive.
8. Click **Rehearse full repayment** → **Rehearse ZEC withdrawal**. Check the projected return equals locked ZEC less the displayed bridge fee. Then **Reset rehearsal**. No wallet prompt or transaction hash should appear.
9. If you already have a public Templar NEAR account and consent to sharing it with the server and Templar, use **Check position**, compare debt and collateral, then **Stop monitoring**. Skip otherwise. Never enter a BSC address as a substitute for the NEAR account.
10. Open [Trade](https://zecnb.vercel.app/trade), choose **Buy with ZEC** and CAKE. Verify the CAKE address below. Type **0.01** in **You pay · ZEC** for comparison only. Expand **Compare 1Click routes**. Test **Quote BNB for gas** and **Check direct 1Click route**. These are separate estimates for the entire example amount. Neither buys gas nor reserves funds. Unsupported CAKE should show the USDT route. Discover DOGE and BTCB, switch charts, try importing a verified contract and reject an invalid one.
11. Use [Demo](https://zecnb.vercel.app/demo) to exercise **Limit met**, **Market drops** and **Drops after approval**. Check that a failed minimum leaves USDT and that approval alone never counts as a purchase. Verify the demo receipt on [Verify](https://zecnb.vercel.app/verify). Demo receipts provide no proof of a real trade.

## 2. Check the real Noir extension locally with no funds

Use a separate desktop Chrome profile with only the [official Noir Wallet extension](https://docs.zknoir.com/get-started) installed. Use a dedicated account with no real assets. Prefer the latest version. Explicit ZEC funding source selection requires 1.0.27 or newer and the extension must expose an EVM provider. Let Zcash finish syncing. Record the extension version and account type.

Use Node 24 and pnpm 11.25.0. Review the source before running it. Leave all real-money flags and credentials unset.

```sh
git clone https://github.com/laxmifashionmart-bit/zecnb.git zecnb-noir-check
cd zecnb-noir-check
git switch fix/noir-testnet-balances
pnpm install --frozen-lockfile
pnpm dev
```

1. In Noir choose mainnet mode and BNB Smart Chain, chain **56**. Open [local Fund](http://localhost:3000/fund). A locked mainnet route is expected locally.
2. Click **Connect Noir** → **Check Noir compatibility**. Expect **Zcash detected** and **EVM detected** without an account request. If EVM is missing, update Noir and check network support. Stop the single-extension test if it remains unavailable.
3. Select **Connect Noir mainnet**. Grant Zcash and BSC account access in Noir. The wallet may show separate prompts or reuse existing permissions. No approval, signature or transaction is expected during connection. If asked to switch, verify **56**. If the second request was canceled, use **Connect BSC** and choose the explicitly named **NoirWallet** provider only.
4. Verify the transparent and shielded ZEC balances and the full BSC recipient against Noir. Inspect BNB and USDT balances. With a fresh account, zero balances are expected. Connecting another EVM account does not import balances from a previous wallet.
5. Toggle **Shielded** and **Transparent**. A shielded source must never silently become transparent. With zero balance, type **0.01** ZEC and expect insufficient funds. Do not fund the account for this check.
6. Reject an account request, change accounts and switch networks. Confirm the affected account clears, a reconnect notice appears on account change and stale actions are unavailable. Reconnect explicitly. After a page change you may need to reconnect. Test the eye icon and disconnect. Revoke the local site's permissions in Noir when done.
7. If supported, enable Incognito inside Noir and repeat with no funds. The connection prompt may show the parent account name. Check that the receiving address changes. Incognito cannot be certified by the dApp. BSC calls, approvals, amounts and timing are public. Never transfer gas from a known public address to an account you want to keep separate.

## 3. Optional Noir BSC testnet transaction checks

Use only a test account and valueless test tokens. This checks contract interaction. It does not prove a native ZEC transfer or a loan.

1. In Noir, use a fresh ordinary test account. Enable Testnet Mode, choose BNB Smart Chain Testnet **97**, and open [local Testnet](http://localhost:3000/testnet). Select **Connect NoirWallet · BNB Chain**. Verify the full address and chain in Noir.
2. With an empty account, expect **0 tBNB** and a disabled funding review. **Unavailable** means the RPC could not read that asset. Check the network, click **Refresh balances** and wait for all three balances before proceeding. If this persists, record the asset, wallet version and error without sharing wallet secrets.
3. Request about **0.003 tBNB** from the [BNB Chain faucet](https://www.bnbchain.org/en/testnet-faucet) if eligible or a trusted testnet donor on chain 97. This is a starting estimate for a 0.001 tBNB swap plus variable gas. Avoid funding an Incognito address from a known account. Never send real funds or share keys for test tokens.
4. Refresh balances. Use **Fund** with **0.001 tBNB**. Review the minimum and gas. Reject the first prompt, check that no transaction was submitted, then review again and confirm only on chain 97. After each submission wait for four confirmations and click **Check receipt**. Resolve any pending request before retrying.
5. Use **Buy** with part of the received tUSDC. Try an impossible minimum first. It should block the swap. Restore a valid minimum, verify approval for exactly the input amount, check its receipt, then review the swap separately.
6. Use **Sell** with part of the received tCAKE. Check the exact approval and swap separately. Save the funding, two approval and two swap hashes from [testnet BscScan](https://testnet.bscscan.com). Verify balances and zero remaining allowance after each swap. Disconnect and return Noir to mainnet. Never send native ZEC to this page.

### If the faucet is unavailable

Run `pnpm test:net97` with the project's Linux Anvil dependency installed. For a browser run, start the built app on port 3197 and run `BROWSER_97=1 pnpm test:net97` with Chromium installed. This uses an isolated local fork, a random account and synthetic funds. The browser harness emulates Noir’s injected provider. It cannot confirm actual extension prompts or supply public testnet transaction hashes.

## 4. Deferred mainnet checks

**Only after the security warning is resolved and you decide to risk real funds.** Do not use an alternate domain to get around a warning. Check [health](https://zecnb.vercel.app/api/health) for publicFunding and zecBuys. The local default does not exercise this part. Never repeat a payment to troubleshoot.

1. Use [Trade](https://zecnb.vercel.app/trade). Connect both accounts using Noir as above. Confirm the actual BSC account has native BNB for gas. A gas estimate does not top it up. For a shielded test, the shielded spendable balance must cover the amount plus fees. Do not assume a prior transparent balance is available in the shielded pool.
2. Select CAKE at **0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82** on chain 56. The settlement token is USDT at **0x55d398326f99059fF775485246999027B3197955**. Confirm both independently. Select the desired ZEC source. If using the former 0.01 ZEC example, check that you still have at least 0.0101 spendable ZEC in that source first.
3. For a **review-only example**, enter **0.01 ZEC**, **6.70 USDT** fixed budget, **50 bps**, **0.0001 BNB** gas budget and **Set expiry in 2 hours**. Try **1000 CAKE** as the minimum and expect refusal. For the next review, use a minimum you accept based on the current quote. The historical 4.60 CAKE and 6.70 USDT values can fail today. Never relax a floor just to pass a test.
4. Choose **Review ZEC purchase**. Confirm source, public refund and BSC recipient. Use **0.0001 ZEC** as an example maximum network fee and **6.70 USDT** as the minimum delivery for that fixed budget. Stop if current terms cannot cover those limits.
5. For an optional confidential settlement test, opt in to **Use 1Click confidential settlement · basic**. **Authorize 1Click session** should request an empty intent list with the correct receiving account, intents.near, nonce and short deadline. Decline first and check that no public fallback occurs. Authorize only if you accept the privacy tradeoff. The session token passes through ZECNB and can permit 1Click private history and balance reads. Confidentiality covers the middle swap only.
6. Read the terms. **Verify wallet & preview conversion** requests a separate ownership message. Reject it once. Check for feedback, review again and verify the message. It should never request spending permission. Let a quote expire and check that preparation is disabled. Refresh it and review again.
7. A unique local recovery passphrase of at least 12 characters protects the recovery record. **Prepare single-use deposit** creates a real deposit instruction. Verify the exact amount, source, fee, deadline, address and both floors. **Stop here for a no-payment test.**
8. **Open Noir to send** is the real payment boundary. Confirm once only if proceeding. If interrupted, check Noir Activity and the original record before doing anything else. Reopen [Fund](https://zecnb.vercel.app/fund) in the same browser with the same recovery passphrase and original accounts. Never clear a pending record. Use **Check provider and BSC** until provider success and independent delivery verification.
9. Export the linked evidence privately. **Review next purchase step** → **Approve exact USDT in wallet**. Verify chain 56, the actual reviewed router, exact spend, zero BNB value and gas. Reject unlimited allowance. Check the finalized transaction. If a route changes, inspect the new spender and any existing allowance before proceeding.
10. Review again, then **Buy tokens in wallet** only if the recipient, route, minimum, deadline and remaining gas cap match. Verify finality. If the market fails your minimum, retain the USDT and inspect any remaining allowance. Do not send ZEC again.
11. Export the public purchase receipt. On [Verify](https://zecnb.vercel.app/verify), load zecnb-bsc-buy.json and consent to checking the public transactions only if intended. Keep zecnb-mainnet-evidence.json separately. Verify is for BSC receipt checks and demo files. Public exports can link wallets.

## Report the results

Record PASS, FAIL or BLOCKED per step, the screen, exact error text and Noir version. Never share a passphrase, session token, authorization signature, backup or unredacted wallet screenshot. For a real trade retain the ZEC txid, provider reference and status, BSC delivery hash, approval hash and remaining allowance, purchase hash, before/after balances, and the two receipts plus verification result.

Live borrowing, relay submission, actual collateral return and automatic BNB funding are outside this build. A rehearsal cannot prove those flows.
