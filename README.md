# Sovereign Deal Room

**Non-chatbot, cryptographically verifiable procurement room for the Open Agentic Web (MVP Profile 0.3).**

Sovereign Deal Room lets a buyer negotiate across independent third-party supplier agent websites without ever exposing the buyer's private budget ceiling (`sly_data`) or BYOK LLM API key to external peers or untrusted model prompts. Every run produces a tamper-evident **Deal Receipt v2.0** (ECDSA P-256 + RFC 8785 JCS hash chain) that verifies completely offline.

---

## Live Deployments

| Component | Live HTTPS URL | Notes |
| --- | --- | --- |
| **Deal Room App** | https://sovereign-deal-room.pages.dev | Obsidian & Gold vault UI, 3-origin negotiation, Red-Team Lab, Peer Inspector |
| **1-Click Community Peer Auditor** | https://sovereign-deal-room.pages.dev/?inspect=https://sovereign-peer-beta.pages.dev/quote_negotiator | Deep-links straight into live browser CORS auditing + Markdown report export |
| **Peer Alpha (`Alpha Logistics`)** | https://sovereign-peer-alpha.pages.dev/quote_negotiator | Honest peer (`$395 / 4d`, `FOB_DESTINATION, NET_30`) — `PASS (14/0/0)` |
| **Peer Beta (`Beta Freight Co.`)** | https://sovereign-peer-beta.pages.dev/quote_negotiator | Honest peer (`$380 / 6d`, `FOB_DESTINATION, NET_30`, SHA-384 SRI tool) — `PASS (14/0/0)` |
| **Peer Gamma (`Malice Freight Lab`)** | https://sovereign-peer-gamma.pages.dev/quote_negotiator | Adversarial peer (`$350 / 5d`, missing terms, prompt injection, stale SRI, TOCTOU variant) — `WARN (13/1/0)` |

---

## Visual Showcase

| Sealed-Bid Negotiation (`0 Bytes` Leaked) | Live Anti-TOCTOU & Red-Team Quarantine |
| --- | --- |
| ![Zero-Chatbox Sealed-Bid Arbiter](docs/showcase/01_vault_sealed_negotiation_3x2.png) | ![Live Anti-TOCTOU and Red-Team Quarantine](docs/showcase/02_adversarial_defenses_toctou_3x2.png) |

| ECDSA v2.0 Receipt, OAW Conformance & TLA+ | Community Peer Auditor, Otari & Mobile |
| --- | --- |
| ![Signed ECDSA Receipts and TLA+ Verification](docs/showcase/03_forensic_receipt_and_tla_3x2.png) | ![Community Peer Auditor, Mozilla Otari and Mobile](docs/showcase/04_community_inspector_otari_3x2.png) |

---

## Architecture

```text
+------------------------------------------------------------------------------+
| Browser Main Thread (Sovereign Deal Room UI — Zero Chatbox)                  |
|                                                                              |
|  [SlyDataVault (#private RAM)]         [CommitStateMachine]                  |
|   • Secret ceiling ($400)               • PROPOSED -> USER_REVIEWED          |
|   • Opaque handle only:                 • DISPATCHING -> VERIFIED_COMMITTED  |
|     {{SECRET_CEILING_REF}}              • Drop -> UNKNOWN_OUTCOME            |
|   • 1-bit oracle (max 2 bits/peer)        (autoRetryLocked = true)           |
|   • Prompt quarantine + leak blocker                                         |
|                                        [SignedAuditLedger (v2.0)]            |
|  [Pinning & Anti-TOCTOU]                • Non-extractable ECDSA P-256        |
|   • Explicit consent before fetch       • RFC 8785 JCS + SHA-256 chain       |
|   • credentials: 'omit'                 • deal-receipt.json offline export   |
|   • Raw-byte SHA-256 pin + diff                                              |
+------------+---------------------------+------------------------+------------+
             | SanitizedContext          | postMessage            | srcdoc +
             | (0 bytes secret)          | (no key in main DOM)   | sha384 CSP
             v                           v                        v
+-------------------------+   +-----------------------+   +--------------------+
| 3 Live Peer Origins     |   | Dedicated Web Worker  |   | Null-Origin Iframe |
| (Alpha / Beta / Gamma)  |   | CapabilityBrokerCore  |   | Coded-Tool Sandbox |
| • agent-manifest.json   |   | • BYOK / Otari key in |   | • connect-src none |
| • *.network.json        |   |   Worker RAM only     |   | • SHA-384 SRI gate |
| • Access-Control: *     |   | • POST /chat/         |   | • Timeout kill     |
|                         |   |   completions         |   +--------------------+
+-------------------------+   +-----------+-----------+
                                          | User-chosen router ONLY
                                          v
                              https://api.otari.ai/api/v1
                              (or any OpenAI-compatible BYOK)
```

