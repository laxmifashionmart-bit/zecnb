import { expect, it } from "vitest";
import { transferStatus } from "../../src/adapters/omni";
const id = "a".repeat(64);
const init = {
  status: "Initialised",
  origin_chain: "Zcash",
  destination_chain: "Near",
  transfer_id: { type: "utxo", chain: "Zcash", tx_hash: id, vout: 0 },
  recipient: "near:omni.bridge.near",
  tx_ids: [id],
};
it("recognizes the indexed Zcash deposit while BSC delivery is pending", () => {
  expect(transferStatus(id, { transfers: [init] }).status).toContain(
    "Zcash → NEAR · Initialised · BSC delivery unconfirmed",
  );
});
it("never treats an intermediate hash as proof of BSC delivery", () => {
  const x = transferStatus(id, {
    transfers: [
      {
        ...init,
        status: "Settled",
        finalised: { transaction_hash: "near-only" },
      },
    ],
  });
  expect(x.status).toContain("BSC delivery unconfirmed");
  expect(x).not.toHaveProperty("destination");
});
it("prefers the matching direct leg and ignores unrelated or reversed records", () => {
  const direct = {
    ...init,
    destination_chain: "Bnb",
    status: "Settled",
    finalised: { transaction_hash: "bsc-hash" },
  };
  expect(transferStatus(id, { transfers: [init, direct] })).toMatchObject({
    status: "Settled",
    destination: "bsc-hash",
  });
  expect(
    transferStatus("b".repeat(64), { transfers: [direct, init] }).status,
  ).toContain("No matching");
  expect(
    transferStatus(id, {
      transfers: [
        { ...direct, origin_chain: "Bnb", destination_chain: "Zcash" },
      ],
    }).status,
  ).toContain("No matching");
});
it("preserves the native withdrawal transaction on the reverse route", () => {
  const hash = "0x" + "c".repeat(64);
  expect(
    transferStatus(hash, {
      transfers: [
        {
          origin_chain: "Bnb",
          destination_chain: "Zcash",
          initialised: { transaction_hash: hash },
          status: "Settled",
          utxo_winning_tx_hash: id,
        },
      ],
    }),
  ).toMatchObject({ destination: id });
});
