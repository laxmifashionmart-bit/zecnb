"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  CircleCheck,
  FileJson,
  FileSearch,
  FolderOpen,
  X,
} from "lucide-react";
import { TradeReceipt } from "@/components/trade-receipt";
import { checkReplay } from "@/domain/evidence";
import { receipts, validateProof } from "@/domain/proof";
import { download } from "@/storage/replay";
import styles from "./verify.module.css";

type Receipt = typeof receipts._output;
type Result = {
  kind:
    | "reading"
    | "simulation"
    | "review"
    | "checking"
    | "verified"
    | "reverted"
    | "unsupported"
    | "error";
  message: string;
  receipt?: Receipt;
};

async function readReceipt(file: File): Promise<Result> {
  if (file.size > 16384) {
    return {
      kind: "error",
      message: "This file exceeds the 16 KB receipt limit.",
    };
  }
  const data = JSON.parse(await file.text());
  if (data?.mode === "public-bsc") {
    const receipt = receipts.parse(data);
    if (receipt.version === 2) validateProof(receipt);
    return {
      kind: "review",
      receipt,
      message: "BSC receipt loaded. Blockchain verification is pending.",
    };
  }
  if (data?.mode === "loan-simulation") {
    const { verifyLoanSimulation } = await import("@/domain/loan-lab");
    return { kind: "simulation", message: await verifyLoanSimulation(data) };
  }
  if (
    data?.app === "ZECNB" &&
    data.zecTxid &&
    Array.isArray(data.transactions)
  ) {
    return {
      kind: "unsupported",
      message:
        "This is a funding record. A swap check requires the separate BSC trade receipt.",
    };
  }
  if (
    typeof data?.scope === "string" &&
    data.scope.startsWith("ZECNB custody")
  ) {
    return {
      kind: "unsupported",
      message:
        "This is a private custody journal. The receipt checker only handles simulations and BSC trades.",
    };
  }
  if (data?.mode === "redacted · unverified") {
    return {
      kind: "unsupported",
      message:
        "A redacted trade summary omits the transaction IDs needed for a BSC check.",
    };
  }
  return { kind: "simulation", message: checkReplay(data) };
}

