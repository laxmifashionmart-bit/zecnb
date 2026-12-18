"use client";
import { useState } from "react";
import { api } from "./wallets";
import { download } from "@/storage/replay";
import { transparent } from "@/domain/zcash";
export function Recovery() {
  const [address, A] = useState(""),
    [signature, S] = useState(""),
    [state, T] = useState(""),
    [pending, P] = useState(false);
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
      const data = await api<{ providerReported: string }>("funding/status", {
        deposit: address,
        signature,
      });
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
