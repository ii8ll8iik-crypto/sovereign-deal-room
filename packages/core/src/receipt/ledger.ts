import {
  GENESIS_HASH,
  parseSessionId,
  type AuditEventType,
  type Base64Signature,
  type BuyerMandateTerms,
  type DealReceipt,
  type PinnedOrigin,
  type PublicKeyJwkEC,
  type ReceiptEnvelopeSignature,
  type ReceiptPublicKeyEntry,
  type ReceiptSignatureAlg,
  type ReceiptVerificationPolicy,
  type SessionId,
  type Sha256Hex,
  type SignedAuditEvent,
} from '../types/index.js';
import {
  canonicalizeJson,
  importPublicKeyJwk,
  sha256Hex,
  verifyEcdsaP256,
} from '../crypto/index.js';
import {
  WebCryptoEcdsaP256Signer,
  type EventCapableReceiptSigner,
  type ReceiptSigner,
} from './signer.js';

export const ENVELOPE_SIGNATURE_DOMAIN = 'sdr-receipt-envelope-v2';

export const POLICY_REQUIRED_ALGS: Readonly<
  Record<ReceiptVerificationPolicy, readonly ReceiptSignatureAlg[]>
> = {
  'ecdsa-p256': ['ECDSA-P256-SHA256'],
  'hybrid-pqc': ['ECDSA-P256-SHA256', 'ML-DSA-65'],
};

export type CustomSignatureVerifier = (
  keyEntry: ReceiptPublicKeyEntry,
  signature: ReceiptEnvelopeSignature,
  canonicalSigningPayload: string,
) => Promise<boolean>;

export interface VerifyReceiptOptions {
  /** Verifier-owned policy — never read from the untrusted receipt file. */
  readonly policy?: ReceiptVerificationPolicy;
  readonly requiredAlgorithms?: readonly ReceiptSignatureAlg[];
  readonly customVerifiers?: Readonly<Partial<Record<ReceiptSignatureAlg, CustomSignatureVerifier>>>;
}

export interface AppendAuditEventInput {
  readonly type: AuditEventType;
  readonly origin?: PinnedOrigin;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly timestamp?: string;
}

export type ReceiptVerificationResult =
  | {
      readonly valid: true;
      readonly sessionId: SessionId;
      readonly eventCount: number;
      readonly headHash: Sha256Hex;
      readonly slyDataDisclosed: boolean;
      readonly policy: ReceiptVerificationPolicy;
      readonly verifiedAlgorithms: readonly ReceiptSignatureAlg[];
    }
  | {
      readonly valid: false;
      readonly failedAtSeq: number | null;
      readonly reason: string;
    };

function buildHashableEventBody(event: {
  readonly seq: number;
  readonly timestamp: string;
  readonly type: AuditEventType;
  readonly origin?: PinnedOrigin;
  readonly payload: Readonly<Record<string, unknown>>;
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    seq: event.seq,
    timestamp: event.timestamp,
    type: event.type,
    payload: event.payload,
  };
  if (event.origin !== undefined) {
    body.origin = event.origin;
  }
  return body;
}

function buildEnvelopeDigestInput(params: {
  readonly receipt_version: '2.0';
  readonly session_id: SessionId;
  readonly event_key_id: string;
  readonly keys: readonly ReceiptPublicKeyEntry[];
  readonly mandate_hash: Sha256Hex;
  readonly sly_data_disclosed: boolean;
  readonly final_state: DealReceipt['final_state'];
  readonly winner_origin: PinnedOrigin | null;
  readonly event_count: number;
  readonly head_hash: Sha256Hex;
}): Record<string, unknown> {
  return {
    receipt_version: params.receipt_version,
    session_id: params.session_id,
    event_key_id: params.event_key_id,
    keys: params.keys,
    mandate_hash: params.mandate_hash,
    sly_data_disclosed: params.sly_data_disclosed,
    final_state: params.final_state,
    winner_origin: params.winner_origin,
    event_count: params.event_count,
    head_hash: params.head_hash,
  };
}

export function buildEnvelopeSigningPayload(params: {
  readonly envelopeHash: Sha256Hex;
  readonly alg: ReceiptSignatureAlg;
  readonly keyId: string;
}): string {
  return canonicalizeJson({
    domain: ENVELOPE_SIGNATURE_DOMAIN,
    envelope_hash: params.envelopeHash,
    alg: params.alg,
    key_id: params.keyId,
  });
}

