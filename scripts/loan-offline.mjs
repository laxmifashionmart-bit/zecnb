// Bundle the same browser EVM and verifier as the app. No server or RPC is included.
import fs from "node:fs";
import es from "esbuild";
const result = es.buildSync({
  stdin: {
    contents: `
import Demo from "./src/app/pool-demo/page";
import {verifyLoanSimulation} from "./src/domain/loan-lab";
import {createRoot} from "react-dom/client";
createRoot(document.getElementById("root")).render(<Demo/>);
const input=document.getElementById("receipt");
const output=document.getElementById("result");
input.onchange=async()=>{
  const file=input.files?.[0];
  if(!file)return;
  input.disabled=true;
  output.textContent="Replaying local contract…";
  try {
    if(file.size>16384)throw Error();
    output.textContent=await verifyLoanSimulation(JSON.parse(await file.text()));
  } catch {
    output.textContent="Invalid, incomplete or altered loan simulation.";
  } finally {input.value="";input.disabled=false}
};
`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  write: false,
  minify: true,
  platform: "browser",
  target: "es2022",
  jsx: "automatic",
  outdir: "out",
  legalComments: "inline",
  define: { "process.env.NODE_ENV": '"production"' },
});
const css = ["brand", "site"]
  .map((x) => fs.readFileSync("src/app/" + x + ".css", "utf-8"))
  .join("\n")
  .replace(/url\([^)]*\)/g, "none");
const logo = fs.readFileSync("public/logo.svg").toString("base64");
const font = (file) =>
  fs.readFileSync("node_modules/@fontsource" + file).toString("base64");
const fonts =
  '@font-face{font-family:"Manrope Variable";font-weight:200 800;src:url(data:font/woff2;base64,' +
  font("-variable/manrope/files/manrope-latin-wght-normal.woff2") +
  ')}@font-face{font-family:"DM Mono";src:url(data:font/woff2;base64,' +
  font("/dm-mono/files/dm-mono-latin-400-normal.woff2") +
  ")}";
const asset = (ext) =>
  result.outputFiles.find((f) => f.path.endsWith(ext)).text;
const html =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\';style-src \'unsafe-inline\';font-src data:;img-src data:;script-src \'unsafe-inline\';connect-src \'none\'"><title>ZECNB · Local lending simulation</title><style>' +
  fonts +
  css +
  asset(".css") +
  '.loanLab>div:last-child{display:none} .loanLab.page{padding-top:25px}</style></head><body><header><div class="bar wrap"><img width="148" height="25" alt="ZECNB" src="data:image/svg+xml;base64,' +
  logo +
  '"><span class="note">Offline demo</span></div></header><div id="root"></div><section class="wrap loan box stack" style="margin-bottom:42px"><h2>Verify a simulation</h2><label class="stack">Choose the exported loan JSON to replay all seven steps offline.<input id="receipt" type="file" accept=".json,application/json"></label><p id="result" role="status"></p></section><script>' +
  asset(".js").replace(/<\/script/gi, "<\\/script") +
  "</script></body></html>";
fs.mkdirSync("out", { recursive: true });
fs.writeFileSync("out/ZECNB-loan-demo.html", html);
