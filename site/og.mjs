// Renders site/og.html to public/og.png (the picture shown when the website is shared).
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright"); // needs Playwright installed
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
await p.goto("file://" + fileURLToPath(new URL("./og.html", import.meta.url)));
await p.waitForTimeout(1200);
await p.screenshot({ path: fileURLToPath(new URL("../public/og.png", import.meta.url)) });
await b.close();
