import {
  parseBase64Signature,
  type Base64Signature,
  type PublicKeyJwkEC,
} from '../types/index.js';
import { base64ToBytes, bytesToBase64, toExactBytes } from './hash.js';

const ECDSA_KEY_PARAMS: EcKeyGenParams = {
  name: 'ECDSA',
  namedCurve: 'P-256',
};

const ECDSA_SIGN_PARAMS: EcdsaParams = {
  name: 'ECDSA',
  hash: 'SHA-256',
};

export interface NonExtractableSigningIdentity {
  readonly publicKey: CryptoKey;
  readonly privateKey: CryptoKey;
  readonly publicKeyJwk: PublicKeyJwkEC;
}

/**
 * Generates an ephemeral ECDSA P-256 keypair with extractable: false.
 * Per W3C Web Crypto §24.4, privateKey is permanently non-extractable while
 * publicKey remains exportable as JWK for offline receipt verification.
 */
export async function generateNonExtractableIdentity(): Promise<NonExtractableSigningIdentity> {
  const pair = await globalThis.crypto.subtle.generateKey(
    ECDSA_KEY_PARAMS,
    false,
    ['sign', 'verify'],
  );

  if (pair.privateKey.extractable) {
    throw new Error('Security invariant violated: ECDSA private key must be non-extractable.');
  }

  const rawJwk = await globalThis.crypto.subtle.exportKey('jwk', pair.publicKey);
  if (
    rawJwk.kty !== 'EC' ||
    rawJwk.crv !== 'P-256' ||
    typeof rawJwk.x !== 'string' ||
    typeof rawJwk.y !== 'string'
  ) {
    throw new Error('Unexpected public key JWK format from Web Crypto API.');
  }

  const publicKeyJwk: PublicKeyJwkEC = {
    kty: 'EC',
    crv: 'P-256',
    x: rawJwk.x,
    y: rawJwk.y,
  };

  return {
    publicKey: pair.publicKey,
    privateKey: pair.privateKey,
    publicKeyJwk,
  };
}

export async function signEcdsaP256(
  privateKey: CryptoKey,
  message: Uint8Array | string,
): Promise<Base64Signature> {
  const bytes = toExactBytes(message);
  const signatureBuffer = await globalThis.crypto.subtle.sign(
    ECDSA_SIGN_PARAMS,
    privateKey,
    bytes,
  );
  return parseBase64Signature(bytesToBase64(new Uint8Array(signatureBuffer)));
}

export async function importPublicKeyJwk(jwk: PublicKeyJwkEC): Promise<CryptoKey> {
  if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.x || !jwk.y) {
    throw new TypeError('Invalid EC P-256 public key JWK.');
  }

  return globalThis.crypto.subtle.importKey(
    'jwk',
    {
      kty: jwk.kty,
      crv: jwk.crv,
      x: jwk.x,
      y: jwk.y,
      ext: true,
    },
    ECDSA_KEY_PARAMS,
    true,
    ['verify'],
  );
}

export async function verifyEcdsaP256(
  publicKey: CryptoKey,
  signature: Base64Signature,
  message: Uint8Array | string,
): Promise<boolean> {
  const bytes = toExactBytes(message);
  let sigBytes: Uint8Array<ArrayBuffer>;
  try {
    sigBytes = base64ToBytes(signature);
  } catch {
    return false;
  }

  return globalThis.crypto.subtle.verify(
    ECDSA_SIGN_PARAMS,
    publicKey,
    sigBytes,
    bytes,
  );
}
