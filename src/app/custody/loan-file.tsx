"use client";
import { useState } from "react";
import { LockKeyhole, Download } from "lucide-react";
import { ensure } from "@/domain/amount";
import {
  createLoanFile,
  readLoanFile,
  checkLoanPassword,
  type LoanFile,
} from "@/domain/private-loan";
import { noirRecipient, type View } from "@/adapters/custody-wallet";
import { bound, type Session } from "@/adapters/pool-wallet";

type Props = {
  view: Extract<View, { live: true }>;
  session: Session;
  file?: LoanFile;
  setFile: (f?: LoanFile) => void;
  busy: boolean;
  run: (task: (check: () => void) => Promise<void>) => Promise<void>;
};

export function PrivateFile({
  view,
  session,
  file,
  setFile,
  busy,
  run,
}: Props) {
  const [password, setPassword] = useState("");
  const [selected, select] = useState<File>();
  const [saved, setSaved] = useState(false);
  const creating = view.stage === 0;
  const borrower = view.owner === view.who;
  function download() {
    return run(async (check) => {
      checkLoanPassword(password);
      ensure(
        creating && borrower && view.member,
        "An invited borrower creates the file.",
      );
      const address = await noirRecipient(session, true);
      const encrypted = await createLoanFile(
        view.pool,
        view.who,
        address,
        password,
      );
      check();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(
        new Blob([encrypted], { type: "application/json" }),
      );
      a.download = "zecnb-private-loan.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      setPassword("");
      setSaved(true);
    });
  }
  function open() {
    return run(async (check) => {
      ensure(
        selected && selected.size > 0 && selected.size <= 8192,
        "Choose the encrypted loan file.",
      );
      const loan = await readLoanFile(await selected.text(), password, view);
      if (borrower)
        ensure(
          (await noirRecipient(session, true)) === loan.recipient,
          "Select the Noir account and shielded address used to save this file.",
        );
      await bound(session.p, session.owner);
      check();
      setPassword("");
      select(undefined);
      setFile(loan);
    });
  }
  return (
    <section className="stack loanFile">
      <div className="flex spread">
        <h3 className="flex">
          <LockKeyhole size={16} /> Encrypted loan file
        </h3>
        {file && (
          <button
            className="link"
            disabled={busy}
            onClick={() => setFile(undefined)}
          >
            Lock file
          </button>
        )}
      </div>
      {file ? (
        <>
          <p className="safe">
            Unlocked for this {creating ? "borrower" : "position"}
          </p>
          <details>
            <summary>Shielded return address</summary>
            <code>{file.recipient}</code>
          </details>
          {borrower && view.stage <= 2 && (
            <p>
              Keep this file until you confirm receipt. The custodian needs it
              to verify the deposit and see your return address. Share it
              privately and send the password separately.
            </p>
          )}
        </>
      ) : (
        <>
          <p>
            {creating
              ? "Back up your shielded return address and private loan secret. Save the file, then reopen it before reserving."
              : borrower
                ? "Open the file you saved before reserving."
                : "Open the borrower’s file to match the on-chain commitment and recover the return address."}
          </p>
          <label>
            Loan file password
            <input
              type="password"
              autoComplete="new-password"
              minLength={16}
              maxLength={256}
              value={password}
              placeholder="16+ characters"
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
            />
          </label>
          {creating && !saved && (
            <button
              className="btn secondary"
              disabled={busy || password.trim().length < 16}
              onClick={download}
            >
              <Download size={16} /> Save encrypted loan file
            </button>
          )}
          {creating && saved && (
            <>
              <small>
                Select zecnb-private-loan.json and re-enter its password to
                continue. Check Downloads if you cannot find it.
              </small>
              <button
                className="link"
                type="button"
                disabled={busy}
                onClick={() => {
                  setSaved(false);
                  select(undefined);
                  setPassword("");
                }}
              >
                Download failed? Start again
              </button>
            </>
          )}
          <label>
            Encrypted file
            <input
              key={String(saved)}
              type="file"
              accept=".json,application/json"
              disabled={busy}
              onChange={(e) => select(e.currentTarget.files?.[0])}
            />
          </label>
          <button
            className="btn secondary"
            onClick={open}
            disabled={busy || !selected || password.trim().length < 16}
          >
            Unlock loan file
          </button>
          <small>
            Processed on this device. Use a unique password. Never enter a
            wallet recovery phrase.
          </small>
        </>
      )}
    </section>
  );
}
