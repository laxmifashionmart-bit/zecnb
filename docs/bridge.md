# ZECNB Bridge · test networks only

A single-use Zcash vault backs one fixed loan. The borrower and lender use two **NoirWallet Testnet Mode** accounts. Operators run infrastructure separately. No Omni API, token contract, fee quotation or relay is involved. The original mainnet trial still needs its original provider. This deployment cannot retrieve that deposit.

**No public testnet deployment or real extension run is claimed. Never use mainnet keys or funds.** The public /bridge page shows [a recorded, disposable test](../public/bridge-regtest.json). Its wallet actions are disabled. Do not bypass a browser or wallet warning.

## Reproduce a complete round trip without funds

Use Node 24, pnpm 11.25, Linux x64, Chromium and a trusted local copy of zcashd 6.20.0. The browser test starts a temporary production server on loopback after the build. Each run starts fresh Zcash regtest and Anvil nodes with disposable test accounts, then shuts them down. No faucet, browser extension or public chain is needed for these tests.

```sh
pnpm install --frozen-lockfile
export ZCASHD=/absolute/path/to/zcashd
export CHROMIUM_PATH=/usr/bin/chromium
pnpm bridge:build
pnpm test:bridge
pnpm build
BRIDGE_REPORT=/tmp/zecnb-roundtrip.json pnpm test:bridge-browser
```

The first run uses the contracts directly. The browser run replaces NoirWallet with a provider fixture that forwards the wallet requests to the isolated chains. Both use consensus-checked Zcash transactions, a fresh 2-of-3 multisig output, two relay roles and the loan contracts. The fixture runs the signers in one process. It does not establish independent operator availability, installed extension behavior or public network security. The log contains local transaction IDs. Reproducing the run generates new IDs.

## Acceptance checklist with a real NoirWallet installation

First complete the operator setup below. Use a dedicated test profile with Zcash testnet sync complete and BNB Smart Chain Testnet (97) selected. The operator supplies only the public deployment manifest. Neither operator keys nor Noir secrets belong in the app.

