#!/usr/bin/env node
/**
 * Sovereign Deal Room — Standalone Offline Receipt Verifier (v2.0 Crypto-Agile)
 * Zero external dependencies. Uses Node.js >= 22 built-in Web Crypto API.
 * Usage:
 *   node scripts/verify-receipt.mjs <path-to-deal-receipt.json> [--require-policy ecdsa-p256|hybrid-pqc]
 */

import { readFile } from 'node:fs/promises';
import process from 'node:process';

const GENESIS_HASH = '0'.repeat(64);
const ENVELOPE_SIGNATURE_DOMAIN = 'sdr-receipt-envelope-v2';
const POLICY_REQUIRED_ALGS = {
  'ecdsa-p256': ['ECDSA-P256-SHA256'],
  'hybrid-pqc': ['ECDSA-P256-SHA256', 'ML-DSA-65'],
};

const encoder = new TextEncoder();

function serializeJcs(value, seen = new WeakSet()) {
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'boolean') return value ? 'true' : 'false';
  if (t === 'number') {
    if (!Number.isFinite(value)) {
      throw new TypeError(`Non-finite number in JCS: ${String(value)}`);
    }
    return Object.is(value, -0) ? '0' : JSON.stringify(value);
  }
  if (t === 'string') return JSON.stringify(value);
  if (t !== 'object') throw new TypeError(`Unsupported type in JCS: ${t}`);

  if (seen.has(value)) throw new TypeError('Circular reference in JCS');
  if (typeof value.toJSON === 'function') {
    return serializeJcs(value.toJSON(), seen);
  }

  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return `[${value
        .map((item) =>
          item === undefined || typeof item === 'function' || typeof item === 'symbol'
            ? 'null'
            : serializeJcs(item, seen),
        )
        .join(',')}]`;
    }
    const keys = Object.keys(value).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const entries = [];
    for (const key of keys) {
      const v = value[key];
      if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
      entries.push(`${JSON.stringify(key)}:${serializeJcs(v, seen)}`);
    }
    return `{${entries.join(',')}}`;
  } finally {
    seen.delete(value);
  }
}

