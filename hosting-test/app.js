// LiveHQ hosting test. Plain old JavaScript with no dependencies, so it runs on any Node.js
// version. If the host starts it, it writes started.log next to this file and answers every
// request with a short report: the Node.js version and whether LiveHQ can run here.
var http = require("http");
var fs = require("fs");
var path = require("path");

var major = Number(process.versions.node.split(".")[0]);

var okForLiveHQ = major >= 20;

try {
  fs.appendFileSync(path.join(__dirname, "started.log"),
    new Date().toISOString() + " started with Node " + process.version + " in " + process.cwd() + "\n");
} catch (e) { /* folder not writable; the web page still works */ }

var names = ["NODE_ENV", "PUBLIC_URL", "TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN", "APP_SECRET"];
function report() {
  var lines = [
    "LiveHQ hosting test: Node.js apps WORK on this hosting.",
    "",
    "Node.js version: " + process.version + (okForLiveHQ ? "  (new enough for LiveHQ)" : "  (TOO OLD for LiveHQ: needs 20 or newer)"),
    "Started by: " + (process.env.PASSENGER_APP_ENV ? "Phusion Passenger (" + process.env.PASSENGER_APP_ENV + ")" : "unknown"),
    "App folder: " + __dirname,
    "",
    "Settings found (values are not shown):",
  ];
  names.forEach(function (n) { lines.push("  " + n + ": " + (process.env[n] ? "set" : "missing")); });
  return lines.join("\n") + "\n";
}

http.createServer(function (req, res) {
  res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
  res.end(report());
}).listen(process.env.PORT || 3000);
