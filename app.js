// Start file for cPanel's "Application Manager" (Phusion Passenger), which runs app.js.
// It loads the TypeScript server through tsx. No top-level await, so it works whether
// the host loads it with import() or require(). Startup problems are written to
// startup-error.log next to this file, which you can open in cPanel's File Manager.
import { appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
process.chdir(here); // the server finds public/ and data/ relative to the app folder
const logError = (err) => {
  try { appendFileSync(join(here, "startup-error.log"), `${new Date().toISOString()} ${err?.stack ?? err}\n`); } catch { /* ignore */ }
  console.error("LiveHQ failed to start", err);
};
process.on("uncaughtException", logError);
process.on("unhandledRejection", logError);

import("tsx/esm/api")
  .then(({ register }) => { register(); return import("./src/server.ts"); })
  .catch((err) => { logError(err); process.exit(1); });