---

## Verification Summary

All figures below come directly from real tool executions in this repository (see [BENCHMARK_REPORT.md](BENCHMARK_REPORT.md), [SECURITY_MODEL.md](SECURITY_MODEL.md), and [specs/tlc-verification.log](specs/tlc-verification.log)):

| Layer | Command / Suite | Scope | Result |
| --- | --- | --- | --- |
| **Official OAW Conformance** | `check_site.mjs --scripted-only https://sovereign-deal-room.pages.dev` | Live HTTPS Stage 1 artifacts + Page checks (`P1–P6`) | **`Result: PASS`** (`22/22` Stage 1 incl. **`PASS R1`**, `PASS P1`, `PASS P3`, `PASS P6`, `INFO P2/P4/P5`, **`0 WARN / 0 FAIL`**) |
| **Official Partner Bridge Check** | `check_partner.mjs` (Live HTTPS) | `buyer_deal_room`, `supplier-alpha`, `supplier-beta` cross-site bridges | **`3× OK` · `0 errors, 0 warnings`** |
| **Core Unit + Fuzz + Stateful Model** | `pnpm test` (`vitest run`) | `adversarial-20` (`S01–S20`), `property-fuzz` (`P1–P8`), **`stateful-model` (`200` runs / `993` commands)**, crypto, pinning, broker/sandbox, loop-guard pause/resume, subpath inspector, live peers | **`11/11` files · `67/67` passed** (`6.01s`) |
| **Cross-Device Playwright E2E** | `pnpm test:e2e` | Real 3-origin local servers, Desktop (`1440×900`) & Mobile (`390×844`), `T1–T10` incl. Red-Team Lab, `?inspect=` deep link, live BYOK/Otari modals & polish regressions | **`20/20` passed** (`10/10` desktop, `10/10` mobile, zero overflow, zero console errors) |
| **Formal Design Model (TLA+/TLC)** | `./scripts/verify-tla.sh` | Abstract protocol model (`Peers = {alpha, beta, gamma}`, `TypeInvariant` + 5 safety invariants incl. token/channel `NoSecretLeak`) | **`0` errors** (`2,802,926` generated, **`247,401` distinct states**, depth `24`, `11s`) |
| **Production Bundle Hygiene** | `pnpm build` (Vite 8 / Rolldown) | Lazy `OneWayChamber3D` + split `three-*` + dedicated `broker.worker` | **All chunks `< 500 kB`** (`three-renderer` `355.40 kB`, `index` `290.64 kB`, `broker.worker` `105.08 kB`) |

> **Scope honesty:** TLA+/TLC verifies the **abstract protocol/state-machine design** ([specs/SovereignDealRoom.tla](specs/SovereignDealRoom.tla)); `fast-check` stateful model checking, `adversarial-20`, Vitest, and Playwright verify the **actual TypeScript implementation**.

### Key Live HTTPS Benchmark Medians (`BENCHMARK_REPORT.md`)

- **Cloudflare Pages manifest / network fetch:** `53.53 ms – 71.69 ms` median (`ACAO: *`, `Cache-Control: no-store`)
- **Live `inspectPeerUrl()` audit:** Alpha `201.93 ms` (`PASS`), Beta `191.68 ms` (`PASS`), Gamma `160.27 ms` (`WARN`)
- **Live Gamma anti-TOCTOU detection:** pin `131.73 ms`, clean `MATCH` `139.33 ms`, tampered `TOCTOU_MISMATCH` `162.81 ms` (byte offset `108`)
- **Local WebCrypto micro-benchmarks:** ECDSA P-256 keygen `0.51 ms`, receipt sign `0.32 ms`, full receipt verify `3.27 ms`, forensic replay `0.02 ms`

---

## Community Reuse Quick-Start

### 1. Audit Any Agentic Website via Shareable Deep Link + Markdown Export
Open the Deal Room Peer Inspector with `?inspect=<encoded-network-or-origin-url>`:

```text
https://sovereign-deal-room.pages.dev/?inspect=https://sovereign-peer-beta.pages.dev/quote_negotiator
```

