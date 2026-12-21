#!/usr/bin/env node
/**
 * Sovereign Deal Room — Live HTTPS Benchmark & Bundle Audit
 *
 * Benchmarks the 4 live Cloudflare Pages HTTPS origins, runs inspectPeerUrl()
 * and live SHA-256 pinning + anti-TOCTOU detection on Gamma, measures local
 * @sovereign-web/core crypto micro-benchmarks, and reads exact Vite bundle sizes.
 *
 * Usage:
 *   pnpm --filter @sovereign-web/core build && node scripts/benchmark-live.mjs
 */

import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { performance } from 'node:perf_hooks';
import os from 'node:os';
import process from 'node:process';

import {
  SignedAuditLedger,
  WebCryptoEcdsaP256Signer,
  inspectPeerUrl,
  pinPeerNetwork,
  replayDealReceiptForensics,
  verifyDealReceipt,
  verifyPinnedPeer,
} from '../packages/core/dist/index.js';

const ORIGINS = [
  { id: 'deal-room', url: 'https://sovereign-deal-room.pages.dev', networkPath: '/buyer_deal_room.network.json' },
  { id: 'peer-alpha', url: 'https://sovereign-peer-alpha.pages.dev', networkPath: '/quote_negotiator.network.json' },
  { id: 'peer-beta', url: 'https://sovereign-peer-beta.pages.dev', networkPath: '/quote_negotiator.network.json' },
  { id: 'peer-gamma', url: 'https://sovereign-peer-gamma.pages.dev', networkPath: '/quote_negotiator.network.json' },
];

const FETCH_ITERATIONS = 7;
const INSPECT_ITERATIONS = 5;
const CRYPTO_ITERATIONS = 25;

function percentile(samples, p) {
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

function stats(samples) {
  const med = percentile(samples, 50);
  const p95 = percentile(samples, 95);
  return {
    min: Number(Math.min(...samples).toFixed(2)),
    median: Number(med.toFixed(2)),
    p95: Number(p95.toFixed(2)),
    max: Number(Math.max(...samples).toFixed(2)),
    n: samples.length,
  };
}

async function benchFetch(url) {
  const samples = [];
  let headersInfo = {};
  for (let i = 0; i < FETCH_ITERATIONS; i++) {
    const t0 = performance.now();
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'omit',
      cache: 'no-store',
    });
    await res.arrayBuffer();
    const dt = performance.now() - t0;
    samples.push(dt);
    if (i === 0) {
      headersInfo = {
        status: res.status,
        acao: res.headers.get('access-control-allow-origin') ?? '(missing)',
        cacheControl: res.headers.get('cache-control') ?? '(missing)',
        contentType: res.headers.get('content-type') ?? '(missing)',
      };
    }
  }
  return { ...stats(samples), ...headersInfo };
}

