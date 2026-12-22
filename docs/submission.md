# ZECNB — Bringing ZEC to BNB Chain

**Shielded Labs × NoirWallet** · [Live app](https://zecnb.vercel.app) · [Mainnet proof](https://zecnb.vercel.app/proof) · [Source and setup](https://github.com/laxmifashionmart-bit/zecnb) · [Wallet-free demo](https://zecnb.vercel.app/demo)

## Short description

ZECNB gives Zcash holders two ways to use BNB Chain. They can spend native ZEC on a BEP-20 token with a minimum output, or borrow USDT against native ZEC in a custodial pilot. Our team completed both flows using shielded funds and NoirWallet on Zcash and BNB Chain mainnet.

## Why we built it

A ZEC holder who wants a BNB Chain asset faces a timing problem. The price can move between sending ZEC and receiving the funds for a swap. A holder who only needs temporary spending power faces a different decision. Selling ZEC means giving up exposure to it.

### Spend ZEC with a price limit

[Trade](https://zecnb.vercel.app/trade) lets a user discover or import a BEP-20 contract and choose the minimum number of tokens they will accept. NoirWallet sends native ZEC. 1Click delivers USDT on BNB Smart Chain (BSC). ZECNB checks the delivery, refreshes eligible PancakeSwap routes and enforces the minimum on the swap. If the price falls short, the user keeps the delivered USDT. The original conversion remains settled.

In the shielded run, **0.0015 ZEC delivered 0.92710231431241584 USDT**. We approved exactly 0.91 USDT and received **0.648940777462279624 CAKE**, above the 0.64583916 CAKE minimum shown at execution. The balance above the spending budget stayed in the wallet.

### Borrow without selling ZEC

[Borrow](https://zecnb.vercel.app/custody?privacy=shielded) adds a separate lending flow. Lenders [supply USDT](https://zecnb.vercel.app/custody?privacy=shielded&mode=supply) to a BSC contract. An invited borrower reserves available liquidity and sends native ZEC to the custodian. The custodian checks the deposit and authorizes a contract payout. Repayment credits lenders and the custodian, who then returns the ZEC.

Our team used **NoirWallet alone** for both sides of this pilot, with separate Zcash and BSC permissions. A 2 USDT pool paid **0.25 USDT** against **0.00115101 ZEC**. The borrower repaid 0.250575342465753424 USDT. The custodian returned 0.00111501 ZEC after a 0.000036 ZEC network fee, and the lender withdrew 2.000383561643835616 USDT. The contract recorded the position as closed.

### Privacy controls

[Compare visibility](https://zecnb.vercel.app/privacy) across Zcash, the custodian, 1Click and BNB Chain. The [shielded trade](https://zecnb.vercel.app/trade?source=shielded) can check for zero transparent inputs and the exact deposit. A separate [V2 loan](https://zecnb.vercel.app/custody?privacy=shielded) uses a shielded return address and records commitments on BSC. Borrowers verify receipt in NoirWallet. Users can [export individual references](https://zecnb.vercel.app/proof#disclose) locally without sharing their wallet journal.

The vault, amounts, timing and BSC transactions remain visible. The custodian controls the loan collateral and can link both chains. The [V2 tests](shielded.md) include an isolated Orchard round trip and a separate browser test with wallet fixtures. The mainnet run used a dedicated custodian account. A borrower acknowledgment on BSC records acceptance. The shielded recipient must check the private payment in their own wallet.

### Who benefits

ZEC holders can reach eligible BNB Chain markets or access short-term stablecoin liquidity. BNB Chain gains a funding route into its existing USDT and PancakeSwap markets. Lenders can supply the payout asset directly on BSC. Over time, the same token import, price checks and receipts can support additional markets without manual token listings.

The mainnet acceptance runs used team funds. The lending pilot caps supply at 2 USDT and requires an invitation. The team controlled all accounts. The V2 lender and custodian used separate accounts. The operator holds transparent ZEC and manually confirms releases and returns. A default can lock lender capital, and the contract cannot enforce a native Zcash payout. Wider use would require independent review, stronger custody and a tested default process.

The first trade and loan used transparent transfers. The later tests started with shielded funds and the loan ended with a shielded return. Addresses and transaction IDs can link the two chains. The results establish native ZEC utility and BNB Chain settlement. They do not establish end-to-end privacy.

### First use

[Get BNB for gas](https://zecnb.vercel.app/trade?gas=1) offers a separate 1Click conversion for users without BNB. It requires a new ZEC payment and charges its own network fee. The historical tests above used pre-funded BNB. [Portfolio](https://zecnb.vercel.app/portfolio) brings balances, selected BEP-20 holdings, lending, borrowing and encrypted order history together. Neither flow requires public disclosure of a receipt.

## Evidence checklist

The [shielded results](https://zecnb.vercel.app/proof#shielded-trade) summarize the two later runs. For review, share only selected transaction references through the local disclosure tool. A shielded-input check can establish that a deposit had zero transparent inputs. The V2 loan contract shows the draw, repayment, acknowledgment and closure. Its commitments keep raw Zcash IDs and the shielded destination off BSC. Matching the public contract alone cannot establish the private receiver.

The registry and detailed accounting below cover the two earlier transparent tests.

1. In [Proof](https://zecnb.vercel.app/proof), enter an approved transaction ID or open a JSON file containing IDs. Your browser compares the IDs to the [recorded digests](../src/app/proof/records.ts). A match identifies the step. It cannot establish chain finality or the validity of the rest of a file. The registry covers four trade transactions and fifteen loan transactions. Four preparatory funding transactions are outside the loan registry.
2. Follow the explorer link to [BscScan](https://bscscan.com) or [Blockchair Zcash](https://blockchair.com/zcash). Compare the transaction with the table below. The transaction IDs and account journals are excluded from this public document.
3. For a separate BSC trade check, open [Verify](https://zecnb.vercel.app/verify), load the supported BSC purchase receipt and request chain verification. Historical RPC access is required.

| Check | What the reviewer can establish |
| --- | --- |
| ZEC conversion | Compare the 0.01 ZEC deposit output, signed 1Click order and success status with the BSC USDT delivery. The provider links the legs. A BSC transfer by itself cannot prove the ZEC source. |
| BSC purchase | Inspect the exact 6.70 USDT allowance, USDT debit, V3 route through WBNB, 4.60 CAKE minimum and actual CAKE credit. The approval and swap together used 0.00001484375 BNB. |
| Pool and reservation | Match the deployed runtime to the custody contract artifact. Inspect the exact 2 USDT approval and supply, membership event and 0.25 USDT reservation. |
| Native collateral | Match the deposit ID, 0.00109101 ZEC output and recipient to the reported loan. Confirm a 0.25 USDT transfer from the pool to the borrower. |
| Repayment | Check the exact approval and debit of 0.250575342465753424 USDT. The contract charged seven days of simple interest even though the borrower repaid early. |
| ZEC return | Verify that the return transaction spent the original collateral output. The recorded return address received 0.00107101 ZEC. The return fee was 0.00002 ZEC. The original deposit had its own 0.00002 ZEC fee. |
| Closure | Match the return ID to the closed position. The lender withdrew 2.000383561643835616 USDT and the custodian collected 0.000191780821917808 USDT. Pool cash, outstanding loans, reserves, unclaimed fees and both USDT allowances were zero at settlement. |

The loan paid 0.000383561643835616 USDT in gross lender interest. The lender and custodian received a combined 2.000575342465753424 USDT, including principal. Deployment through withdrawal used 0.0001308461 BNB, excluding preparatory funding. These are small-scale accounting results before network costs.

## Reproduce without funds

1. Select **Market drops** in the [simulation](https://zecnb.vercel.app/demo). Check that 46.99 CAKE falls below the 47 CAKE minimum and all 67 simulated USDT remain. Export the receipt and check it in [Verify](https://zecnb.vercel.app/verify).
2. Follow the [repository quick start](../README.md#run-locally). Run `pnpm test:any-fork` for token import and price protection, then `pnpm test:custody` for two borrowers sharing a limited pool. These tests use temporary local balances.
3. The [custody test guide](custody.md#reproduce-isolated-checks) includes a browser test with a local Zcash regtest node. The browser uses a wallet fixture. On-chain evidence above concerns the separate team mainnet runs.

[Integration guide](../README.md#integration-guide) · [Funding flow](mainnet.md) · [Protected purchases](zec-buys.md) · [Custody contract](../contracts/CustodyPool.sol)
