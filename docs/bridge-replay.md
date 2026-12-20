# Borrow against ZEC · reproducible hackathon run

[Open the six-step replay](https://zecnb-bridge-preflight-4f5v.onrender.com/demo) or [inspect the 17 local events](../deploy/render/demo/run.json). The Render service displays a recording. It has no wallet or signing keys.

A ZEC holder who needs stablecoins on BNB Chain can pledge a restricted receipt instead of selling ZEC. The lender supplies USDT and earns fixed interest on repayment. There is no Omni dependency in this experiment. The separate live Omni loan cannot be refinanced or recovered through this code.

## Run the contracts

Use Linux x64, Node 24, pnpm 11.25, a trusted zcashd 6.20.0 binary, and a BSC mainnet read endpoint capable of fetching recent historical state. Run from this repository on branch `render/bridge-preflight`. No real wallet, mainnet transaction, faucet or credentials are needed.

```sh
pnpm install --frozen-lockfile
export ZCASHD=/absolute/path/to/zcashd
BRIDGE_REPORT=/tmp/zecnb-replay.json pnpm demo:bridge
```

The runner fetches a finalized BSC height, starts a local Anvil fork with a random mnemonic and an isolated Zcash regtest node, seeds **local-only** USDT balances and deploys the bridge and loan on the fork. It checks the chain ID and runtime hashes of the bridge, loan and BSC USDT. The deployed token code is the BSC contract at `0x55d398326f99059fF775485246999027B3197955`. Transactions go to loopback. The local block height and transaction IDs vary. If historical RPC reads fail, `pnpm demo:bridge --token-only` separately exercises a copy of the USDT bytecode on a private EVM. That fallback does not fork the full BSC state.

1. Both operator roles report readiness. A single heartbeat is insufficient. The runner checks expiry on a reverted snapshot. The lender approves exactly 0.50 USDT and funds the 24-hour offer.
2. Zcash regtest mines a 0.003 ZEC deposit to a fresh 2-of-3 transparent vault. The relay verifies the unspent output and waits for 24 confirmations. Two matching votes mint a restricted receipt. The runner rejects an invalid output, duplicate vote and unauthorized voter.
3. The borrower locks 0.003 zZEC and draws 0.50 USDT in one transaction after exact approval. No sale or public mint takes place.
4. An operator pauses new exposure. The borrower can still repay 0.50075 USDT and recover the receipt. Interest is 0.00075 USDT. The test checks for zero residual approval.
5. Burning the receipt creates a payout obligation. The runner checks the finalized burn and rejects a changed recipient.
6. The two roles automatically exchange and verify a partially signed transaction via a temporary local directory. The node broadcasts on regtest and mines 24 confirmations. The recipient gets 0.0028 ZEC after 0.0002 ZEC in miner fees. Both roles attest to settlement and all three reserve counters return to zero.

## Show the replay

Run `node deploy/render/server.mjs` and open [the local demo](http://localhost:10000/demo). Use Play replay or select a step and expand the local transaction IDs. To show a new run, copy the successful fork report into `deploy/render/demo/run.json` and restart the local server.

## Trust boundaries

One test process runs both operators using disposable keys. The replay demonstrates contract execution and native regtest settlement. It does not prove independent custody, production availability, privacy, live NoirWallet signing or mainnet lending. A quorum controls the native output. The protocol trusts operator statements about Zcash. The transaction IDs in the recording exist only on the temporary chains. Mainnet borrowing requires independent operators, secure distributed coordination, an offline recovery signer, verified deployments, wallet compatibility and a reviewed recovery path. Do not send funds to any address in the report.

The existing chain-97 flow and its NoirWallet provider fixture remain documented in [the original bridge guide](bridge.md).
