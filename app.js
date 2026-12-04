// Start file for cPanel's "Application Manager" (Phusion Passenger), which runs app.js.
// It loads the TypeScript server through tsx. No top-level await, so it works whether
// the host loads it with import() or require().
import { register } from "tsx/esm/api";
register();
import("./src/server.ts").catch((err) => {
  console.error("LiveHQ failed to start", err);
  process.exit(1);
});
