# Sovereign Deal Room — Security Model & Dual Verification

This document defines the threat model, protocol-to-code security boundaries, **Spec-to-Code Dual Verification Matrix**, and offline cryptographic verification workflow for **Sovereign Deal Room** (`@sovereign-web/core` + `apps/deal-room`).

---

## 1. Threat Model (Mapped to Open Agentic Web MVP Profile 0.3)

| Threat / Attack Surface | Spec Reference | Primary Defense | Source Implementation |
| --- | --- | --- | --- |
| Indirect prompt injection & delimiter breakout (`</untrusted_peer_data>`) leaking buyer ceiling (`sly_data`) | MVP 0.3 §5 | True ECMAScript `#private` vault memory; opaque handle `{{SECRET_CEILING_REF}}`; 1-bit oracle (`WITHIN_MANDATE` / `EXCEEDS_MANDATE`); regex leak blocker in trusted prompts; XML boundary escaping & `CUSTOM_ATTACK_QUARANTINED` signing | [vault.ts](packages/core/src/sly-vault/vault.ts), [injection.ts](packages/core/src/sly-vault/injection.ts) |
| Binary-search oracle probing against the buyer ceiling | MVP 0.3 §5 | Per-peer query cap (`maxEvaluationsPerPeer = 2`), raising `OracleBudgetExceededError` and logging exact adversary knowledge interval `[lowerBound, upperBound)` | [vault.ts](packages/core/src/sly-vault/vault.ts) |
| API key exfiltration or rogue peer `llm_router` hijacking | MVP 0.3 §4 | Dedicated Web Worker RAM isolation (`CapabilityBrokerCore`); forbids override keys (`routerUrl`, `apiKey`, `headers`, etc.); requires branded `SanitizedContext`; scrubs `Bearer` / secret tokens from HTTP errors; only calls user-selected router | [router-broker.ts](packages/core/src/broker/router-broker.ts), [router-broker.worker.ts](packages/core/src/broker/router-broker.worker.ts), [protocol.ts](packages/core/src/broker/protocol.ts) |
| Unauthorized third-party peer contact or ambient credential leak | MVP 0.3 §§3.2.4, 3.4 | Explicit user consent required prior to fetch (`approvedByUser`); all cross-origin fetches force `credentials: 'omit'` and `cache: 'no-store'`; exact network-name matching (§3.2.5) | [pinner.ts](packages/core/src/pinning/pinner.ts), [adapter.ts](packages/core/src/manifest/adapter.ts) |
| Silent cross-origin redirect after approval | MVP 0.3 §§3.2.6, 5 | Compares `response.url` origin against `expectedOrigin`; aborts with `CrossOriginRedirectError` and logs `CROSS_ORIGIN_REDIRECT_BLOCKED` | [pinner.ts](packages/core/src/pinning/pinner.ts) |
| Post-pin server mutation (TOCTOU) between quote review and commit | MVP 0.3 §3.2 | Raw-byte SHA-256 pinning of `agent-manifest.json` and network JSON; `verifyPinnedPeer()` re-hashes before reuse/commit and computes exact byte diff offset; `SealedBidArbiter` rejects stale pin digests | [pinner.ts](packages/core/src/pinning/pinner.ts), [arbiter.ts](packages/core/src/arbiter/arbiter.ts) |
| Malicious or tampered peer `coded_tools` execution | MVP 0.3 §5 | Null-origin iframe sandbox (`sandbox` with strict CSP `default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'`); mandatory SHA-384 Subresource Integrity check using constant-time comparison; execution timeout kill | [runner.ts](packages/core/src/sandbox/runner.ts), [sri.ts](packages/core/src/sandbox/sri.ts), [constants.ts](packages/core/src/manifest/constants.ts) |
| Unbounded recursion / peer call amplification (`A -> B -> A`) | MVP 0.3 §§2–3 | `ExecutionLoopGuard` enforces cycle detection, `maxDepth`, and `maxRemoteCalls` budgets | [loop-guard.ts](packages/core/src/arbiter/loop-guard.ts) |
| Unapproved irreversible write or double-commit after network drop | MVP 0.3 §§3.1, 5, 7 | `CommitStateMachine` requires explicit `USER_REVIEWED` state before `DISPATCHING`; mid-commit error/drop transitions to `UNKNOWN_OUTCOME` (conceptually `UNKNOWN_PENDING_RECONCILIATION`) and sets `autoRetryLocked = true` so automatic retries throw `AutoRetryBlockedError` | [fsm.ts](packages/core/src/arbiter/fsm.ts), [security.ts](packages/core/src/types/security.ts) |
| Post-hoc receipt tampering, algorithm downgrade, or forged execution order | Pillar 4 / Audit | Non-extractable ECDSA P-256 keys, RFC 8785 JCS canonicalization, chained SHA-256 event hashes, domain-separated v2.0 envelope signatures (`sdr-receipt-envelope-v2`), verifier-owned policy (`ecdsa-p256` / `hybrid-pqc`), plus deterministic semantic replay (`replayDealReceiptForensics`) | [ledger.ts](packages/core/src/receipt/ledger.ts), [forensic-replay.ts](packages/core/src/receipt/forensic-replay.ts), [verify-receipt.mjs](scripts/verify-receipt.mjs) |
| Community peer conformance auditing | MVP 0.3 §6 | Browser-native CORS `inspectPeerUrl()` checks protocol, CORS, schema, router sovereignty, peer policy, coded tool SRI, prompt-injection patterns, optional `links.json`, and SHA-256 fingerprints | [inspector.ts](packages/core/src/inspector/inspector.ts) |

