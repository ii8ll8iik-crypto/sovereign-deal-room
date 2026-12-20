#!/usr/bin/env node
/**
 * Sovereign Deal Room — Standalone Offline Receipt Verifier
 * Zero external dependencies. Uses Node.js >= 22 built-in Web Crypto API.
 * Usage: node scripts/verify-receipt.mjs <path-to-deal-receipt.json>
 */

import { readFile } from 'node:fs/promises';
import process from 'node:process';

const GENESIS_HASH = '0'.repeat(64);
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

async function verifyReceiptObject(receipt) {
  if (!receipt || typeof receipt !== 'object') {
    return { valid: false, failedAtSeq: null, reason: 'Receipt must be a JSON object.' };
  }
  if (receipt.receipt_version !== '1.0') {
    return {
      valid: false,
      failedAtSeq: null,
      reason: `Unsupported receipt_version: ${String(receipt.receipt_version)}`,
    };
  }
  if (!Array.isArray(receipt.events) || receipt.events.length === 0) {
    return { valid: false, failedAtSeq: null, reason: 'Receipt contains no events.' };
  }

  const jwk = receipt.public_key_jwk;
  if (!jwk || jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.x || !jwk.y) {
    return { valid: false, failedAtSeq: null, reason: 'Invalid EC P-256 public_key_jwk.' };
  }

  const publicKey = await globalThis.crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, ext: true },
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
    if (ev.origin !== undefined) {
      body.origin = ev.origin;
    }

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
      publicKey,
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

  if (typeof receipt.receipt_signature !== 'string' || receipt.receipt_signature.length < 16) {
    return { valid: false, failedAtSeq: null, reason: 'Missing top-level receipt_signature.' };
  }

  const envelopeHash = await sha256Hex(
    serializeJcs({
      receipt_version: receipt.receipt_version,
      session_id: receipt.session_id,
      mandate_hash: receipt.mandate_hash,
      sly_data_disclosed: receipt.sly_data_disclosed,
      final_state: receipt.final_state,
      winner_origin: receipt.winner_origin,
      event_count: receipt.events.length,
      head_hash: expectedPrevHash,
    }),
  );

  let envSigBytes;
  try {
    envSigBytes = base64ToBytes(receipt.receipt_signature);
  } catch {
    return { valid: false, failedAtSeq: null, reason: 'Malformed Base64 receipt_signature.' };
  }

  const envOk = await globalThis.crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    publicKey,
    envSigBytes,
    encoder.encode(envelopeHash),
  );
  if (!envOk) {
    return {
      valid: false,
      failedAtSeq: null,
      reason: 'Receipt envelope tampered: top-level metadata does not match receipt_signature.',
    };
  }

  return {
    valid: true,
    sessionId: receipt.session_id,
    eventCount: receipt.events.length,
    headHash: expectedPrevHash,
    finalState: receipt.final_state,
    winnerOrigin: receipt.winner_origin,
    slyDataDisclosed: receipt.sly_data_disclosed,
  };
}

async function main() {
  const filePath = process.argv[2];
  if (!filePath) {
    console.error('Usage: node scripts/verify-receipt.mjs <path-to-deal-receipt.json>');
    process.exit(2);
  }

  let parsed;
  try {
    const raw = await readFile(filePath, 'utf8');
    parsed = JSON.parse(raw);
  } catch (err) {
    console.error(`FAIL: Unable to read/parse receipt file: ${err.message}`);
    process.exit(1);
  }

  const result = await verifyReceiptObject(parsed);
  if (!result.valid) {
    console.error(`VERIFICATION FAILED (seq=${result.failedAtSeq ?? 'N/A'}): ${result.reason}`);
    process.exit(1);
  }

  console.log('VERIFICATION PASSED (Cryptographically Authentic)');
  console.log(`  session_id         : ${result.sessionId}`);
  console.log(`  events_verified    : ${result.eventCount}`);
  console.log(`  head_sha256        : ${result.headHash}`);
  console.log(`  final_state        : ${result.finalState}`);
  console.log(`  winner_origin      : ${result.winnerOrigin ?? 'none'}`);
  console.log(`  sly_data_disclosed : ${result.slyDataDisclosed}`);
  process.exit(0);
}

main();