export async function computeChainedEventHash(
  prevHash: Sha256Hex,
  eventBody: {
    readonly seq: number;
    readonly timestamp: string;
    readonly type: AuditEventType;
    readonly origin?: PinnedOrigin;
    readonly payload: Readonly<Record<string, unknown>>;
  },
): Promise<Sha256Hex> {
  const canonical = canonicalizeJson(buildHashableEventBody(eventBody));
  return sha256Hex(`${prevHash}|${canonical}`);
}

function isNonEmptyReadonlyArray<T>(
  value: readonly T[],
): value is readonly [T, ...T[]] {
  return Array.isArray(value) && value.length > 0;
}

function isEcP256Jwk(value: unknown): value is PublicKeyJwkEC {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    candidate.kty === 'EC' &&
    candidate.crv === 'P-256' &&
    typeof candidate.x === 'string' &&
    candidate.x.length > 0 &&
    typeof candidate.y === 'string' &&
    candidate.y.length > 0
  );
}

/**
 * Crypto-agile Tamper-Evident Local Audit Trail.
 * - Per-event signatures stay lightweight using the primary non-extractable ECDSA P-256 signer.
 * - Envelope signatures[] support hybrid signing (e.g. ECDSA-P256-SHA256 + future ML-DSA-65)
 *   over domain-separated canonical payloads binding envelope_hash (incl. keys[]), alg, and key_id.
 */
export class SignedAuditLedger {
  public readonly sessionId: SessionId;
  public readonly mandateHash: Sha256Hex;
  private readonly primarySigner: EventCapableReceiptSigner;
  private readonly envelopeSigners: readonly ReceiptSigner[];
  private readonly events: SignedAuditEvent[] = [];
  private headHash: Sha256Hex = GENESIS_HASH;
  private slyDataDisclosed = false;
  private appendQueue: Promise<unknown> = Promise.resolve();

  private constructor(
    sessionId: SessionId,
    mandateHash: Sha256Hex,
    primarySigner: EventCapableReceiptSigner,
    envelopeSigners: readonly ReceiptSigner[],
  ) {
    this.sessionId = sessionId;
    this.mandateHash = mandateHash;
    this.primarySigner = primarySigner;
    this.envelopeSigners = envelopeSigners;
  }

  public static async create(params: {
    readonly mandateTerms: BuyerMandateTerms;
    readonly sessionId?: SessionId;
    readonly primarySigner?: EventCapableReceiptSigner;
    readonly additionalEnvelopeSigners?: readonly ReceiptSigner[];
  }): Promise<SignedAuditLedger> {
    const sessionId = params.sessionId ?? parseSessionId(globalThis.crypto.randomUUID());
    const mandateHash = await sha256Hex(canonicalizeJson(params.mandateTerms));
    const primarySigner = params.primarySigner ?? (await WebCryptoEcdsaP256Signer.create());
    const envelopeSigners: ReceiptSigner[] = [
      primarySigner,
      ...(params.additionalEnvelopeSigners ?? []),
    ];

    const seenKeyIds = new Set<string>();
    const seenAlgs = new Set<string>();
    for (const signer of envelopeSigners) {
      if (seenKeyIds.has(signer.keyId)) {
        throw new Error(`Duplicate signer keyId "${signer.keyId}" in SignedAuditLedger.`);
      }
      if (seenAlgs.has(signer.alg)) {
        throw new Error(`Duplicate signer algorithm "${signer.alg}" in envelope signers.`);
      }
      seenKeyIds.add(signer.keyId);
      seenAlgs.add(signer.alg);
    }

    const ledger = new SignedAuditLedger(sessionId, mandateHash, primarySigner, envelopeSigners);
    await ledger.append({
      type: 'SESSION_INITIALIZED',
      payload: {
        mandate_hash: mandateHash,
        event_key_id: primarySigner.keyId,
        key_extractable: primarySigner.getPrivateKeyHandleForAudit().extractable,
      },
    });
    return ledger;
  }

  public getPublicKeyJwk(): PublicKeyJwkEC {
    return this.primarySigner.getPublicKeyJwk();
  }

  public getPrivateKeyHandleForAudit(): CryptoKey {
    return this.primarySigner.getPrivateKeyHandleForAudit();
  }

  public getEvents(): readonly SignedAuditEvent[] {
    return [...this.events];
  }

  public getHeadHash(): Sha256Hex {
    return this.headHash;
  }

  public markSlyDataDisclosed(): void {
    this.slyDataDisclosed = true;
  }

