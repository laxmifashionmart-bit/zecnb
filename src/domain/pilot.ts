import {
  buyPlan,
  purchaseState,
  purchaseMessage,
  type Indication,
} from "./buy";
import {
  getAddress,
  isAddress,
  keccak256,
  toHex,
  formatUnits,
  zeroAddress,
  type Address,
} from "viem";
import { z } from "zod";
import { ensure, raw } from "./amount";
import { USDT } from "./registry";
import { transparent } from "./zcash";

// Each mainnet payment includes its Zcash fee budget in the ceiling.
export const ceiling = 5_000_000n;
const units = z.string().regex(/^[1-9][0-9]{0,77}$/);
export const sourceId = z
  .string()
  .regex(/^(0x)?[a-fA-F0-9]{64}$/)
  .transform((s) => s.toLowerCase().replace(/^0x/, ""))
  .refine((s) => !/^0+$/.test(s));
export const pilotTerms = z
  .object({
    nonce: z.string().uuid(),
    issued: z.number().int().positive().safe(),
    recipient: z
      .string()
      .refine((s) => isAddress(s) && s !== zeroAddress)
      .transform((s) => getAddress(s)),
    refund: z.string().refine(transparent),
    amount: units,
    floor: units,
    feeCap: units,
    confidential: z.literal(true).optional(),
    shielded: z.literal(true).optional(),
    gasTopUp: z.literal(true).optional(),
    buy: buyPlan.optional(),
  })
  .strict()
  .refine(
    (t) =>
      raw(t.amount) + raw(t.feeCap) <= ceiling &&
      raw(t.floor) > 0n &&
      !(t.gasTopUp && t.buy) &&
      (!t.buy?.spend || raw(t.buy.spend) <= raw(t.floor)),
    "Outside pilot limits",
  );
export type PilotTerms = z.infer<typeof pilotTerms>;
export const authSchema = z
  .object({
    terms: pilotTerms,
    signature: z.string().regex(/^0x[a-fA-F0-9]{130}$/),
  })
  .strict();
export type Auth = z.infer<typeof authSchema>;
// Older encrypted receipts included an access signature. Discard it on
// recovery. Only the original wallet signature can authorize status reads.
export const historyAuth = authSchema
  .extend({
    invitation: z
      .string()
      .regex(/^[A-Za-z0-9+/]{86}==$/)
      .optional(),
  })
  .transform(({ terms, signature }) => ({ terms, signature }));
// 1Click may add exactly three days to the Zcash deposit deadline.
// This provider window never extends the original request or the local review.
export const zecGraceMs = 72 * 60 * 60 * 1000;
export const ticketSchema = z
  .object({
    binding: units.optional(),
    deposit: z.string().refine(transparent),
    reference: z.string().min(1).max(160),
    signature: z.string().min(60).max(150),
    minimum: units,
    estimate: units,
    block: units,
    expires: z.number().int().positive(),
    deadline: z.number().int().positive(),
    providerDeadline: z.number().int().positive().optional(),
  })
  .strict();
export type Ticket = z.infer<typeof ticketSchema>;
export const savedSchema = z
  .object({
    purchase: purchaseState.optional(),
    auth: historyAuth,
    ticket: ticketSchema,
    fee: units,
    source: sourceId.optional(),
  })
  .strict()
  .refine(
    (s) => !s.auth.terms.gasTopUp || (!s.purchase && !s.ticket.binding),
    "A BNB record cannot carry a purchase.",
  );
export type Saved = z.infer<typeof savedSchema>;
export function pilotMessage(t: PilotTerms, origin: string, legacy = false) {
  return [
    legacy
      ? "ZECNB | Private mainnet funding test"
      : "ZECNB | Mainnet wallet funding",
    origin,
    "Verify control of my BNB Chain wallet for a 1Click quote and tracking only.",
    "No token approval, withdrawal or BSC transaction.",
    "Recipient (chain 56): " + t.recipient,
    t.gasTopUp
      ? "Native BNB for gas only. No token purchase."
      : "USDT: " + USDT,
    (t.shielded ? "Shielded ZEC to public deposit: " : "Transparent ZEC: ") +
      formatUnits(raw(t.amount), 8),
    ...(t.confidential
      ? [
          "1Click confidential settlement (basic). Public deposit and BSC payout.",
        ]
      : []),
    "Network fee cap (ZEC): " + formatUnits(raw(t.feeCap), 8),
    (t.gasTopUp ? "Minimum BNB: " : "Minimum USDT: ") +
      formatUnits(raw(t.floor), 18),
    "Refund address digest: " + keccak256(toHex(t.refund)),
    legacy
      ? "I accept the disclosed public transfer risks and provider terms."
      : "I control both wallets and accept the mainnet terms, eligibility rules and risks of public transfers.",
    "Quote access until: " + new Date(t.issued + 600000).toISOString(),
    ...(t.buy ? purchaseMessage(t.buy) : []),
    "ID: " + t.nonce,
  ].join("\n");
}
export function checkTicket(t: PilotTerms, ticket: Ticket, now = Date.now()) {
  ensure(
    (!t.gasTopUp || !ticket.binding) &&
      ticket.deposit !== t.refund &&
      transparent(ticket.deposit) &&
      raw(ticket.estimate) >= raw(ticket.minimum) &&
      raw(ticket.minimum) >= raw(t.floor),
    "Deposit or minimum mismatch.",
  );
  ensure(
    ticket.expires > now &&
      ticket.expires <= now + 34000 &&
      ticket.deadline === t.issued + 3600000 &&
      (ticket.providerDeadline === undefined ||
        ticket.providerDeadline === ticket.deadline + zecGraceMs) &&
      ticket.deadline > now + 1800000,
    "Quote expired. Restart the review.",
  );
}
export function checkCost(
  t: PilotTerms,
  fee: bigint,
  available: bigint,
  sourceBalance: bigint,
) {
  const send = raw(t.amount);
  ensure(
    fee > 0n && fee <= raw(t.feeCap) && fee + send <= ceiling,
    "Network fee exceeds your limit.",
  );
  ensure(
    available >= send && sourceBalance >= send + fee,
    "Insufficient available " +
      (t.shielded ? "shielded" : "transparent") +
      " ZEC including fees.",
  );
  return send + fee;
}
export type Pricing = {
  market?: Indication;
  estimate: string;
  minimum: string;
  expires: number;
  deadline: number;
  providerDeadline?: number;
  seconds: number | null;
  refundFee: string | null;
  withdrawFee: string | null;
};
export const bscHistoryNotice =
  "Historical BSC balances are unavailable. Retry Check provider and BSC on this same record. Do not resend ZEC.";
export type Result = {
  status: string;
  verified: boolean;
  issue?: "check-shielded" | "shielded-unverified" | "bsc-history";
  shieldedProof?: {
    height: number;
    confirmations: number;
    feeZat: number;
    withinFeeCap: boolean;
  };
  source?: string;
  destination?: string[];
  delivered?: string;
  available?: string;
  recipient?: Address;
  minimum?: string;
  blocks?: string[];
};