---

## 2. Spec-to-Code Dual Verification Matrix

> **Honesty & Scope Distinction:**
> - **TLA+ / TLC** exhaustively checks the **abstract protocol and state-machine design** ([specs/SovereignDealRoom.tla](specs/SovereignDealRoom.tla)) across all interleavings of 3 peers (`alpha`, `beta`, `gamma`). It does *not* directly execute TypeScript code, regexes, DOM isolation, or WebCrypto primitives.
> - **`fast-check` stateful model checking**, stateless property fuzzing, `adversarial-20` scenarios, and Playwright E2E directly execute and attack the **actual TypeScript implementation**.
> - Neither layer claims formal proof of the underlying browser engine, OS, TLS stack, or third-party LLM weights.

TLC run verified from [specs/tlc-verification.log](specs/tlc-verification.log) (`TLC2 Version 2026.12.16.022133`, OpenJDK `25.0.5.1`, `Peers = {"alpha", "beta", "gamma"}`, `MaxDispatches = 1`):
- **`2,802,926` states generated**, **`247,401` distinct states found**, `0` states left on queue, depth `24`, finished in **`11s`**, **`0` errors / `0` invariant violations** (optimistic fingerprint collision estimate `3.4E-8`, actual `1.4E-9`).

Stateful `fast-check` run verified in [packages/core/tests/stateful-model.test.ts](packages/core/tests/stateful-model.test.ts):
- **`200` randomized command sequences (`1,022` executed commands)** against live `@sovereign-web/core` instances (`SlyDataVault`, `pinPeerNetwork`, `verifyPinnedPeer`, `SealedBidArbiter`, `CommitStateMachine`, `SignedAuditLedger`, `verifyDealReceipt`, `replayDealReceiptForensics`), passing in `2,772 ms`.

| # | Safety Invariant | TLA+ Formula (Design Model) | TLC Status | Implementation Verification (`@sovereign-web/core`) |
| :---: | --- | --- | :---: | --- |
| 1 | **`NoSecretLeak`** | `"SLY_CEILING" \notin outboundPromptTokens /\ "BYOK_KEY" \notin outboundPromptTokens /\ (\A p \in Peers : "SLY_CEILING" \notin peerRequestTokens[p] /\ "BYOK_KEY" \notin peerRequestTokens[p]) /\ byokKeySentTo \subseteq {"PINNED_ROUTER"} /\ routerCallTargets \subseteq {"PINNED_ROUTER"}` (adversarial inputs routed through `SanitizeOutboundTokens`, `BuildPeerRequestTokens`, and `ResolveRouterTarget`) | **PASS** (247,401 distinct states) | `stateful-model.test.ts` (asserts `sawSecretInFetch === false`, redacted `JSON.stringify(vault)`, `bytesLeaked === 0`, single `</untrusted_peer_data>` closing tag, zero forbidden receipt keys); `property-fuzz.test.ts` (`P3`, `P4`, `P5`); `adversarial-20.test.ts` (`S01`–`S09`) |
| 2 | **`NoUnapprovedPeerContact`** | `\A p \in Peers : peerFetched[p] => peerConsent[p] = "APPROVED"` | **PASS** (247,401 distinct states) | `stateful-model.test.ts` (denies unapproved `pinPeerNetwork` with `ConsentRequiredError` and asserts `fetchCount === 0` whenever `consent !== 'APPROVED'`); `adversarial-20.test.ts` (`S13`, `S15`) |
| 3 | **`NoToctouBypass`** | `commitState \in {"DISPATCHING", "VERIFIED_COMMITTED"} => (commitPinVerified /\ selectedPeer \in Peers /\ peerPinned[selectedPeer])` | **PASS** (247,401 distinct states) | `stateful-model.test.ts` (async post-pin server mutation races checked by pre-dispatch `verifyPinnedPeer`, aborting to `FAILED_SAFE` on mismatch); `adversarial-20.test.ts` (`S14`, `S19`); live Gamma TOCTOU offset `108` in [BENCHMARK_REPORT.md](BENCHMARK_REPORT.md) |
| 4 | **`NoUnapprovedIrreversibleCommit`** | `commitState \in {"DISPATCHING", "UNKNOWN_OUTCOME", "VERIFIED_COMMITTED"} => (userApprovedCommit /\ approvedOfferHashBound /\ selectedPeer \in Peers)` | **PASS** (247,401 distinct states) | `stateful-model.test.ts` (`AttemptUnapprovedDispatchCommand` asserts `InvalidTransitionError` from `PROPOSED`; checks `userApprovedCommit` on every commit state); `adversarial-20.test.ts` (`S18`) |
| 5 | **`NoDoubleCommitOnUnknown`** | `dispatchCount <= MaxDispatches /\ (commitState = "UNKNOWN_OUTCOME" => autoRetryLocked) /\ (sawUnknownOutcome => (commitState # "DISPATCHING" /\ dispatchCount = 1))` | **PASS** (247,401 distinct states) | `stateful-model.test.ts` (randomized TCP resets -> `UNKNOWN_OUTCOME`, `AttemptAutoRetryCommand` asserts `AutoRetryBlockedError`, `commitExecCalls <= 1`, manual resolution only); `property-fuzz.test.ts` (`P7`); `adversarial-20.test.ts` (`S18`); `forensic-qif.test.ts` |

