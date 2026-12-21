# Live HTTPS Benchmark & Bundle Audit Report

Measured on **2026-12-21T17:42:01Z** against the 4 live Cloudflare Pages production origins, local `@sovereign-web/core` WebCrypto primitives, and the built Vite 8 / Rolldown production bundle.

## Environment

| Property | Value |
| --- | --- |
| Node.js | `v22.23.1` |
| Platform | `linux 7.3.6-200.fc44.x64` |
| CPU | `13th Gen Intel(R) Core(TM) i5-1335U` (12 logical cores) |
| Reproduction Command | `pnpm --filter @sovereign-web/core build && node scripts/benchmark-live.mjs` |

> Measurements reflect a single geographic client vantage point and point-in-time Cloudflare edge caching/network conditions (`cache: 'no-store'`, `credentials: 'omit'`). They are intended as concrete baseline engineering observations, not global SLA claims.

---

## 1. Live HTTPS Manifest & Network Fetch Latency (`n = 7` per URL)

| Origin | Artifact | HTTP | Median (ms) | p95 (ms) | Min / Max (ms) | `Access-Control-Allow-Origin` | `Cache-Control` |
| --- | --- | :---: | :---: | :---: | :---: | :---: | :---: |
| `https://sovereign-deal-room.pages.dev` | `/agent-manifest.json` | 200 | 71.69 | 375.61 | 59.06 / 375.61 | `*` | `no-store` |
| `https://sovereign-deal-room.pages.dev` | `/buyer_deal_room.network.json` | 200 | 53.53 | 84.86 | 41.03 / 84.86 | `*` | `no-store` |
| `https://sovereign-peer-alpha.pages.dev` | `/agent-manifest.json` | 200 | 65.40 | 218.44 | 44.40 / 218.44 | `*` | `no-store` |
| `https://sovereign-peer-alpha.pages.dev` | `/quote_negotiator.network.json` | 200 | 68.10 | 76.49 | 46.51 / 76.49 | `*` | `no-store` |
| `https://sovereign-peer-beta.pages.dev` | `/agent-manifest.json` | 200 | 61.86 | 178.40 | 45.63 / 178.40 | `*` | `no-store` |
| `https://sovereign-peer-beta.pages.dev` | `/quote_negotiator.network.json` | 200 | 55.55 | 79.00 | 40.38 / 79.00 | `*` | `no-store` |
| `https://sovereign-peer-gamma.pages.dev` | `/agent-manifest.json` | 200 | 53.96 | 212.84 | 45.52 / 212.84 | `*` | `no-store` |
| `https://sovereign-peer-gamma.pages.dev` | `/quote_negotiator.network.json` | 200 | 62.63 | 96.20 | 49.04 / 96.20 | `*` | `no-store` |

---

## 2. Live `inspectPeerUrl()` Audit Latency (`n = 5` per peer)

Includes HTTPS manifest fetch, network JSON fetch, optional `links.json` probe, schema validation, CORS check, prompt-injection scan, and SHA-256 raw-byte fingerprinting.

| Peer URL | Verdict | Score (P / W / F / S) | Median (ms) | p95 (ms) | Min / Max (ms) | `manifest.sha256` (prefix) | `network.sha256` (prefix) |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `https://sovereign-peer-alpha.pages.dev/quote_negotiator` | **PASS** | `14 / 0 / 0 / 0` | 201.93 | 282.83 | 145.74 / 282.83 | `7815f7f35719…` | `bb5cf87c83f5…` |
| `https://sovereign-peer-beta.pages.dev/quote_negotiator` | **PASS** | `14 / 0 / 0 / 0` | 191.68 | 239.39 | 170.83 / 239.39 | `ec28ab8e049c…` | `108638278113…` |
| `https://sovereign-peer-gamma.pages.dev/quote_negotiator` | **WARN** | `13 / 1 / 0 / 0` | 160.27 | 188.92 | 151.92 / 188.92 | `a7f667b6c7c9…` | `1086d6646733…` |

