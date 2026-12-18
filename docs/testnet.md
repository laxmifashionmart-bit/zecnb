# BSC testnet wallet testing

Use [the testnet page](https://zecnb.vercel.app/testnet) with a dedicated test wallet. It uses chain 97 and test tokens with no monetary value. You do not need Noir or ZEC. Testnet activity is public.

1. Select BNB Smart Chain Testnet (chain ID 97, tBNB) in a compatible browser wallet. If needed, use the network settings on the page. [BNB Chain's faucet](https://www.bnbchain.org/en/testnet-faucet) has its own eligibility rules and quotas. Obtain tBNB there. Never send mainnet funds to obtain test tokens.
2. Connect the test wallet and use **Refresh balances**. For the default 0.001 tBNB test, leave additional tBNB in the account to pay for all five transactions. The gas budget for each transaction appears at review.
3. Select **Fund** to swap tBNB into test USDC through PancakeSwap V2. This is a testnet swap, not a native ZEC transfer. Set a minimum or let the app apply the 0.5% rounded-up floor. Review the exact call, then confirm in your wallet. Wait for four confirmations and choose **Check receipt**.
4. **Buy** uses the received test USDC to buy test CAKE through wrapped tBNB. Review the exact token approval, confirm in the wallet and check its receipt. Review again for the swap. If an unrelated allowance already exists, a separate zero reset comes first.
5. **Sell** uses the reverse path to return to test USDC. Each sale has an independent floor, approval and wallet confirmation. The remaining tokens stay on testnet. No ZEC is paid out.
6. For an early refusal test, set a minimum above the output. No approval or swap should be requested. If the quote or gas changes while confirming, review fresh terms.

Wallet and chain changes clear the current review. This browser remembers pending public test details. After reloading, reconnect the same account and check the receipt. A missing receipt may indicate a pending transaction, a replaced transaction or incomplete RPC history. Check wallet activity and [testnet BscScan](https://testnet.bscscan.com/) before clearing any unresolved record. Clearing does not revoke an allowance or cancel a transaction. Use the wallet to revoke unused allowances. Never retry an ambiguous request automatically.

## Limits and checks

The main terminal on BSC chain 56 remains read-only. The test page has separate code, contracts, account checks and local records. It accepts no route, recipient, spender or RPC from the URL or a server quote. No wallet is connected automatically. Only the three test paths are supported here. The RPC configured in the connected wallet must support historical state and transaction simulation. Requests to the wallet and signed transactions are visible to the wallet provider and public chain respectively.

The router comes from @pancakeswap/smart-router 7.8.1, factory from @pancakeswap/v2-sdk 1.2.4, and tokens from @pancakeswap/tokens 0.10.1. Contract fingerprints and testnet addresses are in [the isolated adapter](../src/adapters/testnet.ts). It checks both pools, reserves, metadata, code, gas and account at review and before requesting an explicit transaction. Maximum input is 0.01 tBNB, 0.2 test USDC or 10 test CAKE per request. The UI verifies the mined call, receipt status, gas and balance changes. Other activity in the same block can make verification inconclusive.

[NEAR Intents' FAQ](https://docs.near-intents.org/resources/faqs) states that there is no testnet deployment. Native ZEC to BSC USDT through 1Click requires mainnet. This test cannot validate ZEC funding, provider settlement or refunds. Use [the wallet-free replay](https://zecnb.vercel.app/demo) for a simulation of that journey.

## Reproduce

Run `pnpm test:net97` to fork current BSC testnet state on an isolated Anvil node with synthetic tBNB. This uses the actual deployed contracts without broadcasting to the public network. To exercise the UI after `pnpm build`, start `pnpm start -H 127.0.0.1 -p 3197` and run `BROWSER_97=1 pnpm test:net97` in another shell. Set CHROMIUM_PATH if the system browser is outside /usr/bin/chromium. The harness sends wallet requests only to loopback and checks the selected chain. Never use a real wallet in automated tests.
