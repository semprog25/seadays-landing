'use strict';

const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');

async function runInChrome(root, exercise, { dark } = {}) {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'seadays-browser-regression-'));
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/browser-regression') {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end('<!doctype html><body><script>(' + exercise.toString() + ')(' + (dark === undefined ? '' : JSON.stringify(dark)) + ')</script></body>');
      return;
    }
    const pathname = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname;
    const filename = path.resolve(root, '.' + pathname);
    if (!filename.startsWith(root + path.sep)) {
      res.writeHead(404).end();
      return;
    }
    try {
      let contents = await fs.readFile(filename);
      if (pathname.endsWith('.html')) {
        res.setHeader('content-type', 'text/html; charset=utf-8');
        const init = ['window.packingTestAnalytics = []; window.gtag = (...args) => window.packingTestAnalytics.push(args);'];
        if (url.searchParams.get('cmp') === 'on') init.push('window.__SEADAYS_GOOGLE_CMP_INTEGRATION__ = true;');
        if (url.searchParams.get('storage') === 'blocked') {
          init.push('Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } });');
        }
        if (url.searchParams.get('storage') === 'quota') {
          init.push('Storage.prototype.setItem = function () { throw new Error("quota exceeded"); };');
        }
        contents = contents.toString().replace('<head>', '<head><script>' + init.join('\n') + '</script>');
      }
      if (pathname.endsWith('.js')) res.setHeader('content-type', 'text/javascript');
      if (pathname.endsWith('.css')) res.setHeader('content-type', 'text/css');
      res.end(contents);
    } catch {
      res.writeHead(404).end();
    }
  });

  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const { stdout } = await promisify(execFile)(process.env.CHROME_BIN || 'google-chrome', [
      ...(dark ? ['--force-dark-mode'] : []),
      '--headless', '--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking',
      '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      '--user-data-dir=' + profile, '--virtual-time-budget=20000', '--dump-dom',
      'http://127.0.0.1:' + server.address().port + '/browser-regression',
    ], { timeout: 60000 });
    assert.match(stdout, /data-result="passed"/, stdout.slice(-2000));
  } finally {
    server.close();
    await fs.rm(profile, { recursive: true, force: true });
  }
}

module.exports = { runInChrome };
