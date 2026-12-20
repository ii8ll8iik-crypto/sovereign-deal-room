declare const BrandSymbol: unique symbol;

export type Brand<T, B extends string> = T & { readonly [BrandSymbol]: B };

export type Sha256Hex = Brand<string, 'Sha256Hex'>;
export type Sha384Sri = Brand<string, 'Sha384Sri'>;
export type PinnedOrigin = Brand<string, 'PinnedOrigin'>;
export type OpaqueSecretHandle = Brand<string, 'OpaqueSecretHandle'>;
export type IdempotencyKey = Brand<string, 'IdempotencyKey'>;
export type CanonicalJson = Brand<string, 'CanonicalJson'>;
export type SessionId = Brand<string, 'SessionId'>;
export type Base64Signature = Brand<string, 'Base64Signature'>;

const SHA256_REGEX = /^[0-9a-f]{64}$/;
const SHA384_SRI_REGEX = /^sha384-[A-Za-z0-9+/]+={0,2}$/;
const OPAQUE_HANDLE_REGEX = /^\{\{SECRET_[A-Z0-9_]+_REF\}\}$/;
const IDEMPOTENCY_REGEX = /^[A-Za-z0-9._:-]{8,128}$/;

export const GENESIS_HASH: Sha256Hex = '0'.repeat(64) as Sha256Hex;

export function parseSha256Hex(value: string): Sha256Hex {
  if (!SHA256_REGEX.test(value)) {
    throw new TypeError(`Invalid SHA-256 hex digest: expected 64 lowercase hex characters.`);
  }
  return value as Sha256Hex;
}

export function parseSha384Sri(value: string): Sha384Sri {
  if (!SHA384_SRI_REGEX.test(value)) {
    throw new TypeError(`Invalid SHA-384 SRI string: expected "sha384-<base64>".`);
  }
  return value as Sha384Sri;
}

export function parsePinnedOrigin(rawUrl: string): PinnedOrigin {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new TypeError(`Invalid origin URL: "${rawUrl}".`);
  }

  const isHttps = parsed.protocol === 'https:';
  const isLocalDev =
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]');

  if (!isHttps && !isLocalDev) {
    throw new TypeError(
      `Disallowed peer origin protocol "${parsed.protocol}". Only HTTPS (or localhost for dev) is permitted.`,
    );
  }

  return parsed.origin as PinnedOrigin;
}

export function parseOpaqueSecretHandle(value: string): OpaqueSecretHandle {
  if (!OPAQUE_HANDLE_REGEX.test(value)) {
    throw new TypeError(
      `Invalid OpaqueSecretHandle "${value}". Expected format "{{SECRET_<NAME>_REF}}".`,
    );
  }
  return value as OpaqueSecretHandle;
}

export function parseIdempotencyKey(value: string): IdempotencyKey {
  if (!IDEMPOTENCY_REGEX.test(value)) {
    throw new TypeError(
      `Invalid IdempotencyKey "${value}". Expected 8-128 safe ASCII characters.`,
    );
  }
  return value as IdempotencyKey;
}

export function parseSessionId(value: string): SessionId {
  if (value.trim().length < 8) {
    throw new TypeError(`Invalid SessionId: must be at least 8 characters.`);
  }
  return value as SessionId;
}

export function parseBase64Signature(value: string): Base64Signature {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length < 16) {
    throw new TypeError(`Invalid Base64 signature.`);
  }
  return value as Base64Signature;
}

export function markCanonicalJson(serialized: string): CanonicalJson {
  return serialized as CanonicalJson;
}
