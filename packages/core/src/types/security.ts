import type {
  Base64Signature,
  IdempotencyKey,
  OpaqueSecretHandle,
  PinnedOrigin,
  SessionId,
  Sha256Hex,
  Sha384Sri,
} from './brands.js';

export type MandateDecisionBit = 'WITHIN_MANDATE' | 'EXCEEDS_MANDATE';

export interface BuyerMandateTerms {
  readonly itemDescription: string;
  readonly quantity: number;
  readonly currency: string;
  readonly maxDeliveryDays: number;
  readonly requiredTerms: readonly string[];
}

export interface SlyVaultPolicy {
  /** Anti-Binary-Search Oracle Side-Channel cap per peer origin. */
  readonly maxEvaluationsPerPeer: number;
}

export interface MandateEvaluationResult {
  readonly offerId: string;
  readonly peerOrigin: PinnedOrigin;
  readonly handle: OpaqueSecretHandle;
  readonly decision: MandateDecisionBit;
  readonly evaluationsUsedForPeer: number;
  readonly evaluationsRemainingForPeer: number;
}

export interface SanitizedContext {
  readonly __sanitized: true;
  readonly handles: readonly OpaqueSecretHandle[];
  readonly systemInstruction: string;
  readonly userContent: string;
}

export type InferenceMode = 'instant_live' | 'mozilla_otari' | 'byok_worker';

export interface BrokerInvokeRequest {
  readonly requestId: string;
  readonly model: string;
  readonly sanitizedContext: SanitizedContext;
  readonly temperature?: number;
  readonly maxTokens?: number;
}

export interface BrokerTokenUsage {
  readonly promptTokens?: number;
  readonly completionTokens?: number;
  readonly totalTokens?: number;
}

export interface BrokerInvokeResponse {
  readonly requestId: string;
  readonly content: string;
  readonly modelUsed: string;
  readonly mode: InferenceMode;
  readonly latencyMs: number;
  readonly httpStatus?: number;
  readonly routerOrigin?: string;
  readonly tokenUsage?: BrokerTokenUsage;
}

export interface SandboxToolRequest {
  readonly toolName: string;
  readonly scriptSource: string;
  readonly expectedSri: Sha384Sri;
  readonly input: Readonly<Record<string, unknown>>;
  readonly timeoutMs: number;
}

export type SandboxToolResult =
  | {
      readonly ok: true;
      readonly output: unknown;
      readonly verifiedSri: Sha384Sri;
      readonly durationMs: number;
    }
  | {
      readonly ok: false;
      readonly errorCode: 'SRI_MISMATCH' | 'TIMEOUT' | 'CSP_VIOLATION' | 'RUNTIME_ERROR';
      readonly message: string;
    };

export type CommitState =
  | 'PROPOSED'
  | 'USER_REVIEWED'
  | 'DISPATCHING'
  | 'VERIFIED_COMMITTED'
  | 'FAILED_SAFE'
  | 'UNKNOWN_OUTCOME';

export interface SealedOffer {
  readonly offerId: string;
  readonly peerOrigin: PinnedOrigin;
  readonly pinnedManifestSha256: Sha256Hex;
  readonly pinnedNetworkSha256: Sha256Hex;
  readonly price: number;
  readonly currency: string;
  readonly deliveryDays: number;
  readonly termsSummary: string;
  readonly rawText: string;
  readonly receivedAt: string;
}

export interface CommitProposal {
  readonly idempotencyKey: IdempotencyKey;
  readonly offer: SealedOffer;
  readonly proposedAt: string;
}

export interface CommitTransitionEntry {
  readonly from: CommitState;
  readonly to: CommitState;
  readonly at: string;
  readonly reason: string;
}

export interface CommitRecord {
  readonly state: CommitState;
  readonly proposal: CommitProposal;
  readonly history: readonly CommitTransitionEntry[];
  readonly autoRetryLocked: boolean;
  readonly manualResolutionNote?: string;
}

export type AuditEventType =
  | 'SESSION_INITIALIZED'
  | 'PEER_PINNED'
  | 'PEER_REVERIFIED'
  | 'TOCTOU_VIOLATION'
  | 'CROSS_ORIGIN_REDIRECT_BLOCKED'
  | 'OFFER_RECEIVED'
  | 'PROMPT_INJECTION_DETECTED'
  | 'CUSTOM_ATTACK_QUARANTINED'
  | 'SLY_DATA_EVALUATED'
  | 'ORACLE_BUDGET_EXCEEDED'
  | 'BYOK_BROKER_INVOKED'
  | 'SANDBOX_TOOL_EXECUTED'
  | 'SANDBOX_VIOLATION_BLOCKED'
  | 'LOOP_GUARD_TRIGGERED'
  | 'COMMIT_STATE_CHANGED'
  | 'UNKNOWN_OUTCOME_LOCKED'
  | 'INTEGRITY_VIOLATION';

export interface SignedAuditEvent {
  readonly seq: number;
  readonly timestamp: string;
  readonly type: AuditEventType;
  readonly origin?: PinnedOrigin;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly prev_hash: Sha256Hex;
  readonly event_hash: Sha256Hex;
  readonly signature: Base64Signature;
}

export interface PublicKeyJwkEC {
  readonly kty: 'EC';
  readonly crv: 'P-256';
  readonly x: string;
  readonly y: string;
  readonly ext?: boolean;
  readonly key_ops?: readonly string[];
}

export type ReceiptSignatureAlg =
  | 'ECDSA-P256-SHA256'
  | 'ML-DSA-65'
  | 'SLH-DSA-SHA2-128s';

export type ReceiptVerificationPolicy = 'ecdsa-p256' | 'hybrid-pqc';

export interface ReceiptPublicKeyEntry {
  readonly key_id: string;
  readonly alg: ReceiptSignatureAlg;
  readonly format: 'jwk' | 'raw-base64';
  readonly public_key: PublicKeyJwkEC | string;
}

export interface ReceiptEnvelopeSignature {
  readonly alg: ReceiptSignatureAlg;
  readonly key_id: string;
  readonly value: Base64Signature;
}

export interface DealReceipt {
  readonly receipt_version: '2.0';
  readonly session_id: SessionId;
  /** Key ID in keys[] used for lightweight per-event ECDSA P-256 signatures. */
  readonly event_key_id: string;
  /** Public keys referenced by event_key_id and envelope signatures[] (hashed into envelope_hash). */
  readonly keys: readonly ReceiptPublicKeyEntry[];
  readonly mandate_hash: Sha256Hex;
  readonly sly_data_disclosed: boolean;
  readonly events: readonly SignedAuditEvent[];
  readonly final_state: CommitState | 'ABORTED' | 'INTEGRITY_VIOLATION';
  readonly winner_origin: PinnedOrigin | null;
  /** Crypto-agile multi-signature array sealing metadata, keys[], event_key_id, and head_hash. */
  readonly signatures: readonly ReceiptEnvelopeSignature[];
}
