import { keccak256 } from "viem";

type Chain = "BSC" | "Zcash";
type RecordEntry = readonly [
  run: "trade" | "loan",
  chain: Chain,
  action: string,
  digest: string,
];

// Keccak of the 32 bytes as displayed by the explorer, without reversing Zcash IDs.
// No account IDs or raw transaction IDs are included in the application.
export const records: readonly RecordEntry[] = [
  [
    "trade",
    "Zcash",
    "ZEC payment",
    "dcdd2775b278a1fcf64c07959b0eb4d2768e475f2547b5a04ec75579fd33783d",
  ],
  [
    "trade",
    "BSC",
    "USDT delivery",
    "585e28d6473a78e7c8f12851e2c501eb84fc893d25fe7434b5db845865518077",
  ],
  [
    "trade",
    "BSC",
    "Exact USDT approval",
    "a87322fc4f1b5a7ce89224c6ac6800f0e49da939252cf3e07ad0373d034eae26",
  ],
  [
    "trade",
    "BSC",
    "CAKE purchase",
    "35dd23fe668b97922515bbad04dad570905aa015dd65c8ccb645530f798703c5",
  ],
  [
    "loan",
    "BSC",
    "Vault deployment",
    "ed67d219b9b9ddfb67d8f31be8d08b91a5b8cfe8aa1b06c0c058528b3502e6f5",
  ],
  [
    "loan",
    "BSC",
    "Supply approval",
    "11f68e90c603b1134db5f8d6ffb1eaaf375cde784ed032b933a5004ba808b47d",
  ],
  [
    "loan",
    "BSC",
    "USDT supply",
    "0a243ca7e444b85280b652fb8ad8b26c0f521ccd2ac34de382699635ca21208e",
  ],
  [
    "loan",
    "BSC",
    "Borrower invitation",
    "f7e1a104b5e3b1e28a06419a4ce22467d6d3d3fff4710aeb428c5ede22ba4d90",
  ],
  [
    "loan",
    "BSC",
    "USDT reservation",
    "1e6028f565b0f77b7ed68e1233059bfb77ae34d95ee77f54e490928839bf728a",
  ],
  [
    "loan",
    "Zcash",
    "Collateral deposit",
    "aeb7d09cb2c367ab4c6ed042a4e25fd775c109a5de1fe5c77cfa5be7ae512546",
  ],
  [
    "loan",
    "BSC",
    "Deposit report",
    "fb226e7432ee77bb6dae2bf671e204ec182f34e2c810af5d35fd28f285854ebe",
  ],
  [
    "loan",
    "BSC",
    "Loan payout",
    "119a4e3b28093f5d308d0f6c2838535a4d4be62d6ad8c1accf8b048b24ee34c3",
  ],
  [
    "loan",
    "BSC",
    "Repayment approval",
    "c9177ed96088a5ab049e33a6bcaf5042d4ac965396fe56423e1b94655a98ec58",
  ],
  [
    "loan",
    "BSC",
    "Loan repayment",
    "212c2b49ebfd93a8defeec268cdd860e4c9876e86fd7f8a4af7ac211b65ad0a8",
  ],
  [
    "loan",
    "BSC",
    "Return authorization",
    "5c3f35c5bcb4413ba1228eddddfc2aa38952d9848b2514ecd24e03991784b99f",
  ],
  [
    "loan",
    "Zcash",
    "Collateral return",
    "64fc8029f603af53f745eae85fd3587f9503e0ff5ed0569faace87fd08a52bbe",
  ],
  [
    "loan",
    "BSC",
    "Loan closure",
    "580ed00863612a1522e61657f285a054f252feee80d8f95b39301f81e25ad25f",
  ],
  [
    "loan",
    "BSC",
    "Protocol spread",
    "5914a9bdd5048bb4a1320e3719e2aba35b6b4031a3019f789bbf9abcac698c6b",
  ],
  [
    "loan",
    "BSC",
    "Lender withdrawal",
    "95a1d414070b059fee65c802d4ceffd434cdf482ec9e64011bcad9acb5914d25",
  ],
];

export const maxFile = 64 * 1024;

export function normalizeId(text: string) {
  const id = text.trim().toLowerCase().replace(/^0x/, "");
  return /^[0-9a-f]{64}$/.test(id) && !/^0+$/.test(id) ? id : null;
}

// Inspect whole string values only. Input URLs, DOM fragments and object keys
// cannot supply a link destination or override an action or chain label.
export function matchRecords(data: unknown, entries = records) {
  const queue = [data];
  const ids = new Map<string, string>();
  while (queue.length) {
    const value = queue.pop();
    if (typeof value === "string") {
      const id = normalizeId(value);
      if (id) ids.set(keccak256(`0x${id}`).slice(2), id);
    } else if (typeof value === "object" && value !== null) {
      for (const item of Object.values(value)) queue.push(item);
    }
  }
  return entries.flatMap(([run, chain, action, digest]) => {
    const id = ids.get(digest);
    if (!id) return [];
    const url =
      chain === "BSC"
        ? "https://bscscan.com/tx/0x" + id
        : "https://blockchair.com/zcash/transaction/" + id;
    return [{ run, chain, action, url, id }];
  });
}
