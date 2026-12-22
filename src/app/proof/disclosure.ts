import { matchRecords, maxFile, normalizeId } from "./records";

export type Network = "BSC" | "Zcash";
export type Reference = { chain: Network; id: string; label: string };
export const limit = 128;
const format = "zecnb-transaction-references";

// These are the only transaction-bearing journal fields. Never scan wallet
// metadata, calldata, URLs, block hashes or nested values for possible IDs.
const actions = new Map<string, string>([
  ["create", "Vault deployment"],
  ["invite", "Invitation"],
  ["remove", "Member removal"],
  ["pause", "Pause"],
  ["resume", "Resume"],
  ["supply", "Supply"],
  ["redeem", "Lender withdrawal"],
  ["collect", "Protocol spread"],
  ["reserve", "Reservation"],
  ["deposit", "Collateral deposit"],
  ["report", "Deposit report"],
  ["correct", "Deposit correction"],
  ["cancel", "Cancellation"],
  ["release", "Loan payout"],
  ["repay", "Repayment"],
  ["beginReturn", "Return authorization"],
  ["return", "Collateral return"],
  ["acknowledge", "Borrower acknowledgment"],
  ["close", "Loan closure"],
  ["revoke", "Approval revocation"],
]);

export function reference(
  chain: unknown,
  raw: unknown,
  label = "Transaction",
): Reference {
  const id = typeof raw === "string" && normalizeId(raw);
  if (!id || (chain !== "BSC" && chain !== "Zcash"))
    throw Error("Invalid transaction reference");
  return { chain, id: chain === "BSC" ? "0x" + id : id, label };
}

export const keyOf = ({ chain, id }: Reference) => chain + "-" + id;

export function distinct(items: Reference[]) {
  const results = new Map<string, Reference>();
  for (const item of items) {
    const key = keyOf(item);
    if (!results.has(key)) results.set(key, item);
  }
  if (results.size > limit) throw Error("Too many references");
  return [...results.values()];
}

function object(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

export function readReferences(text: string): Reference[] {
  if (new TextEncoder().encode(text).length > maxFile)
    throw Error("File too large");
  const data: unknown = JSON.parse(text);
  if (!object(data)) throw Error("Invalid document");
  const items: Reference[] = [];
  function add(chain: Network, id: unknown, label: string) {
    if (id !== undefined) items.push(reference(chain, id, label));
  }
  if (
    data.mode === "public-bsc" &&
    ((data.version === 1 && data.chain === undefined) ||
      (data.version === 2 && data.chain === 56))
  ) {
    if (data.version === 1) add("BSC", data.delivery, "USDT delivery");
    add("BSC", data.approval, "Trade approval");
    items.push(reference("BSC", data.purchase, "Swap"));
  } else if (
    data.app === "ZECNB" &&
    data.chain === 56 &&
    Array.isArray(data.transactions)
  ) {
    items.push(reference("Zcash", data.zecTxid, "ZEC payment"));
    for (const tx of data.transactions)
      add(
        "BSC",
        tx,
        data.asset === "BNB" && data.native === true
          ? "BNB delivery"
          : "USDT delivery",
      );
  } else if (
    data.chain === 56 &&
    typeof data.scope === "string" &&
    data.scope.startsWith("ZECNB custody") &&
    Array.isArray(data.entries)
  ) {
    for (const entry of data.entries) {
      if (!object(entry) || typeof entry.action !== "string") continue;
      const label = actions.get(entry.action);
      if (!label) continue;
      const native = entry.action === "deposit" || entry.action === "return";
      // A journal's supply or repay entry can be its preceding ERC-20 approval.
      const approval =
        !native &&
        typeof entry.data === "string" &&
        /^0x095ea7b3/i.test(entry.data);
      add(
        native ? "Zcash" : "BSC",
        entry.id,
        approval ? "USDT approval" : label,
      );
    }
  } else if (
    data.chain === 56 &&
    Array.isArray(data.txs) &&
    Array.isArray(data.zcash)
  ) {
    // A combined case file contains unrelated funding records too. Restrict it
    // to recognized loan IDs, independent of labels and URLs inside the file.
    const candidates = [
      ...data.txs.filter(object).map((t) => t.hash),
      ...data.zcash.filter(object).map((t) => t.id),
    ].filter((v) => typeof v === "string");
    for (const hit of matchRecords(candidates)) {
      if (hit.run === "loan") add(hit.chain, hit.id, hit.action);
    }
  } else if (
    data.format === format &&
    data.version === 1 &&
    Array.isArray(data.references)
  ) {
    for (const item of data.references) {
      if (!object(item)) throw Error("Invalid row");
      items.push(reference(item.chain, item.id));
    }
  }
  if (!items.length) throw Error("No references");
  return distinct(items);
}

export function selectedJson(items: Reference[], chosen: ReadonlySet<string>) {
  const references = distinct(
    items.filter((item) => chosen.has(keyOf(item))),
  ).map(({ chain, id }) => {
    const clean = reference(chain, id);
    return { chain: clean.chain, id: clean.id };
  });
  return references.length
    ? JSON.stringify({ format, version: 1, references }, null, 2)
    : "";
}
