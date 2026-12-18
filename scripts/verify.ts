import { readFileSync, statSync } from "node:fs";
import { checkReplay, publicReceipt } from "../src/domain/evidence";
import { read } from "../src/adapters/bsc";
import { verifyPublic } from "../src/adapters/settlement";
async function verify() {
  const path = process.argv[2];
  if (!path || statSync(path).size > 16384) throw Error();
  const obj = JSON.parse(readFileSync(path, "utf8"));
  console.log(
    obj.mode === "public-bsc"
      ? await read((c) => verifyPublic(c, publicReceipt.parse(obj)))
      : checkReplay(obj),
  );
}
verify().catch(() => {
  console.error(
    "Cannot confirm receipt. Check the file, RPC, finality and token flows.",
  );
  process.exitCode = 1;
});
