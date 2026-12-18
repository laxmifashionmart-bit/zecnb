"use client";
import { download } from "@/storage/replay";
import { useState } from "react";
import { checkReplay, publicReceipt, type Evidence } from "@/domain/evidence";
export default function Verify() {
  const [msg, M] = useState(""),
    [live, L] = useState<Evidence>();
  async function check() {
    try {
      M("Checking canonical BSC receipts…");
      const r = await fetch("/api/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(live),
      });
      if (!r.ok) throw Error();
      M((await r.json()).result);
    } catch {
      M(
        "Could not confirm the evidence. Check finality, amounts and RPC availability.",
      );
    }
  }
  return (
    <main className="page wrap narrow stack">
      <h1>Verify a receipt</h1>
      <p>
        Simulation receipts are recalculated on this device. A public evidence
        file requires a separate BSC check. No sign-in needed.
      </p>
      <section className="box stack">
        <label className="field">
          Receipt JSON · up to 16 KB
          <input
            type="file"
            accept=".json,application/json"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              L(undefined);
              M("");
              try {
                if (!file || file.size > 16384) throw Error();
                const data = JSON.parse(await file.text());
                if (data.mode === "public-bsc") L(publicReceipt.parse(data));
                else M(checkReplay(data));
              } catch {
                M("Invalid, incomplete or altered receipt.");
              }
            }}
          />
        </label>
        {live && (
          <>
            <p>
              Checking sends the listed public transactions, account and terms
              to this server and queries the BSC RPC. This can link activity.
              Only proceed with consent.
            </p>
            <button className="btn" onClick={check}>
              Check public transactions
            </button>
          </>
        )}
        <div role="status">{msg}</div>
        {live && msg.startsWith("Finalized") && (
          <a className="link" href={"https://bscscan.com/tx/" + live.purchase}>
            Open purchase on BscScan
          </a>
        )}
        {live && msg.startsWith("Finalized") && (
          <details>
            <summary>Opt in to a public evidence export</summary>
            <p>
              Only use dedicated demonstration accounts. This file reveals the
              account, amounts, limit and transaction links. Nothing is uploaded
              automatically.
            </p>
            <button
              className="link"
              onClick={() => download(live, "public-bsc-evidence")}
            >
              I consent to export public details
            </button>
          </details>
        )}
      </section>
      <p>
        A public transaction can show the on-chain minimum. It cannot establish
        when you chose it or prove shielded funding.
      </p>
    </main>
  );
}
