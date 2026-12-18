"use client";
import { parse } from "@/domain/amount";
import { formatUnits } from "viem";
import { useState } from "react";
import { api } from "./wallets";
import { download } from "@/storage/replay";
import { transparent } from "@/domain/zcash";
export function Recovery() {
  const [address, A] = useState(""),
    [signature, S] = useState(""),
    [state, T] = useState(""),
    [pending, P] = useState(false);
  const [fields, F] = useState({
    source: "",
    reference: "",
    recipient: "",
    firstBlock: "",
    spend: "",
  });
  const labels = {
    source: "ZEC transaction ID",
    reference: "1Click correlation ID",
    recipient: "Original BSC recipient",
    firstBlock: "BSC block before funding",
    spend: "Fixed spend in USDT",
  };
  async function check() {
    P(true);
    try {
      if (
        !transparent(address) ||
        signature.length < 60 ||
        signature.length > 150
      ) {
        T("Check the original transparent deposit and signed quote.");
        return;
      }
      const data = await api<{
        providerReported: string;
        verified: boolean;
        delivered: string;
        available: string;
        covered: boolean;
      }>("funding/status", {
        deposit: address,
        signature,
        order: Object.values(fields).some(Boolean)
          ? { ...fields, spend: String(parse(fields.spend, 18)) }
          : undefined,
      });
      if (data.verified) {
        T(
          "Finalized BSC delivery " +
            formatUnits(BigInt(data.delivered), 18) +
            " USDT. Available " +
            formatUnits(BigInt(data.available), 18) +
            " USDT. " +
            (data.covered
              ? "Keep USDT or review a fresh wallet trade."
              : "Short delivery or balance. Do not purchase.") +
            " No purchase submitted.",
        );
        return;
      }
      T(
        "Provider reported " +
          data.providerReported +
          ". No independent delivery or refund confirmation. Do not resend.",
      );
    } catch {
      T(
        "Tracking unavailable. Check the original transfer in Noir and contact the provider. Do not resend.",
      );
    } finally {
      P(false);
    }
  }
  return (
    <details>
      <summary>Check an existing 1Click transfer</summary>
      <div className="stack space">
        <p>
          Only use a deposit you already control through a prior quote. This
          sends the deposit address and original provider signature to this
          server to check 1Click. A configured API key is required. Never paste
          wallet keys.
        </p>
        <label className="field">
          Original transparent deposit
          <input
            maxLength={35}
            autoComplete="off"
            value={address}
            onChange={(e) => {
              A(e.target.value);
              T("");
            }}
          />
        </label>
        <label className="field">
          Provider quote signature
          <input
            autoComplete="off"
            maxLength={150}
            value={signature}
            onChange={(e) => {
              S(e.target.value);
              T("");
            }}
          />
        </label>
        <details>
          <summary>Verify USDT arrival independently</summary>
          <div className="stack space">
            <small>
              Optional. Enter all five original fields. This links public
              transfers with the provider record. No ZEC origin attestation or
              new deposit.
            </small>
            {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
              <label className="field" key={k}>
                {labels[k]}
                <input
                  autoComplete="off"
                  value={fields[k]}
                  onChange={(e) => {
                    F({ ...fields, [k]: e.target.value });
                    T("");
                  }}
                />
              </label>
            ))}
          </div>
        </details>
        <button className="btn secondary" onClick={check} disabled={pending}>
          Check status
        </button>
        <p role="status">{state}</p>
        {state && (
          <button
            className="link"
            onClick={() =>
              download(
                {
                  service: "1Click",
                  status: state,
                  checked: new Date().toISOString(),
                },
                "support-summary",
              )
            }
          >
            Export redacted support summary
          </button>
        )}
      </div>
    </details>
  );
}
