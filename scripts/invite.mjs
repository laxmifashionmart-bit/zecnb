// Run locally once. Keep the invitation outside both the repository and deployment.
import { generateKeyPairSync } from "node:crypto";
import { writeFileSync } from "node:fs";
import { resolve, sep } from "node:path";
const file = resolve(process.argv[2] || "../ZECNB-pilot.txt");
if (file.startsWith(process.cwd() + sep))
  throw Error("Choose a private location outside the repository.");
const { publicKey, privateKey } = generateKeyPairSync("ec", {
  namedCurve: "prime256v1",
});
writeFileSync(
  file,
  "ZECNB-INVITE-1:" +
    privateKey.export({ type: "pkcs8", format: "der" }).toString("base64") +
    "\n",
  { flag: "wx", mode: 0o600 },
);
console.log(
  publicKey.export({ type: "spki", format: "der" }).toString("base64"),
);