async function sha256Hex(str) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(str));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function base64ToBytes(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function isEcP256Jwk(jwk) {
  return Boolean(
    jwk &&
      typeof jwk === 'object' &&
      jwk.kty === 'EC' &&
      jwk.crv === 'P-256' &&
      typeof jwk.x === 'string' &&
      jwk.x.length > 0 &&
      typeof jwk.y === 'string' &&
      jwk.y.length > 0,
  );
}

async function verifyReceiptObject(receipt, policy) {
  const requiredAlgs = POLICY_REQUIRED_ALGS[policy];
  if (!requiredAlgs) {
    return { valid: false, failedAtSeq: null, reason: `Unknown verifier policy: ${policy}` };
  }
  if (!receipt || typeof receipt !== 'object') {
    return { valid: false, failedAtSeq: null, reason: 'Receipt must be a JSON object.' };
  }
  if (receipt.receipt_version !== '2.0') {
    return {
      valid: false,
      failedAtSeq: null,
      reason: `Unsupported receipt_version: ${String(receipt.receipt_version)} (expected 2.0)`,
    };
  }
  if (!Array.isArray(receipt.keys) || receipt.keys.length === 0) {
    return { valid: false, failedAtSeq: null, reason: 'Receipt keys[] must be a non-empty array.' };
  }

  const keyMap = new Map();
  for (const entry of receipt.keys) {
    if (
      !entry ||
      typeof entry !== 'object' ||
      typeof entry.key_id !== 'string' ||
      entry.key_id.trim().length === 0 ||
      typeof entry.alg !== 'string' ||
      (entry.format !== 'jwk' && entry.format !== 'raw-base64') ||
      entry.public_key === undefined
    ) {
      return { valid: false, failedAtSeq: null, reason: 'Malformed entry in receipt.keys[].' };
    }
    if (keyMap.has(entry.key_id)) {
      return {
        valid: false,
        failedAtSeq: null,
        reason: `Duplicate key_id "${entry.key_id}" in receipt.keys[].`,
      };
    }
    keyMap.set(entry.key_id, entry);
  }

  if (typeof receipt.event_key_id !== 'string' || !keyMap.has(receipt.event_key_id)) {
    return {
      valid: false,
      failedAtSeq: null,
      reason: `event_key_id "${String(receipt.event_key_id)}" not found in receipt.keys[].`,
    };
  }

  const eventKeyEntry = keyMap.get(receipt.event_key_id);
  if (
    eventKeyEntry.alg !== 'ECDSA-P256-SHA256' ||
    eventKeyEntry.format !== 'jwk' ||
    !isEcP256Jwk(eventKeyEntry.public_key)
  ) {
    return {
      valid: false,
      failedAtSeq: null,
      reason: 'event_key_id must reference a valid ECDSA-P256-SHA256 JWK entry.',
    };
  }

  if (!Array.isArray(receipt.events) || receipt.events.length === 0) {
    return { valid: false, failedAtSeq: null, reason: 'Receipt contains no events.' };
  }
  if (!Array.isArray(receipt.signatures) || receipt.signatures.length === 0) {
    return {
      valid: false,
      failedAtSeq: null,
      reason: 'Receipt signatures[] must be a non-empty array.',
    };
  }

  const seenSigAlgs = new Set();
  const seenSigKeyIds = new Set();
  const referencedKeyIds = new Set([receipt.event_key_id]);

  for (const sig of receipt.signatures) {
    if (
      !sig ||
      typeof sig !== 'object' ||
      typeof sig.alg !== 'string' ||
      typeof sig.key_id !== 'string' ||
      typeof sig.value !== 'string' ||
      sig.value.length < 16
    ) {
      return { valid: false, failedAtSeq: null, reason: 'Malformed entry in receipt.signatures[].' };
    }
    if (seenSigAlgs.has(sig.alg)) {
      return {
        valid: false,
        failedAtSeq: null,
        reason: `Duplicate signature algorithm "${sig.alg}" in receipt.signatures[].`,
      };
    }
    if (seenSigKeyIds.has(sig.key_id)) {
      return {
        valid: false,
        failedAtSeq: null,
        reason: `Duplicate key_id "${sig.key_id}" in receipt.signatures[].`,
      };
    }
    const keyEntry = keyMap.get(sig.key_id);
    if (!keyEntry) {
      return {
        valid: false,
        failedAtSeq: null,
        reason: `Signature references unknown key_id "${sig.key_id}".`,
      };
    }
    if (keyEntry.alg !== sig.alg) {
      return {
        valid: false,
        failedAtSeq: null,
        reason: `Algorithm substitution detected: sig.alg="${sig.alg}" vs key.alg="${keyEntry.alg}".`,
      };
    }
    seenSigAlgs.add(sig.alg);
    seenSigKeyIds.add(sig.key_id);
    referencedKeyIds.add(sig.key_id);
  }

  for (const keyId of keyMap.keys()) {
    if (!referencedKeyIds.has(keyId)) {
      return {
        valid: false,
        failedAtSeq: null,
        reason: `Unused extraneous key "${keyId}" detected in receipt.keys[].`,
      };
    }
  }

  const eventPub = await globalThis.crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x: eventKeyEntry.public_key.x,
      y: eventKeyEntry.public_key.y,
      ext: true,
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['verify'],
  );

  let expectedPrevHash = GENESIS_HASH;
  for (let i = 0; i < receipt.events.length; i++) {
    const ev = receipt.events[i];
    const expectedSeq = i + 1;

    if (ev.seq !== expectedSeq) {
      return {
        valid: false,
        failedAtSeq: ev.seq ?? expectedSeq,
        reason: `Sequence mismatch at index ${i}: expected ${expectedSeq}, got ${String(ev.seq)}.`,
      };
    }
    if (ev.prev_hash !== expectedPrevHash) {
      return {
        valid: false,
        failedAtSeq: ev.seq,
        reason: `Hash chain broken at seq ${ev.seq}: prev_hash mismatch.`,
      };
    }

    const body = {
      seq: ev.seq,
      timestamp: ev.timestamp,
      type: ev.type,
      payload: ev.payload,
    };
    if (ev.origin !== undefined) body.origin = ev.origin;

    const recomputed = await sha256Hex(`${ev.prev_hash}|${serializeJcs(body)}`);
    if (recomputed !== ev.event_hash) {
      return {
        valid: false,
        failedAtSeq: ev.seq,
        reason: `Tampering detected at seq ${ev.seq}: SHA-256 mismatch.`,
      };
    }

    let sigBytes;
    try {
      sigBytes = base64ToBytes(ev.signature);
    } catch {
      return {
        valid: false,
        failedAtSeq: ev.seq,
        reason: `Malformed Base64 signature at seq ${ev.seq}.`,
      };
    }

    const ok = await globalThis.crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      eventPub,
      sigBytes,
      encoder.encode(ev.event_hash),
    );
    if (!ok) {
      return {
        valid: false,
        failedAtSeq: ev.seq,
        reason: `Invalid ECDSA P-256 signature at seq ${ev.seq}.`,
      };
    }
    expectedPrevHash = ev.event_hash;
  }

  const envelopeHash = await sha256Hex(
    serializeJcs({
      receipt_version: receipt.receipt_version,
      session_id: receipt.session_id,
      event_key_id: receipt.event_key_id,
      keys: receipt.keys,
      mandate_hash: receipt.mandate_hash,
      sly_data_disclosed: receipt.sly_data_disclosed,
      final_state: receipt.final_state,
      winner_origin: receipt.winner_origin,
      event_count: receipt.events.length,
      head_hash: expectedPrevHash,
    }),
  );

  const verifiedAlgorithms = [];
  for (const sig of receipt.signatures) {
    const keyEntry = keyMap.get(sig.key_id);
    const signingPayload = serializeJcs({
      domain: ENVELOPE_SIGNATURE_DOMAIN,
      envelope_hash: envelopeHash,
      alg: sig.alg,
      key_id: sig.key_id,
    });

    if (sig.alg !== 'ECDSA-P256-SHA256') {
      return {
        valid: false,
        failedAtSeq: null,
        reason: `Unsupported envelope signature algorithm "${sig.alg}" in standalone CLI verifier.`,
      };
    }
    if (keyEntry.format !== 'jwk' || !isEcP256Jwk(keyEntry.public_key)) {
      return {
        valid: false,
        failedAtSeq: null,
        reason: `Key "${sig.key_id}" is not a valid ECDSA-P256-SHA256 JWK.`,
      };
    }

    const envPub = await globalThis.crypto.subtle.importKey(
      'jwk',
      {
        kty: 'EC',
        crv: 'P-256',
        x: keyEntry.public_key.x,
        y: keyEntry.public_key.y,
        ext: true,
      },
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['verify'],
    );

    let envSigBytes;
    try {
      envSigBytes = base64ToBytes(sig.value);
    } catch {
      return {
        valid: false,
        failedAtSeq: null,
        reason: `Malformed Base64 signature for key_id "${sig.key_id}".`,
      };
    }

    const envOk = await globalThis.crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      envPub,
      envSigBytes,
      encoder.encode(signingPayload),
    );
    if (!envOk) {
      return {
        valid: false,
        failedAtSeq: null,
        reason: `Receipt envelope tampered: invalid "${sig.alg}" signature for key_id "${sig.key_id}".`,
      };
    }
    verifiedAlgorithms.push(sig.alg);
  }

  for (const reqAlg of requiredAlgs) {
    if (!verifiedAlgorithms.includes(reqAlg)) {
      return {
        valid: false,
        failedAtSeq: null,
        reason: `Verifier policy "${policy}" rejected receipt: missing required algorithm "${reqAlg}".`,
      };
    }
  }

  return {
    valid: true,
    sessionId: receipt.session_id,
    eventCount: receipt.events.length,
    headHash: expectedPrevHash,
    finalState: receipt.final_state,
    winnerOrigin: receipt.winner_origin,
    slyDataDisclosed: receipt.sly_data_disclosed,
    policy,
    verifiedAlgorithms,
  };
}


