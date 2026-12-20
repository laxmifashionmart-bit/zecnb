import { server } from "./checks.mjs";

const port = Number(process.env.PORT || "10000");
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error("Invalid PORT");
const app = server();
app.listen(port, "0.0.0.0");
process.once("SIGTERM", () => app.close());
