import { expect, it } from "vitest";
import { decodeFunctionData, erc20Abi, parseAbi } from "viem";
import {
  assets97,
  bound97,
  balances97,
  encode97,
  path97,
  router97,
} from "../../src/adapters/testnet";
const account = "0x1111111111111111111111111111111111111111";
const abi = parseAbi([
  "function swapExactETHForTokensSupportingFeeOnTransferTokens(uint256,address[],address,uint256) payable",
  "function swapExactTokensForTokensSupportingFeeOnTransferTokens(uint256,uint256,address[],address,uint256)",
]);
it.each(["0x38", "0x1", "0x60", "0x62"])(
  "rejects network %s",
  async (chain) => {
    await expect(
      bound97(
        {
          request: async ({ method }) =>
            method === "eth_chainId" ? chain : [account],
        },
        account,
      ),
    ).rejects.toThrow("97");
  },
);
it("refuses changed accounts", async () => {
  await expect(
    bound97({ request: async () => [assets97.tUSDC] }, account),
  ).rejects.toThrow("Account changed");
});
it.each(["Fund", "Buy", "Sell"] as const)(
  "binds %s to recipient, exact spend, path, minimum and deadline",
  (side) => {
    const call = encode97(side, account, 10n, 9n, 100n, "swap");
    expect(call.to).toBe(router97);
    expect(call.value).toBe(side === "Fund" ? 10n : 0n);
    expect(decodeFunctionData({ abi, data: call.data }).args).toEqual([
      ...(side === "Fund" ? [] : [10n]),
      9n,
      path97(side),
      account,
      100n,
    ]);
    expect(() => encode97(side, account, 10n, 0n, 100n, "swap")).toThrow();
  },
);
it("only approves the selected input token for the test router", () => {
  expect(() => encode97("Fund", account, 1n, 1n, 1n, "approve")).toThrow();
  for (const side of ["Sell", "Buy"] as const) {
    for (const action of ["approve", "reset"] as const) {
      const call = encode97(side, account, 10n, 9n, 100n, action);
      expect(call.to).toBe(side === "Buy" ? assets97.tUSDC : assets97.tCAKE);
      expect(decodeFunctionData({ abi: erc20Abi, data: call.data })).toEqual({
        functionName: "approve",
        args: [router97, action === "approve" ? 10n : 0n],
      });
      expect(call.value).toBe(0n);
    }
  }
});

it("displays a real zero independently of a rejected or malformed token read", async () => {
  const seen: string[] = [];
  const p = {
    request: async ({
      method,
      params,
    }: {
      method: string;
      params?: unknown[];
    }) => {
      seen.push(method);
      if (method === "eth_accounts") return [account];
      if (method === "eth_chainId") return "0x61";
      if (params?.[1] !== "latest") throw Error("No historical reads");
      if (method === "eth_getBalance") return "0x0";
      if (
        method === "eth_call" &&
        (params[0] as { to: string }).to === assets97.tUSDC
      )
        return "0x" + "0".repeat(63) + "2";
      throw Error("Wallet RPC unavailable");
    },
  };
  expect(await balances97(p, account)).toEqual({
    tBNB: 0n,
    tUSDC: 2n,
    tCAKE: undefined,
  });
  expect(seen).not.toContain("eth_blockNumber");
  expect(seen).not.toContain("eth_sendTransaction");
});
it("does not interpret missing or malformed RPC output as spendable funds", async () => {
  const p = {
    request: async ({ method }: { method: string }) =>
      method === "eth_accounts"
        ? [account]
        : method === "eth_chainId"
          ? "0x61"
          : method === "eth_getBalance"
            ? ""
            : "0x",
  };
  expect(await balances97(p, account)).toEqual({
    tBNB: undefined,
    tUSDC: undefined,
    tCAKE: undefined,
  });
});
it("discards display balances when the wallet changes networks mid-read", async () => {
  let chain = "0x61";
  const p = {
    request: async ({ method }: { method: string }) => {
      if (method === "eth_accounts") return [account];
      if (method === "eth_chainId") return chain;
      chain = "0x38";
      return "0x" + "0".repeat(64);
    },
  };
  await expect(balances97(p, account)).rejects.toThrow("97");
});
