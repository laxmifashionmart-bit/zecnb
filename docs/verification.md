# Evidence and reproduction

## Replay

Open /demo in a fresh browser profile. Leave Limit met selected. Review funding, confirm the simulation, wait for delivery, approve exactly 67 simulated USDT, review the purchase and confirm. The refreshed estimate is 47.113 CAKE. With 50 bps tolerance the local floor is 46.877435. The original 47 CAKE minimum is stricter. Switch to Market drops, confirm simulated funding and wait for the recheck. The estimate becomes 46.99. Expect zero purchase requests and 67 USDT remaining. Drops after approval leaves a revocable allowance. Reload an in-progress replay to resume paused. The step button advances the virtual clock.

Export the redacted JSON from the receipt. On /verify select it or run the following.

~~~sh
pnpm verify:receipt docs/evidence/refusal.json
~~~

This independently recomputes the event sequence and fields locally. A consistent simulation proves arithmetic only. Fictional events have no explorer links. Synthetic quantities are never used to initialize live orders. A local terms digest detects changes only relative to a trusted copy. It is not a signature.

## Public reads and fork

~~~sh
pnpm run doctor
pnpm exec tsx scripts/benchmark.ts
pnpm test:evm
BSC_FORK_RPC_URL=https://bsc-rpc.publicnode.com BSC_FORK_BLOCK=140012351 pnpm test:fork
~~~

Use Linux x64 and Node 24 with native BigInt. The optional fork uses an Anvil instance bound to loopback on a random high port. It accesses the upstream only through Anvil fork reads. Test transactions go to local unlocked accounts and the local RPC only. Synthetic USDT is seeded by editing local storage. This is not cross-chain delivery. The test checks the deployed V2 registry and both paths, submits with missing allowance, approves the exact amount, simulates, swaps and reads balances. A different local account sells a large USDT amount before the original swap. The quote falls below the encoded minimum, the stale call reverts and the original USDT remains. A later transaction also fails the deadline check. Allowance remains after both reverts.

The recorded block succeeded at check time. A public endpoint may prune it. Supply an archive RPC for this exact block, or select and record a fresh finalized block to obtain new evidence. Never point a wallet client at that upstream. An unset fork configuration prints SKIPPED. The deterministic test uses Solidity doubles and no upstream.

## Public receipt

A dedicated account owner can voluntarily construct a strict JSON object for a real **BSC purchase**. No example hashes are supplied. Set version to integer 1, mode to public-bsc, path to integer 0 (direct) or 1 (via WBNB), purchase to the 32-byte transaction hash, recipient to the account, and spend, floor, minimum, received and deadline to canonical positive decimal strings. Amounts use token base units, deadline uses Unix seconds. Optional approval and delivery are public hashes. No extra keys, arbitrary URLs or files over 16 KiB.

The CLI or opt-in browser check queries canonical transactions, finalized headers, exact contract logs, router path, zero value, enforced floor, deadline and before/after balances. Concurrent block transfers, earlier RPC history missing, replacement uncertainty or a reorg can prevent confirmation. Approval and earlier USDT credit can be checked separately. A public credit is insufficient to attribute funding. The verifier cannot establish shielded origin, provider matching or the time a minimum was chosen. No global success badge. Only consenting demonstration accounts should share evidence.

## Live demonstration gate

No provider has been approved for a live transfer. Before a separately authorized trial, resolve the origin terms in writing, registration and disclosures, check the actual wallet and recipient-specific fee, compare both paths with approved inputs, and confirm deployed source and finality support. Complete review of a write-enabled build including durable encrypted recovery, replacement handling, provider attribution, operation locks, exact approval simulation and explicit per-step consent. Only the owner should operate dedicated, minimally funded wallets. Never record private inputs. Preserve the source ID, provider reference, delivered transfers, allowance, purchase, fees and final balances privately. Publish only consented redacted evidence. A fork, market quote or transparent receipt cannot replace a verifiable end-to-end ZEC transaction.
