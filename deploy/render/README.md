# ZECNB on Render

The [Blueprint](../../render.yaml) prepares a single Free web service for checking outbound access from Render. The app stays on Vercel. This service cannot accept deposits, validate a particular transaction, sign messages, or authorize a loan. It has no wallet, database, disk, private RPC credentials or scheduled work. It cannot move or recover any funds previously deposited via Omni.

## Budget in USD

Estimates use public rates as of December 20, 2026. The workspace's current plan, credits, usage and prior subscriptions must be checked in Billing before applying. These are alternative scenarios, not charges to add together.

| Scenario                                   |             Monthly calculation | Scope                                                                                                                                                       |
| ------------------------------------------ | ------------------------------: | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keep the Blueprint unapplied               |                              $0 | Run locally with Node 24                                                                                                                                    |
| Apply the included web service             |                         $0 base | Within remaining free allowances. Sleeps after 15 idle minutes and loses local changes on restart                                                           |
| Future relays with existing external nodes |                    2 × $7 = $14 | Starting compute only, 0.5 CPU and 512 MB each. Excludes Zcash nodes, persistent state, secure message exchange and signing infrastructure                  |
| Future self-hosted example                 | 2 × ($225 + 500 × $0.25) = $700 | Two independently controlled instances, each 4 CPU, 16 GB RAM and 500 GB disk. Illustrative capacity, not a measured minimum or a complete operating budget |

The [free tier](https://render.com/docs/free) shares 750 running hours per workspace per month. The [published Hobby plan](https://render.com/pricing) lists 5 GB outbound traffic and 500 standard build minutes per month. Standard extra builds are $5 per 1,000 minutes. [Public outbound traffic](https://render.com/docs/outbound-bandwidth) above the allowance costs $0.15/GB. An additional 100 GB over the allowance costs $15. Without a payment method, exceeding limits can suspend free services or block builds. Check applicable rates for legacy plans.

For a mainnet estimate, measure peak memory, actual chain size, index growth and peer upload volume on two synced nodes. Every extra 100 GB of provisioned storage per node adds $50/month for the pair. Quote external providers separately. Also budget for recovery key custody, monitoring, backups, incident response, security review, Zcash fees and BSC gas. No paid infrastructure is defined in this Blueprint.

## Validate without deploying

From the repository root, with Node 24 installed, run

```sh
cd deploy/render
node --check server.mjs && node --test checks.test.mjs
PORT=10000 node server.mjs
```

From a separate terminal, run

```sh
curl -i http://localhost:10000/healthz
curl -i http://localhost:10000/status
curl -i http://localhost:10000/readyz
```

- `/healthz` returns 200 for the running process without any external calls. Use this as the Render health path.
- `/status` fetches chain 56 and the finalized block from BNB Chain's public RPC, and the Zcash tip from Blockchair. Only the server IP and generic queries are sent to those providers. No user addresses are needed. Calls share a 60-second cache. Check the observation timestamps and individual results even on HTTP 200. Data older than two minutes for BSC or 30 minutes for Zcash, or over 30 seconds in the future, is flagged. Public explorer data cannot prove deposit finality.
- `/readyz` always returns 503 because mainnet bridging is unavailable. This is intentional. Do not configure it as Render's health path.
- Only exact GET and HEAD paths are supported. Never send wallet data or credentials in requests or environment variables.

## Review in Render

1. Confirm the workspace, remaining hours, build minutes, bandwidth and any existing service with the same name. Stop on a name collision.
2. Choose New → Blueprint and select the [ZECNB repository](https://github.com/laxmifashionmart-bit/zecnb), the branch containing this change and root file `render.yaml`. For this preparation the branch is `render/bridge-preflight`. The service inherits the Blueprint branch.
3. Review the plan before any apply. Expect one new Free Node service named `zecnb-bridge-preflight`, no other changes and no secrets. Singapore is the proposed region and cannot be changed on that service after creation. Automatic service deploys are off. Check the separate Blueprint auto-sync setting and keep sync manual.
4. Once deployment is authorized, repeat the three HTTP checks against the assigned Render URL. If requests fail, inspect service logs and provider availability. Never enable deposits on the strength of these checks.
5. To retire the service, disable sync, remove the Blueprint association and confirm the service itself is deleted. Check the workspace resource list for leftovers.

## Why paid compute alone cannot enable the bridge

The [bridge contract](../../contracts/ZecBridge.sol) requires chain 97 and creates a test dollar. The [operator](../../scripts/bridge-operator.ts) uses local Zcash test RPC on port 18232. The [relay](../../scripts/bridge-relay.ts) exchanges partial signatures through a shared filesystem. A [Render disk](https://render.com/docs/disks) can attach to only one service instance. Two independent workers cannot use that directory unchanged.

Before planning real deposits, implement and independently review mainnet chain and USDT bindings, authenticated durable message exchange with replay protection, independent node verification, recovery after restart or chain reorganization, and a tested exit path. Keep the two active operators under separate administrative control and the third recovery signer offline. A single Render account controlling two signing keys defeats the custody threshold. The [existing local round trip](../../docs/bridge.md) provides development evidence only. Never bypass a wallet security warning.
