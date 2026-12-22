import { ensure } from "./amount";

export const nativeBNB = "nep141:bnb.omdep.near";
export const nativeZEC = "nep141:zec.omft.near";

// A gas top-up can never resolve to a wrapped token or contract.
export function gasAssets(
  tokens: {
    assetId: string;
    decimals: number;
    blockchain: string;
    symbol: string;
    contractAddress?: string | null;
  }[],
) {
  function pin(
    assetId: string,
    blockchain: string,
    symbol: string,
    decimals: number,
  ) {
    const rows = tokens.filter((r) => r.assetId === assetId);
    ensure(
      rows.length === 1 &&
        rows[0].symbol === symbol &&
        rows[0].blockchain === blockchain &&
        rows[0].decimals === decimals &&
        !rows[0].contractAddress,
      "Native asset unavailable",
    );
    return assetId;
  }
  return {
    source: pin(nativeZEC, "zec", "ZEC", 8),
    target: pin(nativeBNB, "bsc", "BNB", 18),
    cake: false,
  };
}
