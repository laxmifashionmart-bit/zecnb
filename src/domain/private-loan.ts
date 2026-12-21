import {
  bytesToHex,
  encodeAbiParameters,
  getAddress,
  keccak256,
  slice,
  type Address,
  type Hex,
} from "viem";
import { z } from "zod";
import { ensure } from "./amount";
import { shieldedAddress } from "./shielded-address";
import { seal, unlock } from "../storage/vault";

// A separate random opening for every loan. The password is only for the
// off-chain file and is never used as an on-chain opening or a wallet key.
const envelope = z
  .object({
    kind: z.literal("ZECNB/loan/2"),
    chain: z.literal(56),
    pool: z.string().transform((v) => getAddress(v)),
    who: z.string().transform((v) => getAddress(v)),
    secret: z
      .string()
      .regex(/^0x[0-9a-f]{64}$/)
      .refine((v) => BigInt(v) !== 0n)
      .transform((v) => v as Hex),
    recipient: z.string().transform(shieldedAddress),
  })
  .strict();

export type LoanFile = Readonly<z.output<typeof envelope>>;
type Binding = { pool: Address; who: Address; stage: number; recipient: Hex };
export function bindLoanFile(file: LoanFile, view: Binding) {
  ensure(
    file.pool === view.pool &&
      file.who === view.who &&
      (view.stage === 0 || recipientTag(file) === view.recipient),
    "This loan file does not match the verified pool, borrower or reserved address.",
  );
  return file;
}
function commit(
  file: LoanFile,
  domain: "recipient" | "deposit" | "return",
  value: string,
) {
  return keccak256(
    encodeAbiParameters(
      [
        { type: "string" },
        { type: "address" },
        { type: "address" },
        { type: "bytes32" },
        { type: "string" },
      ],
      ["ZECNB/56/loan/2/" + domain, file.pool, file.who, file.secret, value],
    ),
  );
}
export function recipientTag(file: LoanFile) {
  return slice(commit(file, "recipient", file.recipient), 0, 20);
}
export function paymentTag(
  file: LoanFile,
  domain: "deposit" | "return",
  id: Hex,
) {
  ensure(
    /^0x[0-9a-f]{64}$/.test(id) && BigInt(id) > 0n,
    "Invalid private payment reference.",
  );
  return commit(file, domain, id);
}

export function checkLoanPassword(password: string) {
  ensure(
    password.trim().length >= 16 && password.length <= 256,
    "Use a separate password of 16 to 256 characters.",
  );
}
export async function createLoanFile(
  pool: Address,
  who: Address,
  recipient: string,
  password: string,
) {
  checkLoanPassword(password);
  const file = envelope.parse({
    kind: "ZECNB/loan/2",
    chain: 56,
    pool,
    who,
    recipient,
    secret: bytesToHex(crypto.getRandomValues(new Uint8Array(32))),
  });
  return seal(JSON.stringify(file), password);
}
export async function readLoanFile(
  encrypted: string,
  password: string,
  view: Binding,
) {
  checkLoanPassword(password);
  let file: LoanFile;
  try {
    ensure(encrypted.length <= 8192);
    const box = z
      .array(z.string().max(7000))
      .length(3)
      .parse(JSON.parse(encrypted));
    ensure(atob(box[0]).length === 16 && atob(box[1]).length === 12);
    file = Object.freeze(
      envelope.parse(JSON.parse(await unlock(encrypted, password))),
    );
  } catch {
    throw Error(
      "Could not open the encrypted loan file. Check the password and file.",
    );
  }
  return bindLoanFile(file, view);
}
