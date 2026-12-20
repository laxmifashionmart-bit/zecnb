import {
  createPublicClient,
  http,
  erc20Abi,
  keccak256,
  type Address,
} from "viem";
import { bscTestnet } from "viem/chains";
import { bridgeAbi as abi, bridgeHashes } from "../domain/bridge-code";
import { trialAbi } from "../domain/trial-code";
import {
  bridgeRpc,
  lot,
  cash,
  type Config,
  type BridgeState,
} from "../domain/bridge";
import { ensure } from "../domain/amount";
export function bridgeClient(endpoint = bridgeRpc) {
  return createPublicClient({
    chain: bscTestnet,
    cacheTime: 0,
    transport: http(endpoint, {
      batch: { batchSize: 10, wait: 8 },
      timeout: 12000,
      retryCount: 0,
      fetchOptions: {
        redirect: "error",
        credentials: "omit",
        referrerPolicy: "no-referrer",
      },
    }),
  });
}
export type Reader = ReturnType<typeof bridgeClient>;
export async function inspectBridge(
  c: Reader,
  cfg: Config,
  account?: Address,
): Promise<BridgeState> {
  ensure((await c.getChainId()) === 97, "BSC testnet only.");
  const b = await c.getBlock({ blockTag: "finalized" }),
    blockNumber = b.number;
  ensure(
    Math.abs(Date.now() / 1000 - Number(b.timestamp)) < 120,
    "Stale finalized block.",
  );
  const address = cfg.address,
    r = { abi, address, blockNumber };
  async function check(a: Address, hash: string) {
    const code = await c.getCode({ address: a, blockNumber });
    ensure(code && keccak256(code) === hash, "Unexpected test contract. Stop.");
  }
  await check(address, bridgeHashes.ZecBridge);
  const [
    vault,
    loan,
    dollar,
    lender,
    borrower,
    phase,
    paused,
    depositId,
    outputIndex,
    payoutId,
    destination,
    reserves,
    operators,
  ] = await Promise.all([
    c.readContract({ ...r, functionName: "vault" }),
    c.readContract({ ...r, functionName: "loan" }),
    c.readContract({ ...r, functionName: "dollar" }),
    c.readContract({ ...r, functionName: "lender" }),
    c.readContract({ ...r, functionName: "borrower" }),
    c.readContract({ ...r, functionName: "phase" }),
    c.readContract({ ...r, functionName: "paused" }),
    c.readContract({ ...r, functionName: "depositId" }),
    c.readContract({ ...r, functionName: "outputIndex" }),
    c.readContract({ ...r, functionName: "payoutId" }),
    c.readContract({ ...r, functionName: "destination" }),
    c.readContract({ ...r, functionName: "reserves" }),
    Promise.all(
      cfg.operators.map((a) =>
        c.readContract({ ...r, functionName: "operator", args: [a] }),
      ),
    ),
  ]);
  ensure(
    vault.toLowerCase() === cfg.vault.toLowerCase() && operators.every(Boolean),
    "Wrong vault or signers.",
  );
  const owner = account ?? borrower;
  ensure(
    owner === lender || owner === borrower,
    "Choose the registered lender or borrower in NoirWallet.",
  );
  const token = (address: Address, a: Address) =>
    c.readContract({
      address,
      abi: erc20Abi,
      blockNumber,
      functionName: "balanceOf",
      args: [a],
    });
  const allowance = (address: Address) =>
    c.readContract({
      address,
      abi: erc20Abi,
      blockNumber,
      functionName: "allowance",
      args: [owner, loan],
    });
  const [
    [l, u, state, expiry, pledged],
    lenderCash,
    borrowerCash,
    escrow,
    locked,
    receipt,
    approved,
    stable,
    supply,
  ] = await Promise.all([
    c.readContract({
      address: loan,
      abi: trialAbi,
      blockNumber,
      functionName: "terms",
    }),
    token(dollar, lender),
    token(dollar, borrower),
    token(dollar, loan),
    token(address, loan),
    token(address, owner),
    allowance(address),
    allowance(dollar),
    c.readContract({ ...r, functionName: "totalSupply" }),
    check(loan, bridgeHashes.BridgeLoan),
    check(dollar, bridgeHashes.BridgeDollar),
  ]);
  ensure(
    l === lender &&
      u === borrower &&
      supply === reserves[1] &&
      reserves[0] === supply + reserves[2] &&
      reserves[0] <= lot &&
      (state !== 1 || escrow >= cash) &&
      (state !== 2 || (locked === lot && pledged === lot)),
    "Inconsistent bridge or loan balances.",
  );
  ensure(
    (await c.getBlock({ blockNumber })).hash === b.hash,
    "Finality changed. Retry.",
  );
  return {
    bridge: address,
    vault,
    loan,
    dollar,
    lender,
    borrower,
    phase,
    paused,
    depositId,
    outputIndex,
    payoutId,
    destination,
    reserves,
    owner,
    state,
    expiry,
    pledged,
    now: b.timestamp,
    block: blockNumber,
    lenderCash,
    borrowerCash,
    escrow,
    locked,
    receipt,
    approved,
    stable,
  };
}
