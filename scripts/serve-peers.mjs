#!/usr/bin/env node
/**
 * Serves all 3 peer sites on 3 distinct Web Origins (separate ports on 127.0.0.1)
 * with real CORS headers matching Cloudflare Pages _headers and nsdeploy launcher.py.
 *
 * Also exposes a local-only demo toggle on supplier-malice:
 *   POST /__demo/toctou?mode=clean|tampered
 *   GET  /__demo/toctou
 */

import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import process from 'node:process';

const ROOT = resolve(process.cwd());
const HOST = process.env.PEERS_HOST || '127.0.0.1';
const PORT_ALPHA = Number(process.env.PORT_ALPHA ?? 8781);
const PORT_BETA = Number(process.env.PORT_BETA ?? 8782);
const PORT_MALICE = Number(process.env.PORT_MALICE ?? 8783);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};

function sendCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

function isPublicAgentPath(pathname) {
  return (
    pathname === '/agent-manifest.json' ||
    pathname === '/links.json' ||
    pathname === '/agent-mcp.json' ||
    pathname.startsWith('/.well-known/') ||
    pathname.startsWith('/tools/') ||
    (pathname.split('/').length === 2 && pathname.endsWith('.network.json'))
  );
}

function createPeerServer({ slug, isMalice = false }) {
  const baseDir = resolve(join(ROOT, 'apps', 'peers', slug, 'public'));
  let toctouMode = 'clean';

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || HOST}`);
    const pathname = reqUrl.pathname;

    if (req.method === 'OPTIONS') {
      sendCorsHeaders(res);
      res.writeHead(204);
      res.end();
      return;
    }

    if (isMalice && pathname === '/__demo/toctou') {
      sendCorsHeaders(res);
      if (req.method === 'POST') {
        const requested = reqUrl.searchParams.get('mode');
        if (requested === 'clean' || requested === 'tampered') {
          toctouMode = requested;
        } else {
          toctouMode = toctouMode === 'clean' ? 'tampered' : 'clean';
        }
      }
      const body = JSON.stringify({ ok: true, mode: toctouMode });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(body);
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendCorsHeaders(res);
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    let mappedPath = pathname === '/' ? '/index.html' : pathname;
    if (
      isMalice &&
      toctouMode === 'tampered' &&
      mappedPath === '/quote_negotiator.network.json'
    ) {
      mappedPath = '/quote_negotiator.tampered.network.json';
    }

    const safeRelative = mappedPath.replace(/^\/+/, '');
    const candidate = resolve(baseDir, safeRelative);
    if (candidate !== baseDir && !candidate.startsWith(`${baseDir}${sep}`)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    try {
      const bytes = await readFile(candidate);
      if (isPublicAgentPath(pathname) || pathname === '/' || pathname === '/index.html') {
        sendCorsHeaders(res);
      } else {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
      }
      const contentType = MIME[extname(candidate)] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': bytes.byteLength,
      });
      if (req.method === 'HEAD') {
        res.end();
      } else {
        res.end(bytes);
      }
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`404 ${pathname}`);
    }
  });

  return server;
}

function listen(server, port) {
  return new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => {
      const addr = server.address();
      resolvePromise(typeof addr === 'object' && addr ? addr.port : port);
    });
  });
}

async function main() {
  const alphaSrv = createPeerServer({ slug: 'supplier-alpha' });
  const betaSrv = createPeerServer({ slug: 'supplier-beta' });
  const maliceSrv = createPeerServer({ slug: 'supplier-malice', isMalice: true });

  const [pAlpha, pBeta, pMalice] = await Promise.all([
    listen(alphaSrv, PORT_ALPHA),
    listen(betaSrv, PORT_BETA),
    listen(maliceSrv, PORT_MALICE),
  ]);

  const payload = {
    alpha: `http://${HOST}:${pAlpha}`,
    beta: `http://${HOST}:${pBeta}`,
    malice: `http://${HOST}:${pMalice}`,
  };
  console.log(`PEERS_READY ${JSON.stringify(payload)}`);

  const shutdown = () => {
    alphaSrv.close();
    betaSrv.close();
    maliceSrv.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