export default function Verify() {
  const [result, setResult] = useState<Result>();
  const [name, setName] = useState("");
  const [drag, setDrag] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const sequence = useRef(0);
  const pending = useRef<AbortController | null>(null);

  function reset() {
    sequence.current++;
    pending.current?.abort();
    pending.current = null;
    setName("");
    setResult(undefined);
    picker.current?.focus();
  }

  const select = useCallback(async (files: FileList) => {
    if (!files.length) return;
    const file = files[0],
      multiple = files.length > 1;
    if (picker.current) picker.current.value = "";
    pending.current?.abort();
    pending.current = null;
    const selection = ++sequence.current;
    setName(multiple ? "" : file.name);
    if (multiple) {
      setResult({
        kind: "error",
        message: "Select one JSON receipt at a time.",
      });
      return;
    }
    setResult({
      kind: "reading",
      message: "Checking the file on this device…",
    });
    try {
      const next = await readReceipt(file);
      if (selection === sequence.current) setResult(next);
    } catch {
      if (selection === sequence.current)
        setResult({
          kind: "error",
          message: "Invalid, incomplete or altered receipt.",
        });
    }
  }, []);
  useEffect(() => {
    // Recover a file selected before the client event handler was attached.
    if (picker.current?.files?.length) void select(picker.current.files);
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [select]);

  async function check(receipt: Receipt) {
    pending.current?.abort();
    const operation = new AbortController();
    pending.current = operation;
    setResult({
      kind: "checking",
      receipt,
      message: "Checking finalized transactions on BNB Smart Chain…",
    });
    const timer = window.setTimeout(() => operation.abort(), 30000);
    try {
      const r = await fetch("/api/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(receipt),
        signal: operation.signal,
        redirect: "error",
      });
      if (!r.ok) throw Error();
      const { result: message } = await r.json();
      if (typeof message !== "string") throw Error();
      const reverted =
        message.startsWith("Finalized revert.") ||
        message.startsWith("Purchase reverted.");
      if (!reverted && !message.startsWith("Finalized BSC ")) throw Error();
      if (!operation.signal.aborted)
        setResult({
          kind: reverted ? "reverted" : "verified",
          receipt,
          message,
        });
    } catch {
      if (pending.current === operation)
        setResult({
          kind: "error",
          receipt,
          message:
            "Unable to confirm the trade. The receipt may differ from the chain, or the network may be unavailable.",
        });
    } finally {
      window.clearTimeout(timer);
    }
  }

  const receipt = result?.receipt;
  const verified = result?.kind === "verified";
  const settled = verified || result?.kind === "reverted";

  return (
    <main className={"page wrap " + styles.page}>
      <h1>Verify a receipt</h1>
      <p className={styles.intro}>
        Replay a simulation or check a trade against BNB Smart Chain. No wallet
        connection required.
      </p>
      <div className={styles.grid}>
        <section className="box stack" aria-label="Receipt checker">
          <label
            className={styles.picker}
            data-drag={drag}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              void select(e.dataTransfer.files);
            }}
          >
            <FolderOpen aria-hidden size={30} />
            <b>{name ? "Choose another file" : "Choose a JSON file"}</b>
            <small>Drop one receipt here · up to 16 KB</small>
            <input
              ref={picker}
              type="file"
              aria-label="Receipt JSON · up to 16 KB"
              accept=".json,application/json"
              onChange={(e) => {
                if (e.currentTarget.files) void select(e.currentTarget.files);
              }}
            />
          </label>
          {name && (
            <div className={"row " + styles.selected}>
              <FileJson aria-hidden size={20} />
              <b>{name}</b>
              <button
                className="icon"
                aria-label="Clear receipt"
                onClick={reset}
              >
                <X size={16} />
              </button>
            </div>
          )}
          <div
            role="status"
            aria-atomic="true"
            className={styles.status}
            data-kind={result?.kind}
          >
            {(verified || result?.kind === "simulation") && (
              <CircleCheck aria-hidden size={19} />
            )}
            {result?.message}
          </div>
          {receipt && !settled && (
            <>
              <div className="stack summary">
                <small>Transaction · BSC 56</small>
                <code>{receipt.purchase}</code>
                <p>
                  This check sends public transaction IDs, account and trade
                  terms to ZECNB for a BSC lookup. These details can link wallet
                  activity.
                </p>
                <button
                  className="btn"
                  disabled={result?.kind === "checking"}
                  onClick={() => check(receipt)}
                >
                  Check public transactions
                </button>
              </div>
            </>
          )}
          {receipt && settled && (
            <a
              className="link"
              href={"https://bscscan.com/tx/" + receipt.purchase}
              target="_blank"
              rel="noreferrer"
            >
              Open transaction on BscScan <ArrowUpRight size={16} />
            </a>
          )}
          {receipt?.version === 2 && verified && <TradeReceipt p={receipt} />}
          {receipt && verified && (
            <details>
              <summary>Export public evidence</summary>
              <p>
                The JSON includes the account, amounts, minimum and transaction
                IDs.
              </p>
              <button
                className="link"
                onClick={() => download(receipt, "public-bsc-evidence")}
              >
                I consent to export public details
              </button>
            </details>
          )}
        </section>
        <aside className={styles.guide}>
          <h2>What gets checked</h2>
          <h3>Simulation</h3>
          <p>
            Trade and loan receipts replay on this device. The result covers
            calculations and state changes.
          </p>
          <h3>Mainnet trade</h3>
          <p>
            Public BSC receipts are checked for settlement, the enforced minimum
            and token transfers. The check excludes ZEC origin.
          </p>
          <a className={"row " + styles.evidence} href="/proof">
            <FileSearch aria-hidden size={19} />
            Match a demo transaction ID
            <ArrowRight aria-hidden size={17} />
          </a>
        </aside>
      </div>
    </main>
  );
}