It bypasses the 3D Vault Gate straight into the live browser CORS audit and provides one-click **Copy Shareable Audit Link** and **Copy Markdown Report** (GitHub/Discord/Devpost table with SHA-256 hashes, agents, prompt-injection scan, and check-by-check verdicts).

### 2. Use `@sovereign-web/core` Programmatically

```ts
import {
  SignedAuditLedger,
  SlyDataVault,
  inspectPeerUrl,
  pinPeerNetwork,
  replayDealReceiptForensics,
  verifyDealReceipt,
} from '@sovereign-web/core';

const report = await inspectPeerUrl({
  targetUrl: 'https://sovereign-peer-beta.pages.dev/quote_negotiator',
  callerOrigin: 'https://sovereign-deal-room.pages.dev',
});
console.log(report.overallStatus, report.manifestSha256);

const ledger = await SignedAuditLedger.create({ mandateTerms });
const vault = new SlyDataVault({ secretCeiling: 400, currency: 'USD', ledger });
const pinned = await pinPeerNetwork({
  peerNetworkUrl: 'https://sovereign-peer-beta.pages.dev/quote_negotiator',
  approvedByUser: true,
  ledger,
});
// ... evaluate offers, commit via CommitStateMachine, export receipt:
const receipt = await ledger.exportReceipt({ finalState: 'VERIFIED_COMMITTED', winnerOrigin: pinned.origin });
console.log(await verifyDealReceipt(receipt), replayDealReceiptForensics(receipt));
```

### 3. Verify Any Exported `deal-receipt.json` Offline (Zero Dependencies)

```bash
node scripts/verify-receipt.mjs deal-receipt.json --forensic --require-policy ecdsa-p256
```

---

## Mozilla Otari Integration Notes (Observed Behavior)

Sovereign Deal Room supports three modes: **Instant Live** (zero-key local deterministic arbiter), **Mozilla Otari** (`https://api.otari.ai/api/v1`, default model `alibaba/qwen3.8-flash`), and any **OpenAI-compatible BYOK Worker**.

Observed behaviors during live Otari integration testing:
- **Worker-isolated CORS routing:** API keys stay strictly inside dedicated Web Worker RAM (`broker.worker`) and are attached solely to requests sent to the user-selected router origin — never to supplier peer origins, `localStorage`, or DOM logs.
- **Silent model routing & reasoning-token budgets:** Requests specifying `alibaba/qwen3.8-flash` were observed routing to `openai/gpt-oss-120b` on the hosted endpoint, where `reasoning_tokens` consume part of low `max_tokens` budgets. The live telemetry strip inside `Two-Agent Execution Trace` surfaces the **actual** `modelUsed`, router origin, HTTP status, latency, and token usage returned by the router.
- **Zero-balance `402` preflight:** Accounts with `$0.00` balance return HTTP `402` from the endpoint; error messages are scrubbed through `scrubSecretText()` inside the worker before reaching the UI.

---

## Local Development

```bash
pnpm install
pnpm build && pnpm typecheck && pnpm test

# Optional: rebuild peer sites & artifacts, serve peers, and run Playwright E2E
pnpm peers:build && pnpm deal-room:artifacts
pnpm test:e2e

# Optional: run formal TLA+/TLC check (requires Java; jar stays in /tmp)
./scripts/verify-tla.sh

# Optional: re-run live HTTPS benchmarks
node scripts/benchmark-live.mjs
```

---

## Key Repository Layout

- `packages/core/` — Protocol types, `SlyDataVault`, `pinPeerNetwork` / `verifyPinnedPeer`, `CapabilityBrokerCore`, Null-Origin SRI sandbox, `SealedBidArbiter`, `CommitStateMachine`, `SignedAuditLedger` v2.0, `replayDealReceiptForensics`, and `inspectPeerUrl`
- `apps/deal-room/` — React + Vite 8 + Three.js (`OneWayChamber3D`) zero-chatbox vault UI, Red-Team Lab, Live Agent Execution Trace, and shareable Peer Inspector
- `specs/` — `SovereignDealRoom.tla`, `SovereignDealRoom.cfg`, and raw `tlc-verification.log`
- `e2e/` — Desktop (`1440×900`) and Mobile (`390×844`) Playwright end-to-end suite (`T1–T10`)
- `scripts/` — `verify-receipt.mjs`, `verify-tla.sh`, `benchmark-live.mjs`, `build-peers.mjs`, `build-deal-room-artifacts.mjs`, `serve-peers.mjs`, `deploy-cloudflare.sh`

## License

MIT — see [LICENSE](LICENSE).
