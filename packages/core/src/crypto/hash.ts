import {
  parseSha256Hex,
  parseSha384Sri,
  type Sha256Hex,
  type Sha384Sri,
} from '../types/index.js';

const utf8Encoder = new TextEncoder();

export function toExactBytes(input: Uint8Array | ArrayBuffer | string): Uint8Array<ArrayBuffer> {
  if (typeof input === 'string') {
    const encoded = utf8Encoder.encode(input);
    const copy = new Uint8Array(encoded.byteLength);
    copy.set(encoded);
    return copy;
  }

  if (input instanceof ArrayBuffer) {
    return new Uint8Array(input);
  }

  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  return copy;
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Computes lowercase SHA-256 hex digest over raw bytes (never re-stringified JSON).
 */
export async function sha256Hex(
  input: Uint8Array | ArrayBuffer | string,
): Promise<Sha256Hex> {
  const raw = toExactBytes(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', raw);
  return parseSha256Hex(bytesToHex(new Uint8Array(digest)));
}

/**
 * Computes Subresource Integrity (SRI) string "sha384-<base64>" over raw script bytes.
 */
export async function sha384Sri(
  input: Uint8Array | ArrayBuffer | string,
): Promise<Sha384Sri> {
  const raw = toExactBytes(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-384', raw);
  return parseSha384Sri(`sha384-${bytesToBase64(new Uint8Array(digest))}`);
}