1. In a clean application shell set `ZECNB_TEST_BRIDGE` to the public value from deployment. Run `pnpm build` and `pnpm exec next start -H 127.0.0.1 -p 3359`. Open [the local bridge](http://127.0.0.1:3359/bridge). Signing requires a configured local origin. Testnet RPC reads go to PublicNode and disclose public addresses.
2. Use the same browser profile and origin throughout. Connect **lender** first. Verify the loan and vault details independently against the deployment. The fixture token gives this account 0.50 tUSDT and the borrower 0.00075 tUSDT. Neither balance has monetary value. Both need testnet gas.
3. **Review Supply test USDT** twice. First approve exactly 0.50 tUSDT to the loan. Then fund it. Check settlement after every request. The 24-hour offer becomes active on funding.
4. Switch to the registered **borrower** in NoirWallet and reconnect. Verify Zcash testnet, the displayed t2 vault and the operator-provided multisig address. Use **Review Deposit test ZEC** once with 0.003 test ZEC plus the quoted miner fee from a transparent source. Stop if Noir does not support this address or network. Never pay manually or repeat a deposit.
5. Save the ID and wait for 24 Zcash confirmations and two matching votes. Use **Check settlement**. Verify the mint of 0.003 zZEC and the deposit ID and output number. A Zcash confirmation alone does not prove a mint.
6. **Review Borrow test USDT** twice. Approve exactly 0.003 zZEC and then draw 0.50 tUSDT. Check locked collateral, borrower balance 0.50075 and zero residual zZEC approval. Repay promptly. Seven days after draw plus 48 hours of grace, the lender can claim the collateral if still unpaid.
7. **Review Repay and unlock** twice. Approve exactly 0.50075 tUSDT and repay. Verify the lender received 0.50075, the borrower received the full zZEC collateral, debt is zero and the stable allowance is zero.
8. **Review Return to Zcash** burns the receipt. Confirm the exact transparent return address belongs to the active Noir account. The burn is irreversible. Two operators must sign the payout and two must confirm it on BSC. Refresh finalized state. Verify 0.0028 test ZEC in NoirWallet and the native transaction separately after 24 confirmations. The outgoing miner fee is fixed at 0.0002 test ZEC, in addition to the original deposit fee.
9. Export the private journal. Check all three reserve values return to zero. Retain both chain histories and the journal privately. Transparent transfers, timing and shared addresses can link the accounts.

If a request times out, check Noir history and both chains before any action. Reopen the same profile to recover pending entries. Enter the original ID when prompted. Do not clear storage or initiate a second transfer. Closed offers can be cancelled while undrawn. The borrower can redeem minted zZEC without a loan. A burn with no payout requires operator reconciliation.

## Operator setup for a public testnet exercise

This is an experimental deployment procedure. No testnet infrastructure is bundled. Use isolated hosts, a dedicated empty test wallet per operator and a **fresh vault for each instance**. Keep all operator processes separate from Next.js and Vercel. No secrets are required in Git or client configuration.

1. Generate three independent compressed transparent public keys using three Zcash testnet wallets. Sort the lowercase hex public keys lexicographically. Each operator retains exactly one corresponding private key in its own local wallet. Configure independent, synced zcashd testnet nodes with transaction indexing, wallet RPC over loopback only on port 18232 and the deprecated raw creation and signing RPCs enabled. Test-only builds must support `createrawtransaction` and `signrawtransaction`. Never expose the RPC to the network.
2. Register the same ordered 2-of-3 redeem script in each signing wallet with `addmultisigaddress`. Confirm the t2 address matches `createmultisig` for those keys and that the wallet monitors the script before any deposit. Verify `listunspent` includes confirmed watch-only vault outputs. Automatic detection depends on this. Use the manual verification path below if wallet support differs.
3. Provision three distinct BSC testnet operator addresses, separate from both Noir accounts. Fund the deployer and active operators with tBNB for transactions. In each **operator-only process environment**, configure the values below. Use a secret manager for credentials and dedicated test keys. Never paste a wallet secret into a command line, web form or chat.

| Variable | Value |
| --- | --- |
| BRIDGE_TEST_PUBKEYS | Three fresh compressed Zcash public keys, comma separated |
| BRIDGE_TEST_RPC_AUTH | Local test node RPC user and password separated by a colon |
| BRIDGE_TEST_OPERATOR_KEY | Dedicated disposable chain 97 signing key for this operator only, 0x-prefixed |
| BRIDGE_TEST_OPERATORS | Three checksummed BSC testnet operator addresses, comma separated |
| BRIDGE_TEST_PARTIES | Lender then borrower BSC testnet addresses, comma separated |
| BRIDGE_TEST_EXCHANGE | Private shared directory for the two active roles, with atomic hard links and exclusive file creation |
| ZECNB_TEST_BRIDGE | Public manifest printed by deployment, identical on both hosts and the local application |

4. Run `pnpm bridge:operator deploy` as a registered operator. It creates the receipt, tUSDT and fixed loan on chain 97. Verify the printed bridge address, vault hash and three operator addresses independently. Pin the public manifest. Each operator should run `pnpm bridge:operator status` and independently check participants, token addresses, bytecode, chain and the vault script. Ensure both operator wallets are monitoring the same vault before the deposit.
5. On the first two hosts run `pnpm bridge:operator watch first` and `pnpm bridge:operator watch second`, respectively. These commands **sign testnet transactions**. Both hosts need read/write access to the private exchange under the same restricted filesystem identity. Every 20 seconds each role reads finalized loan state. It discovers one confirmed exact vault output, verifies it is unspent and votes once. After a finalized burn, the first role submits a partial transaction to the exchange. The second verifies the exact input and recipient, signs and broadcasts. Both verify the independently confirmed payout before voting again. The role pair must remain online through settlement.
6. Watchers stop on RPC failures or ambiguous outputs. Preserve the directory across restarts. A guard file records an attempted action before broadcast. An interrupted attempt may require manual review. Never delete a guard or change operators to force a retry. If funds are at risk, a registered operator may run `pnpm bridge:operator halt` to permanently block new draws. Minting an already received output, repayment and exit remain available. This cannot prevent someone sending to an old address.

### Manual intervention for a stopped test

Stop both watchers first. Compare the finalized deployment, Zcash output and public testnet histories. After reconciliation, operators may run `pnpm bridge:operator deposit TXID VOUT` independently. For a finalized burn use `pnpm bridge:operator partial PRIVATE_FILE` on the first host, then `pnpm bridge:operator release PRIVATE_FILE` on the second only if no payout has broadcast. Transfer the file over an authenticated private channel. Each operator verifies the native transaction before `pnpm bridge:operator paid PAYOUT_TXID`. These commands can spend test assets. A partial file can expire. If the outcome is unknown, stop and investigate rather than repeating the request.

## Trust and limits

- Each deployment supports one outpoint of 300,000 zatoshis and one redemption. The borrower is fixed. Any exact payment into that vault credits that borrower. Do not reuse the script, send excess funds or accept third-party deposits. The replay guard is scoped to that deployment.
- This is a federation. Two colluding signers can steal the reserve or attest falsely. One offline watcher can stall this prototype until manual failover. Reserve values are quorum reports, not independent proof. Deep reorgs, fee changes, lost keys, operator compromise, RPC outages and disaster recovery have no production guarantees. No shielded payment or privacy guarantee is made.
- The test receipt is restricted to loan escrow and return. It is not a general-purpose exchange token. The loan is generated from the existing fixed-loan implementation with test asset bindings and chain 97. `pnpm bridge:build` verifies the checked-in source and bytecode hashes. The deployed mainnet loan code is unchanged.
