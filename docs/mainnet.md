# Native ZEC to a BNB Smart Chain wallet

A Zcash holder who wants to use BNB Chain can start with ZEC in Noir and receive USDT directly in a wallet they control. This gives the user a spendable BEP-20 balance without first depositing at an exchange. Receiving USDT requires no BSC transaction from the recipient. Spending it later generally requires BNB for gas.

[Open the operator pilot](https://zecnb.vercel.app/fund) · [Noir adapter](https://github.com/NoirWallet/zcash-wallet-adapter) · [1Click terms](https://docs.near-intents.org/security-compliance/terms-of-service)

## Live quote without a wallet

After installation, run `pnpm exec tsx scripts/zec-quote.ts` using Node 24. This sends two disposable public addresses to 1Click for a dry quote and checks the USDT contract on a finalized BSC block. The probe verifies the provider signature, assets, exact 0.01 ZEC input and returned minimum. It requests no deposit and cannot sign a payment. Network access is required. Quotes change. A passing result proves quote compatibility only.

## First mainnet test

The registered operator must be eligible under the provider terms and control both accounts. This is a public, linkable transfer. Use dedicated accounts and only a small amount you can afford to lose. The provider sees both addresses. No shielded source, token approval, subsequent trade or return is enabled. Provider availability, minimums, screening, fees, delays and refunds can affect the result.

1. Open /fund in an HTTPS desktop browser with Web Locks, NoirWallet and an injected EVM wallet. Use native **transparent** mainnet ZEC and switch the receiving wallet to BNB Smart Chain (56). If requested, select the private ZECNB invitation file. Never select a wallet backup or enter a seed. The browser signs the request locally with the invitation.
2. Enter the exact ZEC amount, a maximum network fee in ZEC and a positive minimum USDT amount. The amount plus fee budget cannot exceed 0.05 ZEC per request. Accept the public transfer terms. **Verify wallet & preview conversion** prompts for a message signature in the receiving wallet. Read the origin, accounts and amounts. Reject an approval or transaction prompt at this stage.
3. Inspect the signed 1Click estimate and minimum. The route requests 0.5% slippage and refuses a minimum below your floor. Prepare a single-use deposit only if the estimate is acceptable. A fresh signed quote and recipient-specific Noir fee estimate are checked again. Reviews expire after 30 seconds. Restart an expired review before any send.
4. Use a new local recovery password of at least 12 characters. Keep it private. Compare the deposit, refund address, BSC recipient, minimum, fee and deadline. Only the final Noir confirmation can spend ZEC. Reject changes or an expired request. Noir controls the actual fee. Reject a final cost above your budget. Never pay the deposit manually.
5. Keep the same browser profile and password. The app stores an encrypted record before opening Noir and prevents a repeat prompt. If the outcome is uncertain, **do not send again**. Inspect Noir history and use its txid to recover if needed. Use **Check provider and BSC** to refresh. Wait for finality. Preserve the private reference for provider support if pending, incomplete, failed or refunded. Independent devices and cleared storage do not share this lock.

## Verifiable evidence

After successful verification select **Export linked transaction evidence**. The export links public accounts and transfers. Review it before sharing. Keep the invitation, recovery data, provider responses and wallet signatures private.

- Check the source txid, amount in zatoshis (8 decimals), deposit output and confirmations against Noir and an independent Zcash explorer or node.
- The provider links the source hash to the signed order and destination hashes. This link relies on 1Click. The app separately checks finalized BSC receipts, token identity and balance changes. A provider success report alone is insufficient.
- Inspect each transaction on [BscScan](https://bscscan.com). Check chain 56, successful execution, block, recipient and Transfer events for [USDT](https://bscscan.com/token/0x55d398326f99059ff775485246999027b3197955). Sum the verified delivery in base units (18 decimals) and compare with the exported minimum. Document the actual costs and time to settlement. This evidence is separate from the trading receipt verifier.

No live transaction hashes are bundled here. A real completed wallet run is required before claiming hackathon settlement.

## Reproduce on your own host

Follow the [installation and hosting instructions](../README.md). Use a dedicated HTTPS deployment, exact APP_ORIGIN, a shared limiter and a chain 56 RPC with finalized and historical reads. Disable request body logging. Use a registered partner's server-only ONECLICK_API_KEY and set ZECNB_ENABLE_ZEC_PILOT=true. Leave the general execution flags off.

Either pin ZECNB_PILOT_RECIPIENT to your own externally owned BSC account or run `node scripts/invite.mjs` locally from the repository root. The latter creates ../ZECNB-pilot.txt outside the project and prints only a public key for ZECNB_PILOT_PUBLIC_KEY. Keep the invitation private. A pinned recipient takes precedence. Both modes require the receiving wallet to sign the specific terms. The server checks origin, nonce-bound terms, signature and a ten-minute quote window. Tracking can continue with the original authorization.

Redeploy and check /api/health for zecPilot and inviteRequired. The trading mode remains read-only. Run `pnpm test` and, after building, `pnpm exec playwright test tests/e2e/pilot.spec.ts` for synthetic safety and recovery checks. These tests do not transfer assets. To stop access, disable the pilot flag and redeploy. Preserve local history, provider references and wallet records for any in-flight payments. Disabling the flag also stops in-app tracking and cannot cancel a broadcast.
