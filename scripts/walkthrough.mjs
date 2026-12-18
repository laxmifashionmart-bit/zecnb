import { chromium } from "@playwright/test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const url = process.env.TEST_URL || "http://localhost:3000";
const dir = "test-results/walkthrough";
mkdirSync(dir, { recursive: true });
const b = await chromium.launch({
  executablePath: existsSync("/usr/bin/chromium")
    ? "/usr/bin/chromium"
    : undefined,
});
const p = await b.newPage({
  viewport: { width: 1440, height: 900 },
  reducedMotion: "reduce",
});
let files = "",
  n = 0;
async function shot(duration, text, top = 0) {
  await p.evaluate(
    ({ text, top }) => {
      let tag = document.getElementById("caption");
      if (!tag) {
        tag = document.createElement("div");
        tag.id = "caption";
        document.body.appendChild(tag);
      }
      tag.style.cssText =
        "position:fixed;bottom:0;left:0;width:100%;padding:20px 25px;text-align:center;background:#17191f;color:#f6f6f0;border-top:2px solid #ffca32;font-size:23px;font-weight:650;z-index:1000";
      tag.innerText = text;
      window.scrollTo(0, top);
    },
    { text, top },
  );
  await p.waitForTimeout(300);
  const path = ++n + ".png";
  await p.screenshot({ path: dir + "/" + path });
  files += "file '" + path + "'\nduration " + duration + "\n";
}
const click = (name) => p.getByRole("button", { name, exact: true }).click();
try {
  await p.goto(url);
  await p.evaluate(() => document.fonts.ready.then(() => true));
  await shot(5, "What if the market moves while your ZEC is on the way?");
  await p.goto(url + "/demo");
  await p.getByText("Set your terms").waitFor();
  await click("Pause");
  await shot(
    5,
    "In this simulation, we want at least 47 CAKE for 67 USDT.",
    80,
  );
  await click("Review funding");
  await shot(
    7,
    "The deposit ceiling excludes the Zcash network fee. Funding and purchase are separate decisions.",
    150,
  );
  await click("Simulate funding");
  await shot(
    5,
    "This is a replay. No ZEC is sent. The clock advances in steps.",
    100,
  );
  await click("Next step");
  await shot(
    5,
    "A provider report alone is insufficient. The order needs a matching, finalized USDT transfer.",
    100,
  );
  await click("Next step");
  await shot(
    5,
    "The simulated wallet now has 67 USDT. The fresh estimate clears our minimum.",
    180,
  );
  await click("Approve 67 USDT");
  await shot(
    5,
    "We approve only the fixed budget. The price must be checked again.",
    100,
  );
  await click("Next step");
  await click("Review purchase");
  await shot(
    7,
    "The V2 call must enforce at least 47 CAKE, even if ordinary slippage would allow less.",
    225,
  );
  await click("Simulate purchase");
  await click("Next step");
  await shot(5, "The simulated purchase settles above our minimum.", 140);
  await p.getByLabel("Scenario").selectOption("Market drops");
  await shot(5, "Now replay the same terms with a falling market.", 45);
  await click("Review funding");
  await click("Simulate funding");
  await click("Next step");
  await click("Next step");
  await shot(
    9,
    "46.99 is below 47. No purchase was requested. The 67 USDT stays in the wallet.",
    115,
  );
  await click("View receipt");
  await shot(
    7,
    "The receipt explains the decision. These are simulated amounts, with no public transaction hashes.",
    await p
      .locator("#receipt")
      .evaluate((el) => el.getBoundingClientRect().top + window.scrollY - 65),
  );
  const file = p.waitForEvent("download");
  await click("Export redacted receipt");
  await (await file).saveAs("docs/evidence/refusal.json");
  await p.goto(url + "/verify");
  await p.locator("input").setInputFiles("docs/evidence/refusal.json");
  await p
    .getByRole("status")
    .getByText(/Arithmetic/)
    .waitFor({ timeout: 2000 })
    .catch(() => {});
  await shot(
    7,
    "Anyone can check the exported arithmetic. Live ZEC funding still needs separate evidence.",
  );
  await p.goto(url + "/demo");
  await p.getByText("Swap skipped").waitFor();
  await shot(
    5,
    "Try both outcomes at /demo. No wallet or API key needed.",
    100,
  );
} finally {
  await b.close();
}
writeFileSync(dir + "/frames.txt", files + "file '" + n + ".png'\n");
execFileSync("ffmpeg", [
  "-loglevel",
  "error",
  "-y",
  "-f",
  "concat",
  "-safe",
  "0",
  "-i",
  dir + "/frames.txt",
  "-vf",
  "fps=12,tpad=stop_mode=clone:stop_duration=3",
  "-t",
  "90",
  "-c:v",
  "libx264",
  "-threads",
  "3",
  "-preset",
  "veryfast",
  "-crf",
  "17",
  "-pix_fmt",
  "yuv420p",
  "-movflags",
  "+faststart",
  "docs/evidence/walkthrough.mp4",
]);