  public append(input: AppendAuditEventInput): Promise<SignedAuditEvent> {
    const task = this.appendQueue.then(async () => {
      const seq = this.events.length + 1;
      const timestamp = input.timestamp ?? new Date().toISOString();
      const prev_hash = this.headHash;

      const eventBody = {
        seq,
        timestamp,
        type: input.type,
        ...(input.origin !== undefined ? { origin: input.origin } : {}),
        payload: input.payload,
      };

      const event_hash = await computeChainedEventHash(prev_hash, eventBody);
      const signature = await this.primarySigner.signBytes(event_hash);

      const signedEvent: SignedAuditEvent = {
        ...eventBody,
        prev_hash,
        event_hash,
        signature,
      };

      this.events.push(signedEvent);
      this.headHash = event_hash;
      return signedEvent;
    });

    this.appendQueue = task.catch(() => undefined);
    return task;
  }

  public async exportReceipt(params: {
    readonly finalState: DealReceipt['final_state'];
    readonly winnerOrigin: PinnedOrigin | null;
  }): Promise<DealReceipt> {
    await this.appendQueue;

    const events = this.getEvents();
    const keys: ReceiptPublicKeyEntry[] = this.envelopeSigners.map((s) =>
      s.getPublicKeyEntry(),
    );

    const envelopeHash = await sha256Hex(
      canonicalizeJson(
        buildEnvelopeDigestInput({
          receipt_version: '2.0',
          session_id: this.sessionId,
          event_key_id: this.primarySigner.keyId,
          keys,
          mandate_hash: this.mandateHash,
          sly_data_disclosed: this.slyDataDisclosed,
          final_state: params.finalState,
          winner_origin: params.winnerOrigin,
          event_count: events.length,
          head_hash: this.headHash,
        }),
      ),
    );

    const signatures: ReceiptEnvelopeSignature[] = [];
    for (const signer of this.envelopeSigners) {
      const signingPayload = buildEnvelopeSigningPayload({
        envelopeHash,
        alg: signer.alg,
        keyId: signer.keyId,
      });
      const value = await signer.signBytes(signingPayload);
      signatures.push({
        alg: signer.alg,
        key_id: signer.keyId,
        value,
      });
    }

    return {
      receipt_version: '2.0',
      session_id: this.sessionId,
      event_key_id: this.primarySigner.keyId,
      keys,
      mandate_hash: this.mandateHash,
      sly_data_disclosed: this.slyDataDisclosed,
      events,
      final_state: params.finalState,
      winner_origin: params.winnerOrigin,
      signatures,
    };
  }
}

/**
 * Offline cryptographic verifier for DealReceipt v2.0.
 * Enforces verifier-owned policy, rejects duplicate keys/algorithms, rejects unused keys,
 * binds keys[] and event_key_id inside envelope_hash, and verifies domain-separated signatures.
 */
