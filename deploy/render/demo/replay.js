"use strict";
const el = (id) => document.getElementById(id);
const stages = [
  [
    "Fund",
    "The lender supplies USDT",
    "Two operators check in. The lender approves exactly 0.50 USDT, then funds a 24-hour offer.",
    "0",
    "0",
    "Offer funded",
    "0.50 USDT",
    5,
  ],
  [
    "Lock",
    "ZEC enters the vault",
    "The borrower deposits 0.003 ZEC. After 24 confirmations, two operators attest to the same output. The contract issues a restricted collateral receipt.",
    "0.003",
    "0",
    "Receipt issued",
    "0.003 zZEC",
    8,
  ],
  [
    "Borrow",
    "The borrower receives USDT",
    "One transaction locks the receipt and pays the borrower. The seven-day loan has a fixed interest charge of 0.00075 USDT.",
    "0.003",
    "0.50075",
    "Borrower receives",
    "0.50 USDT",
    10,
  ],
  [
    "Repay",
    "The lender earns interest",
    "We pause new borrowing to test the exit path. Repayment still works. The lender receives principal plus interest and the borrower recovers the receipt.",
    "0.003",
    "0",
    "Lender receives",
    "0.50075 USDT",
    13,
  ],
  [
    "Burn",
    "The receipt is retired",
    "The borrower burns the receipt and specifies a transparent Zcash destination. Both operators check the finalized burn before signing.",
    "0.003",
    "0",
    "Receipt supply",
    "0 zZEC",
    14,
  ],
  [
    "Return",
    "ZEC returns to the borrower",
    "Two signatures release 0.0028 ZEC after a 0.0002 ZEC miner fee. Both operators verify the payout after 24 confirmations. No debt or collateral remains.",
    "0",
    "0",
    "ZEC returned",
    "0.0028 ZEC",
    17,
  ],
];
async function loadReplay() {
  const run =
    window.localEvidence ||
    (await fetch("/demo/run.json").then((r) => r.json()));
  if (
    run.events.length !== 17 ||
    run.events[16].step !== "payout confirmed" ||
    run.receivedZat !== 280000 ||
    !run.scope.startsWith("LOCAL ONLY")
  )
    throw Error();
  const source = run.scope.includes("bytecode only")
    ? "a local chain running BSC USDT bytecode from block "
    : "a local BSC fork at block ";
  el("scope").textContent =
    "Recorded on Zcash regtest and " +
    source +
    run.forkBlock +
    ". USDT balances were seeded locally.";
  let i = 0,
    timer;
  const stop = () => {
    clearInterval(timer);
    timer = null;
    el("play").textContent = i === 5 ? "↻  Replay" : "▶︎  Play replay";
  };
  const buttons = stages.map(([name], n) => {
    const b = document.createElement("button");
    b.textContent = n + 1 + "  " + name;
    b.onclick = () => {
      draw(n);
      stop();
    };
    el("tabs").append(b);
    return b;
  });
  function draw(n) {
    i = n;
    const [, title, story, vault, debt, side, result, end] = stages[i];
    buttons.forEach((b, k) => b.setAttribute("aria-pressed", String(k === i)));
    el("back").disabled = !i;
    el("forward").textContent = i === 5 ? "Start over" : "Next →";
    el("count").textContent = "STEP 0" + (i + 1) + "  /  06";
    for (const [key, value] of Object.entries({
      title,
      story,
      vault: vault + " ZEC",
      debt: debt + " USDT",
      side,
      result,
    }))
      el(key).textContent = value;
    const events = run.events.slice(i ? stages[i - 1][7] : 0, end);
    el("summary").textContent = "Local transaction IDs (" + events.length + ")";
    el("transactions").replaceChildren();
    for (const { step, tx } of events) {
      const code = document.createElement("code");
      code.textContent = tx;
      el("transactions").append(step, code);
    }
    if (i === 5) stop();
  }
  el("back").onclick = () => {
    draw(i - 1);
    stop();
  };
  el("forward").onclick = () => {
    draw((i + 1) % 6);
    stop();
  };
  el("play").onclick = () => {
    if (timer) return stop();
    if (i === 5) draw(0);
    el("play").textContent = "Ⅱ  Pause";
    timer = setInterval(() => draw(i + 1), 6000);
  };
  el("proof").ontoggle = () => {
    if (el("proof").open) stop();
  };
  draw(0);
}
loadReplay().catch(() => {
  el("title").textContent = "Evidence unavailable";
  el("story").textContent = "Reload to retry the local replay.";
});