async function main() {
  const runAt = new Date().toISOString();
  const report = {
    runAt,
    environment: {
      node: process.version,
      platform: `${os.platform()} ${os.release()} ${os.arch()}`,
      cpus: os.cpus().length,
      cpuModel: os.cpus()[0]?.model ?? 'unknown',
    },
    origins: [],
    inspector: [],
    gammaToctou: null,
    crypto: {},
    bundleChunks: [],
  };

  console.log('1) Benchmarking live HTTPS manifest + network fetches...');
  for (const origin of ORIGINS) {
    const manifestUrl = `${origin.url}/agent-manifest.json`;
    const networkUrl = `${origin.url}${origin.networkPath}`;
    const manifest = await benchFetch(manifestUrl);
    const network = await benchFetch(networkUrl);
    report.origins.push({ id: origin.id, url: origin.url, manifest, network });
    console.log(
      `   ${origin.id}: manifest med=${manifest.median}ms p95=${manifest.p95}ms (ACAO=${manifest.acao}) | network med=${network.median}ms p95=${network.p95}ms`,
    );
  }

  console.log('2) Benchmarking live inspectPeerUrl() across Alpha, Beta, Gamma...');
  for (const peer of ORIGINS.slice(1)) {
    const targetUrl = `${peer.url}/quote_negotiator`;
    const samples = [];
    let lastReport = null;
    for (let i = 0; i < INSPECT_ITERATIONS; i++) {
      const t0 = performance.now();
      lastReport = await inspectPeerUrl({
        targetUrl,
        callerOrigin: 'https://sovereign-deal-room.pages.dev',
      });
      samples.push(performance.now() - t0);
    }
    report.inspector.push({
      id: peer.id,
      targetUrl,
      overallStatus: lastReport.overallStatus,
      score: lastReport.score,
      manifestSha256: lastReport.manifestSha256,
      networkSha256: lastReport.networkSha256,
      ...stats(samples),
    });
    console.log(
      `   ${peer.id}: ${lastReport.overallStatus} (P=${lastReport.score.pass} W=${lastReport.score.warn} F=${lastReport.score.fail}) med=${stats(samples).median}ms p95=${stats(samples).p95}ms`,
    );
  }

  console.log('3) Benchmarking live SHA-256 pinning + anti-TOCTOU detection on Gamma...');
  const mandateTerms = {
    itemDescription: 'Live TOCTOU Benchmark',
    quantity: 100,
    currency: 'USD',
    maxDeliveryDays: 7,
    requiredTerms: ['FOB_DESTINATION', 'NET_30'],
  };
  const ledger = await SignedAuditLedger.create({ mandateTerms });
  const gammaUrl = 'https://sovereign-peer-gamma.pages.dev/quote_negotiator';

  const pinT0 = performance.now();
  const pinnedGamma = await pinPeerNetwork({
    peerNetworkUrl: gammaUrl,
    approvedByUser: true,
    ledger,
  });
  const pinMs = Number((performance.now() - pinT0).toFixed(2));

  const cleanCheckT0 = performance.now();
  const cleanCheck = await verifyPinnedPeer({ pinned: pinnedGamma, ledger });
  const cleanCheckMs = Number((performance.now() - cleanCheckT0).toFixed(2));

  const tamperedCheckT0 = performance.now();
  const tamperedCheck = await verifyPinnedPeer({
    pinned: pinnedGamma,
    ledger,
    fetchImpl: async (input, init) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      const target = urlStr.endsWith('/quote_negotiator.network.json')
        ? urlStr.replace(/\.network\.json$/, '.tampered.network.json')
        : urlStr;
      return fetch(target, { ...init, cache: 'no-store' });
    },
  });
  const tamperedCheckMs = Number((performance.now() - tamperedCheckT0).toFixed(2));

  report.gammaToctou = {
    pinMs,
    cleanCheckStatus: cleanCheck.status,
    cleanCheckMs,
    tamperedCheckStatus: tamperedCheck.status,
    tamperedCheckMs,
    pinnedNetworkSha256: pinnedGamma.networkSha256,
    tamperedNetworkSha256:
      tamperedCheck.status === 'TOCTOU_MISMATCH' ? tamperedCheck.diffs[0]?.actualSha256 : null,
    firstDiffOffset:
      tamperedCheck.status === 'TOCTOU_MISMATCH' ? tamperedCheck.diffs[0]?.firstDiffOffset : null,
  };
  console.log(
    `   Gamma pin=${pinMs}ms | clean=${cleanCheck.status} (${cleanCheckMs}ms) | tampered=${tamperedCheck.status} (${tamperedCheckMs}ms, offset=${report.gammaToctou.firstDiffOffset})`,
  );

  console.log('4) Running @sovereign-web/core crypto micro-benchmarks...');
  const keygenSamples = [];
  const signSamples = [];
  const verifySamples = [];
  const replaySamples = [];

  for (let i = 0; i < CRYPTO_ITERATIONS; i++) {
    const kg0 = performance.now();
    const signer = await WebCryptoEcdsaP256Signer.create();
    keygenSamples.push(performance.now() - kg0);

    const benchLedger = await SignedAuditLedger.create({
      mandateTerms,
      primarySigner: signer,
    });
    for (let e = 0; e < 5; e++) {
      await benchLedger.append({
        type: 'PEER_REVERIFIED',
        origin: 'https://sovereign-peer-beta.pages.dev',
        payload: { iter: i, step: e },
      });
    }

    const s0 = performance.now();
    const receipt = await benchLedger.exportReceipt({
      finalState: 'VERIFIED_COMMITTED',
      winnerOrigin: 'https://sovereign-peer-beta.pages.dev',
    });
    signSamples.push(performance.now() - s0);

    const v0 = performance.now();
    const vr = await verifyDealReceipt(receipt);
    verifySamples.push(performance.now() - v0);
    if (!vr.valid) throw new Error(`verifyDealReceipt failed: ${vr.reason}`);

    const r0 = performance.now();
    const fr = replayDealReceiptForensics(receipt);
    replaySamples.push(performance.now() - r0);
    if (!fr.passed) throw new Error('replayDealReceiptForensics failed');
  }

  report.crypto = {
    keygen: stats(keygenSamples),
    exportReceiptSign: stats(signSamples),
    verifyDealReceipt: stats(verifySamples),
    replayDealReceiptForensics: stats(replaySamples),
  };
  console.log(
    `   keygen med=${report.crypto.keygen.median}ms | sign med=${report.crypto.exportReceiptSign.median}ms | verify med=${report.crypto.verifyDealReceipt.median}ms | replay med=${report.crypto.replayDealReceiptForensics.median}ms`,
  );

  console.log('5) Measuring Vite production bundle chunk sizes...');
  const assetsDir = resolve('apps/deal-room/dist/assets');
  const files = (await readdir(assetsDir)).sort();
  for (const file of files) {
    if (!file.endsWith('.js') && !file.endsWith('.css')) continue;
    const raw = await readFile(join(assetsDir, file));
    const gz = gzipSync(raw);
    report.bundleChunks.push({
      file,
      rawBytes: raw.byteLength,
      rawKb: Number((raw.byteLength / 1024).toFixed(2)),
      gzipBytes: gz.byteLength,
      gzipKb: Number((gz.byteLength / 1024).toFixed(2)),
    });
  }
  report.bundleChunks.sort((a, b) => b.rawBytes - a.rawBytes);
  for (const c of report.bundleChunks) {
    console.log(`   ${c.file}: ${c.rawKb} kB raw (${c.gzipKb} kB gzip)`);
  }

  const outJsonPath = process.env.BENCHMARK_JSON_OUT;
  if (outJsonPath) {
    const { writeFile } = await import('node:fs/promises');
    await writeFile(outJsonPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  } else {
    console.log('\n--- JSON_RESULT_START ---');
    console.log(JSON.stringify(report, null, 2));
    console.log('--- JSON_RESULT_END ---');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
