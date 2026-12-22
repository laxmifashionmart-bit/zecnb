import {
  ArrowRight,
  Check,
  Globe2,
  LockKeyhole,
  Landmark,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import type { Action, Review } from "@/adapters/custody-wallet";

export function VaultRoute({
  shielded,
  supplying,
}: {
  shielded: boolean;
  supplying: boolean;
}) {
  const stops = supplying
    ? ([
        [Wallet, "USDT", "Supply"],
        [Landmark, "Pool", "Public"],
        [Wallet, "Interest", "On repayment"],
      ] as const)
    : ([
        [
          shielded ? ShieldCheck : Globe2,
          "Deposit",
          shielded ? "Shielded" : "Public",
        ],
        [Landmark, "Vault", "Public"],
        [
          shielded ? LockKeyhole : Globe2,
          "Return",
          shielded ? "Shielded" : "Public",
        ],
      ] as const);
  return (
    <div className="vaultFlow">
      <div
        className="vaultRoute"
        aria-label={supplying ? "USDT flow" : "ZEC privacy"}
      >
        {stops.map(([Icon, name, hint], i) => (
          <div
            key={name}
            className={hint === "Shielded" ? "vaultPrivate" : undefined}
          >
            {i > 0 && (
              <ArrowRight className="vaultRouteArrow" size={16} aria-hidden />
            )}
            <Icon size={21} aria-hidden />
            <b>{name}</b>
            <small>{hint}</small>
          </div>
        ))}
      </div>
      <p>
        {supplying
          ? "BSC accounts and amounts are public. Unpaid loans can lock funds."
          : "The custodian holds the ZEC and signs its return. Loan amounts and BSC accounts are public."}
      </p>
    </div>
  );
}

export function Progress({
  state,
  label,
}: {
  state?: { steps: string[]; active: number };
  label: string;
}) {
  if (!state) return null;
  const { steps, active } = state;
  return (
    <ol className="vaultProgress" aria-label={label}>
      {steps.map((name, i) => (
        <li
          key={name}
          className={i < active ? "complete" : undefined}
          aria-current={i === active ? "step" : undefined}
        >
          <span>{i < active ? <Check aria-hidden size={13} /> : i + 1}</span>
          {name}
        </li>
      ))}
    </ol>
  );
}

const privateStep: Partial<Record<Action, string>> = {
  reserve:
    "The custodian receives your shielded address through the loan file. Only its commitment goes on BSC.",
  deposit:
    "NoirWallet must spend from Shielded. The public vault and amount remain visible on Zcash.",
  report:
    "The Zcash ID goes to ZECNB and Blockchair for verification. BSC records a commitment.",
  correct:
    "The replacement Zcash ID is checked privately with ZECNB and Blockchair. BSC records its commitment.",
  release:
    "Verify the unspent ZEC deposit in NoirWallet. The USDT payment and borrower are public on BSC.",
  beginReturn:
    "This authorizes the return on BSC. Send ZEC separately from the vault after settlement.",
  close:
    "This records a return commitment. The borrower must verify the actual shielded credit before closing.",
  acknowledge:
    "Only your wallet shows the incoming private credit. This final BSC confirmation closes the loan.",
};

export function ReviewPrivacy({ review }: { review: Review }) {
  const action = review.input.action;
  if (!review.input.shielded || (!privateStep[action] && !review.memo))
    return null;
  return (
    <div className="vaultContext">
      <ShieldCheck aria-hidden size={18} />
      <p>
        {review.memo ? (
          <>
            Match the private memo <b>{review.memo}</b> and receiver before
            signing. NoirWallet may omit the memo from transaction history.
          </>
        ) : (
          privateStep[action]
        )}
      </p>
    </div>
  );
}
