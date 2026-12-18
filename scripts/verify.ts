import { receipts } from "../src/domain/proof";
import { readFileSync, statSync } from "node:fs";
import { checkReplay } from "../src/domain/evidence";
import { read } from "../src/adapters/bsc";
import { verify } from "../src/adapters/verify";
async function main() {
  const path = process.argv[2];
  if (!path || statSync(path).size > 16384) throw Error();
  const obj = JSON.parse(readFileSync(path, "utf8"));
  console.log(
    obj.mode === "public-bsc"
      ? await read((c) => verify(c, receipts.parse(obj)))
      : checkReplay(obj),
  );
}
main().catch(() => {
  console.error(
    "Cannot confirm receipt. Check the file, RPC, finality and token flows.",
  );
  process.exitCode = 1;
});
