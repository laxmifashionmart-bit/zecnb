import { z } from "zod";
import { getAddress } from "viem";
import { ensure, raw } from "../domain/amount";
import {
  accountId,
  units,
  marketId,
  collateralId,
  debtId,
  checkOpen,
  type Rates,
  type Position,
} from "../domain/loan";
const partner = () => process.env.TEMPLAR_API_KEY;
async function read(path: string, restricted = false, body?: unknown) {
  const key = partner();
  if (restricted) ensure(key);
  const response = await fetch("https://api.templarfi.org/v1/" + path, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(9000),
    headers: {
      "Content-Type": "application/json",
      ...(restricted && key ? { "X-API-Key": key } : {}),
    },
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
  });
  ensure(response.ok);
  return response.json();
}
const recent = z
  .number()
  .int()
  .refine(
    (s) => Date.now() - s * 1000 <= 60000 && s * 1000 <= Date.now() + 5000,
  );
const meta = z.object({ timestamp: recent });
const token = (id: string) =>
  z.object({
    Nep245: z.object({
      contract_id: z.literal("intents.near"),
      token_id: z.literal(id),
    }),
  });
const config = z.object({
  borrow_asset: token(debtId),
  collateral_asset: token(collateralId),
  price_oracle_configuration: z.object({
    account_id: z.literal("proxy-oracle-" + marketId),
    collateral_asset_decimals: z.literal(8),
    borrow_asset_decimals: z.literal(7),
  }),
  borrow_origination_fee: z.object({ Flat: z.literal("0") }),
  borrow_mcr_maintenance: z.string(),
  borrow_mcr_liquidation: z.string(),
  borrow_range: z.object({ minimum: z.literal("1"), maximum: z.null() }),
});
const market = z.object({
  meta,
  data: z.object({
    marketId: z.literal(marketId),
    status: z.literal("active"),
    collateralAsset: z.literal(collateralId),
    borrowAsset: z.literal(debtId),
    availableLiquidity: units,
    borrowApy: z.number().min(0).max(10),
    configuration: config,
    borrowLiquidity: z.object({
      available: units,
      maxBorrowLimit: units.nullable(),
    }),
  }),
});
const oracle = z.object({
  meta,
  data: z
    .array(
      z.object({
        assetId: z.string(),
        price: z.number().positive().max(1000000),
        timestamp: recent,
      }),
    )
    .length(2),
});
const bridge = z.object({
  tokens: z.array(
    z
      .object({ chain: z.string(), nearTokenId: z.string().nullish() })
      .passthrough(),
  ),
});
export function parseMarket(
  input: unknown,
  prices: unknown,
  tokens: unknown,
): Rates {
  const { data: m, meta: info } = market.parse(input);
  const rows = oracle.parse(prices).data;
  const a = rows.find((x) => x.assetId === collateralId),
    b = rows.find((x) => x.assetId === debtId);
  ensure(a && b && m.availableLiquidity === m.borrowLiquidity.available);
  const list = bridge
    .parse(tokens)
    .tokens.filter(
      (t) => t.chain === "zec:mainnet" && t.nearTokenId === "zec.omft.near",
    );
  ensure(list.length === 1);
  const zec = z
    .object({
      defuseAssetId: z.literal("zec:mainnet:native"),
      decimals: z.literal(8),
      minDepositAmount: units,
      minWithdrawalAmount: units,
      withdrawalFee: units,
    })
    .parse(list[0]);
  const ratio = (s: string) => Math.floor(10000 / Number(s));
  const max = ratio(m.configuration.borrow_mcr_maintenance),
    liquidation = ratio(m.configuration.borrow_mcr_liquidation);
  ensure(max > 0 && max < liquidation && liquidation <= 10000);
  const cap = m.borrowLiquidity.maxBorrowLimit;
  return {
    time: Math.min(info.timestamp, a.timestamp, b.timestamp) * 1000,
    zec: a.price,
    usdc: b.price,
    apy: m.borrowApy,
    max,
    liquidation,
    liquidity:
      cap && raw(cap, true) < raw(m.availableLiquidity, true)
        ? cap
        : m.availableLiquidity,
    minimum: zec.minDepositAmount,
    withdrawal: zec.minWithdrawalAmount,
    fee: zec.withdrawalFee,
    relay: false,
  };
}
// A configured secret alone does not establish universal account support.
// No account, signer or submission is involved in this GET.
export async function relayRead(): Promise<NonNullable<Rates["relayRead"]>> {
  if (!partner()) return "missing";
  try {
    const config = z
      .object({
        chain_id: z.literal("397"),
        registry_id: accountId,
        executor_id: accountId,
        version_key: z.string().min(1),
        pow_difficulty: z.number().int().nonnegative(),
        blockref_max_age_secs: units.refine((s) => s !== "0"),
      })
      .parse(await read("relay/universal-account/config", true));
    return config.registry_id === config.executor_id &&
      config.registry_id.endsWith(".near")
      ? "verified"
      : "unavailable";
  } catch {
    return "unavailable";
  }
}
export async function rates() {
  const query = new URLSearchParams([
    ["assetIds", collateralId],
    ["assetIds", debtId],
  ]);
  const [market, prices, tokens, state] = await Promise.all([
    read("markets/" + marketId),
    read("prices?" + query),
    read("bridge/tokens"),
    relayRead(),
  ]);
  return {
    ...parseMarket(market, prices, tokens),
    relayRead: state,
    relay: state === "verified",
  };
}
const position = z.object({
  marketId: z.string(),
  assetId: z.string(),
  collateralAssetId: z.string(),
  collateral: units,
  debt: units,
  fees: units,
  interestAccrued: units,
  pendingInterest: units,
  collateralInFlight: units,
});
export async function positions(
  id: string,
): Promise<{ time: number; position: Position | null }> {
  const result = await read("accounts/" + accountId.parse(id) + "/positions");
  const { data, meta: info } = z
    .object({
      meta,
      data: z.object({
        account: z.literal(id),
        borrowPositions: z.array(z.unknown()),
        unavailable: z.array(
          z.object({ marketId: z.string(), side: z.string() }),
        ),
      }),
    })
    .parse(result);
  ensure(!data.unavailable.some((v) => v.marketId === marketId));
  const rows = data.borrowPositions.filter(
    (p) => z.object({ marketId: z.string() }).parse(p).marketId === marketId,
  );
  ensure(rows.length <= 1);
  if (!rows.length) return { time: info.timestamp * 1000, position: null };
  const p = position.parse(rows[0]);
  ensure(p.assetId === debtId && p.collateralAssetId === collateralId);
  return {
    time: info.timestamp * 1000,
    position: {
      collateral: p.collateral,
      debt: p.debt,
      interest: p.interestAccrued,
      fees: p.fees,
      pending: p.pendingInterest,
      inFlight: p.collateralInFlight,
    },
  };
}
export async function identity(evm: string) {
  const address = getAddress(evm).toLowerCase();
  const result = await read(
    "relay/universal-account?type=Eip191&key=" + address,
    true,
  );
  return accountId.parse(result.account_id);
}
// Only return a non-signable summary. No relay submission, key registration or bridge address generation.
const amount = units.refine((s) => s !== "0");
export const operation = z.discriminatedUnion("kind", [
  z
    .object({ kind: z.literal("open"), collateral: amount, debt: amount })
    .strict(),
  z.object({ kind: z.enum(["topup", "repay", "withdraw"]), amount }).strict(),
]);
export async function inspectLoan(
  evm: string,
  action: z.infer<typeof operation>,
) {
  const account = await identity(evm);
  const [{ position: p }, r] = await Promise.all([positions(account), rates()]);
  const tokenConfig = (tokenId: string) => ({
    contract: "intents.near",
    tokenType: "nep245",
    tokenId,
  });
  const collateralToken = tokenConfig(collateralId),
    borrowToken = tokenConfig(debtId);
  const base = {
    accountId: account,
    marketContract: marketId,
    publicKey: getAddress(evm).toLowerCase(),
    authMethod: "universal",
  };
  let params, path;
  if (action.kind === "open") {
    ensure(!p);
    checkOpen(r, raw(action.collateral), raw(action.debt));
    params = {
      collateralToken,
      collateralAmount: action.collateral,
      borrowAmount: action.debt,
    };
    path = "";
  } else {
    ensure(p && p.inFlight === "0");
    const amount = action.amount;
    if (action.kind === "repay") {
      ensure(raw(amount) <= raw(p.debt));
      params = { borrowToken, repayAmount: amount };
      path = "/repay";
    } else if (action.kind === "withdraw") {
      ensure(p.debt === "0" && raw(amount) <= raw(p.collateral));
      params = { amount };
      path = "/collateral/withdraw";
    } else {
      ensure(raw(amount) >= raw(r.minimum));
      params = { amount, collateralToken };
      path = "/collateral/deposit";
    }
  }
  const response = await read("lending/borrow" + path + "/prepare", true, {
    ...base,
    ...params,
  });
  const prepared = z
    .object({
      transactions: z
        .array(
          z.object({
            chain: z.literal("near"),
            receiverId: z.enum([
              marketId,
              "intents.near",
              "proxy-oracle-" + marketId,
              account,
            ]),
            actions: z
              .array(
                z.object({
                  type: z.literal("FunctionCall"),
                  methodName: z.string().regex(/^[a-z_0-9]+$/),
                  deposit: units,
                  gas: units,
                }),
              )
              .min(1)
              .max(12),
          }),
        )
        .min(1)
        .max(12),
      simulation: z
        .object({
          healthFactor: z.number().nullish(),
          liquidationPrice: z.number().nullish(),
          warnings: z.array(z.string()).optional(),
        })
        .nullish(),
    })
    .parse(response);
  return {
    steps: prepared.transactions.map((t) => ({
      to: t.receiverId,
      calls: t.actions.map((a) => a.methodName),
    })),
    health: prepared.simulation?.healthFactor,
    warnings: prepared.simulation?.warnings?.length ?? 0,
  };
}
