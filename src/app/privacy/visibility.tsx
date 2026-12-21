"use client";

import { useState } from "react";
import {
  ArrowRight,
  ArrowRightLeft,
  Blocks,
  Coins,
  Eye,
  FileCheck2,
  HandCoins,
  Landmark,
  LockKeyhole,
  Monitor,
  Network,
  ReceiptText,
  Search,
  Server,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import s from "./privacy.module.css";

const activities = [
  ["Trade", ArrowRightLeft],
  ["Fund", Wallet],
  ["Borrow", HandCoins],
  ["Evidence", FileCheck2],
] as const;
type Activity = (typeof activities)[number][0];
type Row = readonly [LucideIcon, string, string];

function observers(activity: Activity, shielded: boolean): Row[] {
  if (activity === "Evidence")
    return [
      [
        Monitor,
        "This browser",
        "Proof matches IDs locally. You choose which references to include in an export. Simulation receipts are checked locally in Verify.",
      ],
      [
        ReceiptText,
        "File recipients",
        "Selected IDs can reveal public accounts, amounts, timing and links between transactions. Recipients can copy and reshare the file.",
      ],
      [
        Search,
        "Explorers",
        "Opening an explorer link sends that transaction ID to the explorer.",
      ],
      [
        Server,
        "ZECNB and RPCs",
        "Requesting a BSC receipt check in Verify sends public transaction IDs, the account and trade terms to ZECNB. Its RPC provider receives the chain queries.",
      ],
    ];
  if (activity === "Borrow")
    return [
      [
        Coins,
        "Zcash observers",
        shielded
          ? "Shielded inputs hide the sender’s address. The transparent vault and amount stay visible. The return hides the recipient’s address, but the vault spend is public."
          : "The transparent deposit, vault, return address, amounts and both transaction IDs are public.",
      ],
      [
        Blocks,
        "BNB Chain observers",
        shielded
          ? "Accounts, the vault address, exact ZEC amount, USDT activity and timing are public. The contract records salted commitments for the return address and Zcash IDs."
          : "The contract publishes the borrower, transparent vault, collateral amount, USDT activity, timing, return address data and both Zcash IDs.",
      ],
      [
        Landmark,
        "Custodian",
        shielded
          ? "The custodian opens your encrypted file, sees your shielded return address and can link both networks. They verify the deposit, release USDT and send the return."
          : "The custodian holds the ZEC, links both networks, authorizes USDT and sends the return.",
      ],
      [
        Search,
        "Receipt services",
        "ZECNB and Blockchair receive transaction IDs during off-chain checks. Lookups can link activity. BSC RPCs see contract and account queries.",
      ],
      [
        Wallet,
        "Your wallet",
        shielded
          ? "NoirWallet must support shielded sending and receiving. You check the return in your wallet and acknowledge receipt on BNB Chain."
          : "NoirWallet signs Zcash and BSC requests separately. The custodian records the return ID on BNB Chain.",
      ],
    ];
  const trade = activity === "Trade";
  return [
    [
      Coins,
      "Zcash observers",
      shielded
        ? "Shielded inputs can hide the sender. The 1Click deposit address and amount stay public. A refund goes to a transparent address."
        : "Transparent input addresses, deposit amount and destination are visible. A refund also goes to a transparent address.",
    ],
    [
      Blocks,
      "BNB Chain observers",
      trade
        ? "The receiving account, balances, approvals, swap path, spend, minimum, deadline and gas fees are public. A reverted swap can still cost gas."
        : "The USDT transfer, amount, receiving account and its token balances are public.",
    ],
    [
      Network,
      "1Click",
      "The provider can associate your deposit, refund address, amount and BNB Chain recipient. Optional confidential settlement only covers the middle swap.",
    ],
    [
      Server,
      "ZECNB and RPCs",
      trade
        ? "ZECNB sees refund and recipient addresses. RPCs receive the token, amount, limit and connected BSC account. Market services see searches and contracts."
        : "ZECNB receives the amount, refund address and recipient. BSC RPCs see balance and delivery checks for the account.",
    ],
    ...(shielded
      ? [
          [
            Search,
            "Blockchair",
            "If you choose Check shielded inputs, ZECNB sends your Zcash transaction ID to Blockchair. When 1Click omits that ID, ZECNB can repeat the lookup for delivery and purchase reviews until you reload.",
          ] as const,
        ]
      : []),
    [
      Wallet,
      "Your wallet",
      trade
        ? "NoirWallet authorizes the ZEC payment. The BSC wallet signs a quote request and confirms each approval and swap separately."
        : "The BSC account signs a message to request a quote. Only NoirWallet can authorize the ZEC payment.",
    ],
  ];
}

export function Visibility() {
  const [activity, setActivity] = useState<Activity>("Trade");
  const [shieldedSource, setShieldedSource] = useState(true);
  const [v2, setV2] = useState(true);
  const loan = activity === "Borrow",
    evidence = activity === "Evidence";
  const shielded = loan ? v2 : shieldedSource;
  const options = loan
    ? ["Shielded V2", "Public V1"]
    : ["Shielded", "Transparent"];
  const plan = evidence ? "Selected references" : options[shielded ? 0 : 1];
  const url = evidence
    ? "/proof#disclose"
    : loan
      ? "/custody" + (v2 ? "?privacy=shielded" : "")
      : (activity === "Trade" ? "/trade" : "/fund") +
        (shieldedSource ? "?source=shielded" : "");
  return (
    <div className={s.layout}>
      <section className={s.controls} aria-label="Privacy comparison">
        <fieldset>
          <legend>Activity</legend>
          <div className={s.options}>
            {activities.map(([name, Icon]) => (
              <label key={name}>
                <input
                  type="radio"
                  name="activity"
                  checked={activity === name}
                  onChange={() => setActivity(name)}
                />
                <span>
                  <Icon size={17} aria-hidden />
                  {name}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {!evidence && (
          <fieldset>
            <legend>{loan ? "Loan version" : "ZEC source"}</legend>
            <div className={s.options}>
              {options.map((name, index) => (
                <label key={name}>
                  <input
                    type="radio"
                    name="source"
                    checked={shielded === (index === 0)}
                    onChange={() =>
                      (loan ? setV2 : setShieldedSource)(index === 0)
                    }
                  />
                  <span>{name}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <div className={s.description}>
          {evidence ? (
            <>
              <FileCheck2 size={18} aria-hidden />
              <p>
                Choose transaction references on this device and preview the
                file before sharing. Open an explorer to check settlement.
              </p>
            </>
          ) : loan ? (
            <>
              <Landmark size={18} aria-hidden />
              <p>
                {v2
                  ? "V2 uses a shielded deposit source and return address. A custodian holds the ZEC. The recorded mainnet loan used V1."
                  : "V1 uses transparent Zcash addresses. Only the custodian can release your collateral."}
              </p>
            </>
          ) : (
            <>
              <LockKeyhole size={18} aria-hidden />
              <p>
                {shieldedSource
                  ? "A shielded payment needs a compatible NoirWallet and a shielded balance. Confirm the source in your wallet."
                  : "Choose Transparent in the order form to use a public Zcash input. A connected wallet can share balances with this device."}
              </p>
            </>
          )}
        </div>
        <div className={s.actions}>
          <a href={url} className="btn small">
            {evidence
              ? "Choose references"
              : loan
                ? v2
                  ? "Open shielded loan"
                  : "Open public loan"
                : activity === "Trade"
                  ? "Open trade"
                  : "Open funding"}
            <ArrowRight size={16} aria-hidden />
          </a>
          {evidence && (
            <a href="/verify" className="btn small secondary">
              Verify a receipt
            </a>
          )}
        </div>
        <small>Local comparison · No wallet connection or tracking</small>
      </section>
      <section className={s.matrix} aria-labelledby="viewers">
        <div className={s.heading}>
          <h2 id="viewers">
            <Eye size={21} aria-hidden /> Who sees what
          </h2>
          <span role="status" aria-atomic="true">
            {activity} · {plan}
          </span>
        </div>
        <dl>
          {observers(activity, shielded).map(([Icon, label, text]) => (
            <div key={label}>
              <dt>
                <Icon size={17} aria-hidden />
                {label}
              </dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
