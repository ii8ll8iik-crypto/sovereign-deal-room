import type {
  Base64Signature,
  PublicKeyJwkEC,
  ReceiptPublicKeyEntry,
  ReceiptSignatureAlg,
} from '../types/index.js';
import {
  canonicalizeJson,
  generateNonExtractableIdentity,
  sha256Hex,
  signEcdsaP256,
  type NonExtractableSigningIdentity,
} from '../crypto/index.js';

export interface ReceiptSigner {
  readonly keyId: string;
  readonly alg: ReceiptSignatureAlg;
  getPublicKeyEntry(): ReceiptPublicKeyEntry;
  signBytes(message: Uint8Array | string): Promise<Base64Signature>;
}

export interface EventCapableReceiptSigner extends ReceiptSigner {
  readonly alg: 'ECDSA-P256-SHA256';
  getPublicKeyJwk(): PublicKeyJwkEC;
  getPrivateKeyHandleForAudit(): CryptoKey;
}

/**
 * Default browser/Node ReceiptSigner backed by W3C Web Crypto ECDSA P-256
 * with extractable: false so JS cannot export raw private key bytes.
 */
export class WebCryptoEcdsaP256Signer implements EventCapableReceiptSigner {
  public readonly alg = 'ECDSA-P256-SHA256' as const;
  public readonly keyId: string;
  readonly #identity: NonExtractableSigningIdentity;

  private constructor(keyId: string, identity: NonExtractableSigningIdentity) {
    this.keyId = keyId;
    this.#identity = identity;
  }

  public static async create(): Promise<WebCryptoEcdsaP256Signer> {
    const identity = await generateNonExtractableIdentity();
    const thumbprint = await sha256Hex(canonicalizeJson(identity.publicKeyJwk));
    const keyId = `ecdsa-p256-${thumbprint.slice(0, 16)}`;
    return new WebCryptoEcdsaP256Signer(keyId, identity);
  }

  public getPublicKeyEntry(): ReceiptPublicKeyEntry {
    return {
      key_id: this.keyId,
      alg: this.alg,
      format: 'jwk',
      public_key: this.#identity.publicKeyJwk,
    };
  }

  public getPublicKeyJwk(): PublicKeyJwkEC {
    return this.#identity.publicKeyJwk;
  }

  public getPrivateKeyHandleForAudit(): CryptoKey {
    return this.#identity.privateKey;
  }

  public signBytes(message: Uint8Array | string): Promise<Base64Signature> {
    return signEcdsaP256(this.#identity.privateKey, message);
  }
}
