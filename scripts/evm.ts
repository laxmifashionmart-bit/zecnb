import { local } from "./local";
local().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