Additional design note: TLA+ also verifies `TypeInvariant` and deadlock freedom across all `247,401` distinct states (using explicit `TerminalStutter` for completed or all-blocked sessions).

### Reproducing Verification Locally

```bash
# 1) Exhaustive TLA+ design model check (downloads tla2tools.jar strictly to /tmp)
./scripts/verify-tla.sh

# 2) Core unit, adversarial-20, stateless fuzz, stateful model check & live peer tests (67 tests)
pnpm test

# 3) Cross-device Playwright E2E suite (Desktop 1440x900 + Mobile 390x844, 18 tests)
pnpm test:e2e
```

---

## 3. Offline Receipt Verification (`deal-receipt.json` v2.0)

Every negotiation session exports a self-contained `deal-receipt.json` v2.0 file signed with a non-extractable ECDSA P-256 key (`extractable: false`). Anyone can verify it offline with **zero external dependencies** using Node.js >= 22 built-in Web Crypto:

```bash
# Standard ECDSA P-256 verification
node scripts/verify-receipt.mjs path/to/deal-receipt.json

# Explicit policy enforcement (rejects receipts missing required algorithms)
node scripts/verify-receipt.mjs path/to/deal-receipt.json --require-policy ecdsa-p256
node scripts/verify-receipt.mjs path/to/deal-receipt.json --require-policy hybrid-pqc
```

The standalone verifier independently checks:
1. `receipt_version === "2.0"`, non-empty `keys[]` and `signatures[]`, no duplicate `key_id` or `alg`, and zero extraneous unused keys.
2. Algorithm binding (`sig.alg === keyEntry.alg`) and `event_key_id` referencing a valid ECDSA P-256 JWK.
3. Contiguous `seq` numbering, genesis-anchored SHA-256 hash chain over RFC 8785 JCS canonicalized event bodies, and per-event ECDSA P-256 signatures.
4. Envelope digest (`envelope_hash`) binding `keys[]`, `event_key_id`, `mandate_hash`, `sly_data_disclosed`, `final_state`, `winner_origin`, `event_count`, and `head_hash`, signed with domain separator `sdr-receipt-envelope-v2`.
5. Verifier-owned algorithm policy enforcement (prevents downgrade attacks).

For semantic invariant replay (pinning continuity, anti-TOCTOU poisoning checks, legal `CommitStateMachine` transitions, `sly_data` field leak detection, and adversary interval reconstruction), run `replayDealReceiptForensics(receipt)` from `@sovereign-web/core`.

---

## 4. Residual Risks & Out-of-Scope Assumptions

- **Browser / runtime trust:** Assumes a non-compromised browser engine, WebCrypto implementation, and Web Worker isolation boundary.
- **Side-channel bounds:** Even with `maxEvaluationsPerPeer = 2`, a supplier learns up to 2 bits of interval information about the buyer's ceiling (`[lowerBound, upperBound)`), which the UI discloses transparently.
- **Inference provider visibility:** In BYOK / Mozilla Otari mode, sanitized prompts (never containing raw `sly_data` or the user's API key in prompt text) still traverse the user's chosen HTTPS LLM router.
