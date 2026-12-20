import {
  GENESIS_HASH,
  parseSessionId,
  type AuditEventType,
  type BuyerMandateTerms,
  type DealReceipt,
  type PinnedOrigin,
  type SessionId,
  type Sha256Hex,
  type SignedAuditEvent,
} from '../types/index.js';
import {
  canonicalizeJson,
  generateNonExtractableIdentity,
  importPublicKeyJwk,
  sha256Hex,
  signEcdsaP256,
  verifyEcdsaP256,
  type NonExtractableSigningIdentity,
} from '../crypto/index.js';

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
  readonly receipt_version: '1.0';
  readonly session_id: SessionId;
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
    mandate_hash: params.mandate_hash,
    sly_data_disclosed: params.sly_data_disclosed,
    final_state: params.final_state,
    winner_origin: params.winner_origin,
    event_count: params.event_count,
    head_hash: params.head_hash,
  };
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

export class SignedAuditLedger {
  public readonly sessionId: SessionId;
  public readonly mandateHash: Sha256Hex;
  private readonly identity: NonExtractableSigningIdentity;
  private readonly events: SignedAuditEvent[] = [];
  private headHash: Sha256Hex = GENESIS_HASH;
  private slyDataDisclosed = false;
  private appendQueue: Promise<unknown> = Promise.resolve();

  private constructor(
    sessionId: SessionId,
    mandateHash: Sha256Hex,
    identity: NonExtractableSigningIdentity,
  ) {
    this.sessionId = sessionId;
    this.mandateHash = mandateHash;
    this.identity = identity;
  }

  public static async create(params: {
    readonly mandateTerms: BuyerMandateTerms;
    readonly sessionId?: SessionId;
  }): Promise<SignedAuditLedger> {
    const sessionId = params.sessionId ?? parseSessionId(globalThis.crypto.randomUUID());
    const mandateHash = await sha256Hex(canonicalizeJson(params.mandateTerms));
    const identity = await generateNonExtractableIdentity();

    const ledger = new SignedAuditLedger(sessionId, mandateHash, identity);
    await ledger.append({
      type: 'SESSION_INITIALIZED',
      payload: {
        mandate_hash: mandateHash,
        key_extractable: identity.privateKey.extractable,
      },
    });
    return ledger;
  }

  public getPublicKeyJwk() {
    return this.identity.publicKeyJwk;
  }

  public getPrivateKeyHandleForAudit(): CryptoKey {
    return this.identity.privateKey;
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
      const signature = await signEcdsaP256(this.identity.privateKey, event_hash);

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
    // Wait for any in-flight event appends before sealing the envelope
    await this.appendQueue;

    const events = this.getEvents();
    const envelopeHash = await sha256Hex(
      canonicalizeJson(
        buildEnvelopeDigestInput({
          receipt_version: '1.0',
          session_id: this.sessionId,
          mandate_hash: this.mandateHash,
          sly_data_disclosed: this.slyDataDisclosed,
          final_state: params.finalState,
          winner_origin: params.winnerOrigin,
          event_count: events.length,
          head_hash: this.headHash,
        }),
      ),
    );
    const receipt_signature = await signEcdsaP256(this.identity.privateKey, envelopeHash);

    return {
      receipt_version: '1.0',
      session_id: this.sessionId,
      public_key_jwk: this.identity.publicKeyJwk,
      mandate_hash: this.mandateHash,
      sly_data_disclosed: this.slyDataDisclosed,
      events,
      final_state: params.finalState,
      winner_origin: params.winnerOrigin,
      receipt_signature,
    };
  }
}

export async function verifyDealReceipt(
  receipt: DealReceipt,
): Promise<ReceiptVerificationResult> {
  if (!receipt || typeof receipt !== 'object') {
    return { valid: false, failedAtSeq: null, reason: 'Receipt must be a JSON object.' };
  }

  if (receipt.receipt_version !== '1.0') {
    return {
      valid: false,
      failedAtSeq: null,
      reason: `Unsupported receipt_version "${String(receipt.receipt_version)}".`,
    };
  }

  if (!Array.isArray(receipt.events) || receipt.events.length === 0) {
    return {
      valid: false,
      failedAtSeq: null,
      reason: 'Receipt contains no audit events.',
    };
  }

  let publicKey: CryptoKey;
  try {
    publicKey = await importPublicKeyJwk(receipt.public_key_jwk);
  } catch (err) {
    return {
      valid: false,
      failedAtSeq: null,
      reason: `Invalid ECDSA P-256 public key JWK: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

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

    const sigValid = await verifyEcdsaP256(publicKey, event.signature, event.event_hash);
    if (!sigValid) {
      return {
        valid: false,
        failedAtSeq: event.seq,
        reason: `Invalid ECDSA P-256 signature at seq ${event.seq}.`,
      };
    }

    expectedPrevHash = event.event_hash;
  }

  // Seal check: verify top-level envelope metadata against receipt_signature
  if (typeof receipt.receipt_signature !== 'string' || receipt.receipt_signature.length < 16) {
    return {
      valid: false,
      failedAtSeq: null,
      reason: 'Missing or malformed top-level receipt_signature.',
    };
  }

  const envelopeHash = await sha256Hex(
    canonicalizeJson(
      buildEnvelopeDigestInput({
        receipt_version: receipt.receipt_version,
        session_id: receipt.session_id,
        mandate_hash: receipt.mandate_hash,
        sly_data_disclosed: receipt.sly_data_disclosed,
        final_state: receipt.final_state,
        winner_origin: receipt.winner_origin,
        event_count: receipt.events.length,
        head_hash: expectedPrevHash,
      }),
    ),
  );

  const envelopeValid = await verifyEcdsaP256(
    publicKey,
    receipt.receipt_signature,
    envelopeHash,
  );
  if (!envelopeValid) {
    return {
      valid: false,
      failedAtSeq: null,
      reason:
        'Receipt envelope tampered: top-level metadata does not match ECDSA receipt_signature.',
    };
  }

  return {
    valid: true,
    sessionId: receipt.session_id,
    eventCount: receipt.events.length,
    headHash: expectedPrevHash,
    slyDataDisclosed: receipt.sly_data_disclosed,
  };
}