const LEGAL_FSM_EDGES = {
  PROPOSED: ['USER_REVIEWED', 'FAILED_SAFE'],
  USER_REVIEWED: ['DISPATCHING', 'FAILED_SAFE'],
  DISPATCHING: ['VERIFIED_COMMITTED', 'FAILED_SAFE', 'UNKNOWN_OUTCOME'],
  UNKNOWN_OUTCOME: ['VERIFIED_COMMITTED', 'FAILED_SAFE'],
  VERIFIED_COMMITTED: [],
  FAILED_SAFE: [],
};

function replayForensics(receipt) {
  const violations = [];
  const activePins = new Map();
  const withinMandateOrigins = new Set();
  let currentState = null;
  let sawUnknown = false;

  if (receipt.sly_data_disclosed) {
    violations.push('Receipt marks sly_data_disclosed = true.');
  }

  for (const ev of receipt.events) {
    const p = ev.payload || {};
    if (ev.type === 'PEER_PINNED' && ev.origin) {
      activePins.set(ev.origin, {
        m: p.manifest_sha256 || '',
        n: p.network_sha256 || '',
        poisoned: false,
      });
    } else if (ev.type === 'TOCTOU_VIOLATION' && ev.origin) {
      const pin = activePins.get(ev.origin);
      if (pin) pin.poisoned = true;
    } else if (ev.type === 'OFFER_RECEIVED' && ev.origin && p.pinned_manifest_sha256 && p.pinned_network_sha256) {
      const pin = activePins.get(ev.origin);
      if (!pin || pin.poisoned || pin.m !== p.pinned_manifest_sha256 || pin.n !== p.pinned_network_sha256) {
        violations.push(`seq=${ev.seq}: Offer from ${ev.origin} failed active pin / TOCTOU continuity.`);
      }
    } else if (ev.type === 'SLY_DATA_EVALUATED' && ev.origin && p.decision_bit === 'WITHIN_MANDATE') {
      withinMandateOrigins.add(ev.origin);
    } else if (ev.type === 'COMMIT_STATE_CHANGED') {
      const from = p.from;
      const to = p.to;
      if (!from || !to) {
        violations.push(`seq=${ev.seq}: COMMIT_STATE_CHANGED missing from/to.`);
      } else {
        if (currentState === null && from !== 'PROPOSED') {
          violations.push(`seq=${ev.seq}: FSM started in ${from} instead of PROPOSED.`);
        } else if (currentState !== null && from !== currentState) {
          violations.push(`seq=${ev.seq}: FSM continuity broken (${currentState} vs ${from}).`);
        }
        if (!(LEGAL_FSM_EDGES[from] || []).includes(to) || (sawUnknown && to === 'DISPATCHING')) {
          violations.push(`seq=${ev.seq}: Illegal FSM edge ${from} -> ${to}.`);
        }
        if (to === 'UNKNOWN_OUTCOME') sawUnknown = true;
        currentState = to;
      }
    }
  }

  if (currentState !== null && receipt.final_state !== currentState) {
    violations.push(`final_state ${receipt.final_state} disagrees with replayed FSM state ${currentState}.`);
  }
  if (receipt.winner_origin && withinMandateOrigins.size > 0 && !withinMandateOrigins.has(receipt.winner_origin)) {
    violations.push(`winner_origin ${receipt.winner_origin} never received WITHIN_MANDATE.`);
  }

  return { passed: violations.length === 0, violations };
}