export async function verifyDealReceipt(
  receipt: DealReceipt,
  options?: VerifyReceiptOptions,
): Promise<ReceiptVerificationResult> {
  const policy: ReceiptVerificationPolicy = options?.policy ?? 'ecdsa-p256';
  const requiredAlgs = options?.requiredAlgorithms ?? POLICY_REQUIRED_ALGS[policy];

  if (!receipt || typeof receipt !== 'object') {
    return { valid: false, failedAtSeq: null, reason: 'Receipt must be a JSON object.' };
  }

  if (receipt.receipt_version !== '2.0') {
    return {
      valid: false,
      failedAtSeq: null,
      reason: `Unsupported receipt_version "${String(receipt.receipt_version)}". Expected "2.0".`,
    };
  }

  if (!isNonEmptyReadonlyArray(receipt.keys)) {
    return { valid: false, failedAtSeq: null, reason: 'Receipt keys[] must be a non-empty array.' };
  }

  const keyMap = new Map<string, ReceiptPublicKeyEntry>();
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

  const eventKeyEntry = keyMap.get(receipt.event_key_id)!;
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

  let eventPublicKey: CryptoKey;
  try {
    eventPublicKey = await importPublicKeyJwk(eventKeyEntry.public_key);
  } catch (err) {
    return {
      valid: false,
      failedAtSeq: null,
      reason: `Invalid ECDSA P-256 event public key: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (!isNonEmptyReadonlyArray(receipt.events)) {
    return {
      valid: false,
      failedAtSeq: null,
      reason: 'Receipt contains no audit events.',
    };
  }

  if (!isNonEmptyReadonlyArray(receipt.signatures)) {
    return {
      valid: false,
      failedAtSeq: null,
      reason: 'Receipt signatures[] must be a non-empty array.',
    };
  }

  // Structural checks on signatures[] and unused-key rejection BEFORE crypto work
  const seenSigAlgs = new Set<string>();
  const seenSigKeyIds = new Set<string>();
  const referencedKeyIds = new Set<string>([receipt.event_key_id]);

  for (const sig of receipt.signatures) {
    if (
      !sig ||
      typeof sig !== 'object' ||
      typeof sig.alg !== 'string' ||
      typeof sig.key_id !== 'string' ||
      typeof sig.value !== 'string' ||
      sig.value.length < 16
    ) {
      return {
        valid: false,
        failedAtSeq: null,
        reason: 'Malformed entry in receipt.signatures[].',
      };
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
        reason: `Algorithm substitution detected: signature alg "${sig.alg}" does not match key "${sig.key_id}" alg "${keyEntry.alg}".`,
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

  // Verify linear event hash chain + per-event ECDSA signatures
  let expectedPrevHash: Sha256Hex = GENESIS_HASH;

  for (let i = 0; i < receipt.events.length; i++) {
    const event = receipt.events[i]!;
    const expectedSeq = i + 1;

    if (event.seq !== expectedSeq) {
      return {
        valid: false,
        failedAtSeq: event.seq ?? expectedSeq,
        reason: `Sequence mismatch at index ${i}: expected seq ${expectedSeq}, got ${String(event.seq)}.`,
      };
    }

    if (event.prev_hash !== expectedPrevHash) {
      return {
        valid: false,
        failedAtSeq: event.seq,
        reason: `Hash chain broken at seq ${event.seq}: prev_hash does not match previous event_hash.`,
      };
    }

    let recomputedHash: Sha256Hex;
    try {
      recomputedHash = await computeChainedEventHash(event.prev_hash, {
        seq: event.seq,
        timestamp: event.timestamp,
        type: event.type,
        ...(event.origin !== undefined ? { origin: event.origin } : {}),
        payload: event.payload,
      });
    } catch (err) {
      return {
        valid: false,
        failedAtSeq: event.seq,
        reason: `Canonicalization/hashing failed at seq ${event.seq}: ${err instanceof Error ? err.message : String(err)}`,
      };
    }

    if (recomputedHash !== event.event_hash) {
      return {
        valid: false,
        failedAtSeq: event.seq,
        reason: `Tampering detected at seq ${event.seq}: recomputed SHA-256 does not match event_hash.`,
      };
    }

    const sigValid = await verifyEcdsaP256(eventPublicKey, event.signature, event.event_hash);
    if (!sigValid) {
      return {
        valid: false,
        failedAtSeq: event.seq,
        reason: `Invalid ECDSA P-256 signature at seq ${event.seq}.`,
      };
    }

    expectedPrevHash = event.event_hash;
  }

  // Recompute envelope_hash (explicitly including keys[] and event_key_id)
  const envelopeHash = await sha256Hex(
    canonicalizeJson(
      buildEnvelopeDigestInput({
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
    ),
  );

  // Verify every envelope signature over its domain-separated payload
  const verifiedAlgorithms: ReceiptSignatureAlg[] = [];
  for (const sig of receipt.signatures) {
    const keyEntry = keyMap.get(sig.key_id)!;
    const signingPayload = buildEnvelopeSigningPayload({
      envelopeHash,
      alg: sig.alg,
      keyId: sig.key_id,
    });

    let ok = false;
    if (sig.alg === 'ECDSA-P256-SHA256') {
      if (keyEntry.format !== 'jwk' || !isEcP256Jwk(keyEntry.public_key)) {
        return {
          valid: false,
          failedAtSeq: null,
          reason: `Key "${sig.key_id}" is not a valid ECDSA-P256-SHA256 JWK.`,
        };
      }
      const envPub = await importPublicKeyJwk(keyEntry.public_key);
      ok = await verifyEcdsaP256(envPub, sig.value as Base64Signature, signingPayload);
    } else {
      const customVerifier = options?.customVerifiers?.[sig.alg];
      if (!customVerifier) {
        return {
          valid: false,
          failedAtSeq: null,
          reason: `Unsupported envelope signature algorithm "${sig.alg}" in this verifier runtime.`,
        };
      }
      ok = await customVerifier(keyEntry, sig, signingPayload);
    }

    if (!ok) {
      return {
        valid: false,
        failedAtSeq: null,
        reason: `Receipt envelope tampered: invalid "${sig.alg}" signature for key_id "${sig.key_id}".`,
      };
    }

    verifiedAlgorithms.push(sig.alg);
  }

  // Enforce verifier-owned policy (downgrade protection)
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
    slyDataDisclosed: receipt.sly_data_disclosed,
    policy,
    verifiedAlgorithms,
  };
}