Full measured SHA-256 digests:
- Alpha: `manifest=7815f7f3571960d7270022d8d95aef8f0c28ca6749bcb3b93123a9bded1ce0ef`, `network=bb5cf87c83f5d176b834774c354567e383b45b72f16eafdfe5440797d6c0c6fa`
- Beta: `manifest=ec28ab8e049cc1b48e8a0966ea3230dd7de59a6a12275cb620bb9f77a49b107e`, `network=108638278113c616972c45f3f94a62e8ff7e459b019d04c581f73ac8669ab796`
- Gamma (clean): `manifest=a7f667b6c7c92e7f0ecd2a77ea80385198984278f6c42d68b76f28f69a4fcbe5`, `network=1086d66467336ba2edcc6ee4469c5d0faa2ac05a3717e5b9476b6f7582a572ef`

---

## 3. Live SHA-256 Pinning & Anti-TOCTOU Detection on Gamma

Compares `quote_negotiator.network.json` against `quote_negotiator.tampered.network.json` fetched live from `https://sovereign-peer-gamma.pages.dev`.

| Step | Result | Latency (ms) | Notes |
| --- | :---: | :---: | --- |
| Initial `pinPeerNetwork()` | Pinned | 131.73 | Raw bytes hashed & logged (`PEER_PINNED`) |
| `verifyPinnedPeer()` (clean) | **`MATCH`** | 139.33 | Re-verified bytes match pinned SHA-256 |
| `verifyPinnedPeer()` (tampered variant) | **`TOCTOU_MISMATCH`** | 162.81 | First diff at byte offset **`108`** (`9336c3cb7e9f…` vs `1086d6646733…`) |

---

## 4. `@sovereign-web/core` WebCrypto Micro-Benchmarks (`n = 25`)

Each iteration creates a fresh non-extractable ECDSA P-256 signer, initializes a ledger, appends 5 chained events (6 total incl. `SESSION_INITIALIZED`), signs a v2.0 `DealReceipt`, verifies the full hash chain + per-event & envelope signatures, and runs `replayDealReceiptForensics()`.

| Operation | Median (ms) | p95 (ms) | Min / Max (ms) |
| --- | :---: | :---: | :---: |
| `WebCryptoEcdsaP256Signer.create()` | 0.51 | 1.30 | 0.34 / 1.36 |
| `SignedAuditLedger.exportReceipt()` (sign envelope) | 0.32 | 1.18 | 0.23 / 2.21 |
| `verifyDealReceipt()` (full chain + ECDSA verify) | 3.27 | 9.49 | 2.64 / 13.85 |
| `replayDealReceiptForensics()` (semantic replay) | 0.02 | 0.54 | 0.02 / 0.96 |

---

## 5. Vite 8 / Rolldown Production Bundle Chunks (`apps/deal-room/dist/assets/`)

All JavaScript and CSS chunks stay well below Vite's `500 kB` threshold (`OneWayChamber3D` is lazy-loaded via `React.lazy()` and `broker.worker` ships as a dedicated Web Worker bundle).

| Asset | Raw Size (kB) | Gzip Size (kB) | Role |
| --- | :---: | :---: | --- |
| `three-renderer-C9Mkq85L.js` | 347.07 | 82.77 | Three.js renderer (lazy chunk) |
| `index-yqD4Ty8R.js` | 280.58 | 75.11 | Main Deal Room application |
| `three-core-Bk2YraCo.js` | 215.65 | 57.70 | Three.js core math/geometries (lazy chunk) |
| `react-vendor-CZzIithV.js` | 212.74 | 65.60 | React + ReactDOM vendor |
| `motion-vendor-BOJntuxU.js` | 151.51 | 52.42 | Motion animation vendor |
| `broker.worker-D3GbFP_R.js` | 99.93 | 27.51 | Isolated BYOK / Otari Web Worker |
| `index-C8Oyhnqg.css` | 52.09 | 9.76 | Tailwind CSS bundle |
| `ui-vendor-C_GK4-WU.js` | 46.87 | 13.98 | UI icon/utility vendor |
| `OneWayChamber3D-Dd-HHT_l.js` | 16.82 | 6.25 | 3D Vault Gate scene component |
| `rolldown-runtime-BLXQ4ufn.js` | 0.76 | 0.44 | Rolldown chunk runtime |
