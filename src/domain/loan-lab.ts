// A disposable in-browser EVM. Only compiled project artifacts, no provider, RPC or keys.
// Test ZEC is represented by simulated vault votes, never by a public transfer.
import { createEVM } from "@ethereumjs/evm";
import { createCustomCommon, Mainnet, Hardfork } from "@ethereumjs/common";
import { createAddressFromString } from "@ethereumjs/util";
import {
  encodeDeployData,
  encodeFunctionData,
  decodeFunctionResult,
  toHex,
  hexToBytes,
  parseAbi,
  formatUnits,
  type Hex,
} from "viem";
import { poolAbi } from "./pool-abi";
import code from "./lab-bytecode.json";
import { labTerms, stages, simulationReceipt, type Terms } from "./lab-terms";
import { ensure } from "./amount";

const tokenAbi = parseAbi([
  "function mint(address,uint256)",
  "function approve(address,uint256) returns (bool)",
]);
const U = 10n ** 18n,
  Z = 10n ** 8n;
const [lender, borrower, op1, op2, op3, r1, r2, r3] = Array.from(
  { length: 8 },
  (_, i) => toHex(9001 + i, { size: 20 }),
);
const vault = toHex(88001, { size: 20 });
const destination = toHex(88002, { size: 20 });

export type { Terms } from "./lab-terms";
export async function createLoanLab(terms: Terms) {
  const { supply, zec, loan } = labTerms(terms);
  const days = terms.days;
  const evm = await createEVM({
    common: createCustomCommon({ chainId: 31337 }, Mainnet, {
      hardfork: Hardfork.Cancun,
    }),
  });
  let time = 1_800_000_000n;
  const header = {
    number: 1n,
    timestamp: time,
    coinbase: createAddressFromString(lender),
    difficulty: 0n,
    prevRandao: new Uint8Array(32),
    gasLimit: 30000000n,
    getBlobGasPrice: () => 0n,
  };
  async function execute(caller: Hex, data: Hex, to?: Hex, read = false) {
    const result = await evm.runCall({
      caller: createAddressFromString(caller),
      to: to ? createAddressFromString(to) : undefined,
      data: hexToBytes(data),
      block: { header: { ...header, timestamp: time } },
      gasLimit: 12000000n,
      isStatic: read,
    });
    if (result.execResult.exceptionError)
      throw Error(
        "Local contract rejected this step. Reset the demo and review amounts.",
      );
    return result;
  }
  const token = (
    await execute(lender, code.token as Hex)
  ).createdAddress!.toString();
  const pool = (
    await execute(
      lender,
      encodeDeployData({
        abi: poolAbi,
        bytecode: code.pool as Hex,
        args: [token, [op1, op2, op3], [r1, r2, r3], 100n * U],
      }),
    )
  ).createdAddress!.toString();
  const mint = (owner: Hex, amount: bigint) =>
    execute(
      lender,
      encodeFunctionData({
        abi: tokenAbi,
        functionName: "mint",
        args: [owner, amount],
      }),
      token,
    );
  const approve = (owner: Hex, amount: bigint) =>
    execute(
      owner,
      encodeFunctionData({
        abi: tokenAbi,
        functionName: "approve",
        args: [pool, amount],
      }),
      token,
    );
  const act = (
    owner: Hex,
    fn: Parameters<typeof encodeFunctionData<typeof poolAbi>>[0],
  ) => execute(owner, encodeFunctionData(fn), pool);
  const snapshot = async (owner: Hex) => {
    const result = await execute(
      owner,
      encodeFunctionData({
        abi: poolAbi,
        functionName: "snapshot",
        args: [owner],
      }),
      pool,
      true,
    );
    return decodeFunctionResult({
      abi: poolAbi,
      functionName: "snapshot",
      data: toHex(result.execResult.returnValue),
    });
  };
  await mint(lender, 100n * U);
  await mint(borrower, U); // Interest reserve, separate from loan proceeds.
  let next = 0,
    busy = false;
  async function advance(stage: number) {
    ensure(
      !busy && stage === next && stage < stages.length,
      "Step already processed.",
    );
    busy = true;
    try {
      const pre = await snapshot(borrower);
      switch (stage) {
        case 0:
          await approve(lender, supply);
          await act(lender, {
            abi: poolAbi,
            functionName: "supply",
            args: [supply, supply],
          });
          break;
        case 1:
          await act(borrower, { abi: poolAbi, functionName: "requestVault" });
          for (const op of [op1, op2])
            await act(op, {
              abi: poolAbi,
              functionName: "bind",
              args: [borrower, vault],
            });
          for (const op of [op1, op2])
            await act(op, {
              abi: poolAbi,
              functionName: "credit",
              args: [vault, toHex(1, { size: 32 }), 0, zec],
            });
          for (const reporter of [r1, r2])
            await act(reporter, {
              abi: poolAbi,
              functionName: "publish",
              args: [600n * Z, time],
            });
          break;
        case 2:
          await act(borrower, {
            abi: poolAbi,
            functionName: "borrow",
            args: [loan, 600n * Z, time + 120n],
          });
          break;
        case 3:
          time += BigInt(days) * 86400n;
          for (const reporter of [r1, r2])
            await act(reporter, {
              abi: poolAbi,
              functionName: "publish",
              args: [600n * Z, time],
            });
          break;
        case 4:
          await approve(borrower, pre.owed);
          await act(borrower, {
            abi: poolAbi,
            functionName: "repay",
            args: [pre.owed],
          });
          break;
        case 5:
          await act(borrower, {
            abi: poolAbi,
            functionName: "requestExit",
            args: [destination, zec],
          });
          for (const op of [op1, op2])
            await act(op, {
              abi: poolAbi,
              functionName: "confirmExit",
              args: [1n, toHex(2, { size: 32 }), 0],
            });
          break;
        case 6:
          await act(lender, {
            abi: poolAbi,
            functionName: "redeem",
            args: [supply, supply],
          });
          break;
      }
      const b = await snapshot(borrower),
        l = await snapshot(lender);
      ensure(
        !b.approved &&
          !l.approved &&
          l.liquid === b.liquid &&
          l.redeemable === l.nav,
        "Pool accounting mismatch.",
      );
      const earnings = l.paidOut + l.redeemable - l.principalIn;
      const checks = [
        l.liquid === supply && l.owned === supply,
        b.collateralZat === zec,
        b.walletBalance === pre.walletBalance + loan &&
          b.liquid === supply - loan &&
          b.owed === loan,
        b.owed > loan && earnings > 0n,
        !b.owed &&
          b.liquid === supply + pre.owed - loan &&
          b.walletBalance === pre.walletBalance - pre.owed,
        !b.collateralZat && b.last === 1n,
        !l.owned &&
          !l.liquid &&
          l.walletBalance === 100n * U + earnings &&
          earnings > 0n,
      ];
      ensure(checks[stage], "Contract balances could not be reconciled.");
      next++;
      const usd = (x: bigint) => formatUnits(x, 18);
      return {
        step: stages[stage],
        day: stage >= 3 ? days : 0,
        stake: usd(l.redeemable),
        cash: usd(l.liquid),
        collateral: formatUnits(b.collateralZat, 8),
        debt: usd(b.owed),
        borrowerWallet: usd(b.walletBalance),
        lenderWallet: usd(l.walletBalance),
        earnings: usd(earnings),
        withdrawn: usd(l.paidOut),
        availableShares: usd(l.availableUnits),
      };
    } finally {
      busy = false;
    }
  }
  return { advance };
}
export type LoanLab = Awaited<ReturnType<typeof createLoanLab>>;
export type LabResult = Awaited<ReturnType<LoanLab["advance"]>>;

// Recreate the local contract and compare every balance, including the ending debt.
export async function verifyLoanSimulation(data: unknown) {
  ensure(typeof data === "object" && data !== null && "terms" in data);
  const t = data.terms as Terms;
  const terms = { supply: t.supply, zec: t.zec, loan: t.loan, days: t.days };
  const replay = await createLoanLab(terms);
  const history: LabResult[] = [];
  for (let i = 0; i < stages.length; i++) history.push(await replay.advance(i));
  const expected = simulationReceipt(terms, history);
  ensure(
    JSON.stringify(data) === JSON.stringify(expected),
    "Receipt mismatch.",
  );
  return (
    "Loan simulation · no funds moved · 7 contract steps match. Final debt 0 USDT. Simulated lender earnings " +
    history[6].earnings +
    " USDT."
  );
}
