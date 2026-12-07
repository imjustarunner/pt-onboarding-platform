#!/usr/bin/env node
/**
 * Local Static + /api Reverse Proxy for Isolated Playwright & Browser Benchmarks.
 * Serves frontend/dist and forwards /api + /uploads to the isolated local backend.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../../frontend/dist');
const PORT = Number(process.env.PERF_FRONTEND_PORT || 4173);
const BACKEND_ORIGIN = process.env.PERF_BACKEND_URL || 'http://127.0.0.1:38080';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon'
};

if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
  console.error(`[local-frontend-proxy] Missing ${DIST_DIR}/index.html — build frontend first`);
  process.exit(1);
}

const backendUrl = new URL(BACKEND_ORIGIN);

const server = http.createServer((req, res) => {
  const reqUrl = req.url || '/';
  if (reqUrl.startsWith('/api/') || reqUrl === '/api' || reqUrl.startsWith('/uploads/') || reqUrl === '/health' || reqUrl === '/readyz') {
    const proxyReq = http.request(
      {
        hostname: backendUrl.hostname,
        port: Number(backendUrl.port || 80),
        path: reqUrl,
        method: req.method,
        headers: { ...req.headers, host: backendUrl.host }
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
        proxyRes.pipe(res);
      }
    );
    proxyReq.on('error', (err) => {
      if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: `Proxy error: ${err.message}` } }));
    });
    req.pipe(proxyReq);
    return;
  }

  const pathname = decodeURIComponent(reqUrl.split('?')[0]);
  let filePath = path.normalize(path.join(DIST_DIR, pathname === '/' ? 'index.html' : pathname));
  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  let target = filePath;
  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    if (path.extname(pathname)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    target = path.join(DIST_DIR, 'index.html');
  }

  const ext = path.extname(target).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache, no-store, must-revalidate' : 'public, max-age=3600'
  });
  fs.createReadStream(target).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[local-frontend-proxy] http://127.0.0.1:${PORT} -> ${BACKEND_ORIGIN} (dist=${DIST_DIR})`);
});
