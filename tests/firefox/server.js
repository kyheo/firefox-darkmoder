// Serves the test pages in pages/ on a free local port. Firefox is told that
// the host names the tests use (example.com, www.politico.eu, ...) are this
// machine (network.dns.localDomains), so rules and site fixes match as they do
// on the real sites. Pages are picked by path only: the host doesn't matter.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const PAGES = path.join(__dirname, "pages");

// Paths that aren't a file name, as on the real sites.
const ROUTES = { "/maps": "canvas.html", "/search": "canvas.html" };

function start() {
  const server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url, "http://localhost");
    const name = ROUTES[pathname] ?? path.basename(pathname);
    const file = path.join(PAGES, name);
    if (!name.endsWith(".html") || !fs.existsSync(file)) {
      res.writeHead(404, { "content-type": "text/plain" }).end("not found");
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(fs.readFileSync(file));
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({ port: server.address().port, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

module.exports = { start };