function parseCliArgs(argv) {
  let filePath = null;
  let policy = 'ecdsa-p256';
  let forensic = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--require-policy') {
      const next = argv[i + 1];
      if (!next) return { error: 'Missing value after --require-policy.' };
      policy = next;
      i += 1;
    } else if (arg.startsWith('--require-policy=')) {
      policy = arg.slice('--require-policy='.length);
    } else if (arg === '--forensic') {
      forensic = true;
    } else if (!arg.startsWith('-') && !filePath) {
      filePath = arg;
    } else {
      return { error: `Unexpected argument: ${arg}` };
    }
  }
  if (!filePath) {
    return { error: 'Usage: node scripts/verify-receipt.mjs <path-to-deal-receipt.json> [--require-policy ecdsa-p256|hybrid-pqc]' };
  }
  if (!POLICY_REQUIRED_ALGS[policy]) {
    return { error: `Unknown --require-policy "${policy}". Allowed: ${Object.keys(POLICY_REQUIRED_ALGS).join(', ')}` };
  }
  return { filePath, policy, forensic };
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.error) {
    console.error(args.error);
    process.exit(2);
  }

  let parsed;
  try {
    const raw = await readFile(args.filePath, 'utf8');
    parsed = JSON.parse(raw);
  } catch (err) {
    console.error(`FAIL: Unable to read/parse receipt file: ${err.message}`);
    process.exit(1);
  }

  const result = await verifyReceiptObject(parsed, args.policy);
  if (!result.valid) {
    console.error(`VERIFICATION FAILED (seq=${result.failedAtSeq ?? 'N/A'}): ${result.reason}`);
    process.exit(1);
  }

  const forensicResult = replayForensics(parsed);
  if (args.forensic && !forensicResult.passed) {
    console.error('FORENSIC REPLAY FAILED:');
    for (const v of forensicResult.violations) console.error('  - ' + v);
    process.exit(1);
  }

  console.log('VERIFICATION PASSED (Cryptographically Authentic)');
  console.log(`  forensic_replay    : ${forensicResult.passed ? 'PASS' : 'WARN (' + forensicResult.violations.length + ' issue(s))'}`);
  console.log(`  policy             : ${result.policy}`);
  console.log(`  verified_algs      : ${result.verifiedAlgorithms.join(', ')}`);
  console.log(`  session_id         : ${result.sessionId}`);
  console.log(`  events_verified    : ${result.eventCount}`);
  console.log(`  head_sha256        : ${result.headHash}`);
  console.log(`  final_state        : ${result.finalState}`);
  console.log(`  winner_origin      : ${result.winnerOrigin ?? 'none'}`);
  console.log(`  sly_data_disclosed : ${result.slyDataDisclosed}`);
  process.exit(0);
}

main();
