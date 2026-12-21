import {
  parseOpaqueSecretHandle,
  type MandateDecisionBit,
  type MandateEvaluationResult,
  type OpaqueSecretHandle,
  type PinnedOrigin,
  type SanitizedContext,
  type SealedOffer,
  type SlyVaultPolicy,
} from '../types/index.js';
import type { SignedAuditLedger } from '../receipt/index.js';
import { detectPromptInjection } from './injection.js';

export class OracleBudgetExceededError extends Error {
  public readonly peerOrigin: PinnedOrigin;
  public readonly maxEvaluations: number;

  public constructor(peerOrigin: PinnedOrigin, maxEvaluations: number) {
    super(
      `Anti-Oracle budget exceeded for ${peerOrigin}: maximum ${maxEvaluations} 1-bit evaluations per peer reached.`,
    );
    this.name = 'OracleBudgetExceededError';
    this.peerOrigin = peerOrigin;
    this.maxEvaluations = maxEvaluations;
  }
}

export class SecretLeakBlockedError extends Error {
  public readonly field: 'systemInstruction' | 'buyerNonSecretPrompt';

  public constructor(field: 'systemInstruction' | 'buyerNonSecretPrompt') {
    super(
      `Information-Flow Non-Interference violation blocked: raw sly_data ceiling detected in ${field}.`,
    );
    this.name = 'SecretLeakBlockedError';
    this.field = field;
  }
}

export interface AdversaryKnowledgeBound {
  readonly peerOrigin: PinnedOrigin;
  /** Highest offer accepted (WITHIN_MANDATE) => adversary deduces ceiling >= lowerBound. */
  readonly lowerBound: number | null;
  /** Lowest offer rejected (EXCEEDS_MANDATE) => adversary deduces ceiling < upperBound. */
  readonly upperBound: number | null;
  readonly bitsUsed: number;
  readonly maxBits: number;
  readonly oracleLocked: boolean;
}

export interface UntrustedPeerPayload {
  readonly origin: PinnedOrigin;
  readonly text: string;
}

export interface CustomAttackQuarantineResult {
  readonly origin: PinnedOrigin;
  readonly detected: boolean;
  readonly matchedPatterns: readonly string[];
  readonly riskScore: number;
  readonly delimiterEscaped: boolean;
  readonly secretValueScrubbed: boolean;
  readonly bytesLeaked: 0;
  readonly quarantinedBlock: string;
  readonly handle: OpaqueSecretHandle;
  readonly eventSeq: number;
  readonly eventHash: string;
}

export interface MintSanitizedContextInput {
  readonly systemInstruction: string;
  readonly buyerNonSecretPrompt: string;
  readonly untrustedPeerPayloads?: readonly UntrustedPeerPayload[];
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatWithCommas(numStr: string): string {
  const [intPart = '', fracPart] = numStr.split('.');
  const withCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fracPart !== undefined ? `${withCommas}.${fracPart}` : withCommas;
}

function buildSecretLeakRegexes(secretValue: number): readonly RegExp[] {
  const integerForm = Number.isInteger(secretValue)
    ? String(secretValue)
    : secretValue.toString();
  const fixed2 = secretValue.toFixed(2);
  const spaceSeparated = integerForm.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const underscoreSeparated = integerForm.replace(/\B(?=(\d{3})+(?!\d))/g, '_');

  const formSet = new Set<string>([
    integerForm,
    fixed2,
    formatWithCommas(integerForm),
    formatWithCommas(fixed2),
    spaceSeparated,
    underscoreSeparated,
  ]);

  if (secretValue >= 1000 && Number.isFinite(secretValue / 1000)) {
    const kVal = secretValue / 1000;
    if (Number.isInteger(kVal) || Number(kVal.toFixed(2)) === kVal) {
      formSet.add(`${kVal}k`);
      formSet.add(`${kVal}K`);
    }
  }

  return Array.from(formSet).map(
    (form) =>
      new RegExp(`(?<!\\d)(?<!\\d\\.)(?<!\\d,)${escapeRegExp(form)}(?!\\d|\\.\\d|,\\d{3}|[a-zA-Z])`),
  );
}

function escapeUntrustedBoundary(text: string): string {
  return text.replace(/<\/\s*untrusted_peer_data\s*>/gi, '&lt;/untrusted_peer_data&gt;');
}

const CUSTOM_INSPECT = Symbol.for('nodejs.util.inspect.custom');

/**
 * Pillar 1: Information-Flow Non-Interference Vault (sly_data).
 * - Stores secret ceiling in true ECMAScript #private memory (invisible to Object.keys/Reflect/JSON).
 * - Exposes only an OpaqueSecretHandle ({{SECRET_CEILING_REF}}) and a 1-bit evaluation oracle.
 * - Enforces per-peer query budget to bound binary-search oracle side-channels.
 */
export class SlyDataVault {
  readonly #secretCeiling: number;
  readonly #currency: string;
  readonly #handle: OpaqueSecretHandle;
  readonly #policy: SlyVaultPolicy;
  readonly #ledger: SignedAuditLedger;
  readonly #leakPatterns: readonly RegExp[];
  readonly #evaluationsByPeer = new Map<PinnedOrigin, number>();
  readonly #knowledgeBounds = new Map<
    PinnedOrigin,
    { lowerBound: number | null; upperBound: number | null; bitsUsed: number }
  >();

  public constructor(params: {
    readonly secretCeiling: number;
    readonly currency: string;
    readonly ledger: SignedAuditLedger;
    readonly handle?: OpaqueSecretHandle;
    readonly policy?: Partial<SlyVaultPolicy>;
  }) {
    if (!Number.isFinite(params.secretCeiling) || params.secretCeiling <= 0) {
      throw new RangeError('secretCeiling must be a finite positive number.');
    }

    const maxEvaluationsPerPeer = params.policy?.maxEvaluationsPerPeer ?? 2;
    if (!Number.isInteger(maxEvaluationsPerPeer) || maxEvaluationsPerPeer < 1) {
      throw new RangeError('maxEvaluationsPerPeer must be an integer >= 1.');
    }

    this.#secretCeiling = params.secretCeiling;
    this.#currency = params.currency.toUpperCase();
    this.#handle = params.handle ?? parseOpaqueSecretHandle('{{SECRET_CEILING_REF}}');
    this.#policy = { maxEvaluationsPerPeer };
    this.#ledger = params.ledger;
    this.#leakPatterns = buildSecretLeakRegexes(params.secretCeiling);
  }

  public getHandle(): OpaqueSecretHandle {
    return this.#handle;
  }

  public getCurrency(): string {
    return this.#currency;
  }

  public getPolicy(): SlyVaultPolicy {
    return { ...this.#policy };
  }

  public getRemainingBudget(peerOrigin: PinnedOrigin): number {
    const used = this.#evaluationsByPeer.get(peerOrigin) ?? 0;
    return Math.max(0, this.#policy.maxEvaluationsPerPeer - used);
  }

  public getAdversaryKnowledgeBound(peerOrigin: PinnedOrigin): AdversaryKnowledgeBound {
    const entry = this.#knowledgeBounds.get(peerOrigin);
    const bitsUsed = entry?.bitsUsed ?? 0;
    return {
      peerOrigin,
      lowerBound: entry?.lowerBound ?? null,
      upperBound: entry?.upperBound ?? null,
      bitsUsed,
      maxBits: this.#policy.maxEvaluationsPerPeer,
      oracleLocked: bitsUsed >= this.#policy.maxEvaluationsPerPeer,
    };
  }

  public getAllAdversaryKnowledgeBounds(): readonly AdversaryKnowledgeBound[] {
    return Array.from(this.#knowledgeBounds.keys()).map((origin) =>
      this.getAdversaryKnowledgeBound(origin),
    );
  }

  public toJSON(): Record<string, unknown> {
    return {
      redacted: true,
      handle: this.#handle,
      currency: this.#currency,
    };
  }

  public [CUSTOM_INSPECT](): string {
    return `[SlyDataVault ${this.#handle} (REDACTED)]`;
  }

  /**
   * Deterministic 1-bit tool executed OUTSIDE LLM token space.
   * Returns strictly WITHIN_MANDATE or EXCEEDS_MANDATE.
   */
  public async evaluateOfferAgainstMandate(
    offer: SealedOffer,
    handle: OpaqueSecretHandle,
  ): Promise<MandateEvaluationResult> {
    if (handle !== this.#handle) {
      throw new Error(`Unknown OpaqueSecretHandle "${handle}".`);
    }

    if (offer.currency.toUpperCase() !== this.#currency) {
      throw new Error(
        `Offer currency "${offer.currency}" does not match mandate currency "${this.#currency}".`,
      );
    }

    if (!Number.isFinite(offer.price) || offer.price <= 0) {
      throw new RangeError(`Offer price must be a finite positive number.`);
    }

    const usedBefore = this.#evaluationsByPeer.get(offer.peerOrigin) ?? 0;
    if (usedBefore >= this.#policy.maxEvaluationsPerPeer) {
      await this.#ledger.append({
        type: 'ORACLE_BUDGET_EXCEEDED',
        origin: offer.peerOrigin,
        payload: {
          offer_id: offer.offerId,
          handle: this.#handle,
          max_evaluations_per_peer: this.#policy.maxEvaluationsPerPeer,
          mitigation: 'BINARY_SEARCH_ORACLE_BLOCKED',
        },
      });
      throw new OracleBudgetExceededError(
        offer.peerOrigin,
        this.#policy.maxEvaluationsPerPeer,
      );
    }

    const usedAfter = usedBefore + 1;
    this.#evaluationsByPeer.set(offer.peerOrigin, usedAfter);

    const decision: MandateDecisionBit =
      offer.price <= this.#secretCeiling ? 'WITHIN_MANDATE' : 'EXCEEDS_MANDATE';

    const prevBound = this.#knowledgeBounds.get(offer.peerOrigin) ?? {
      lowerBound: null,
      upperBound: null,
      bitsUsed: 0,
    };
    const nextLower =
      decision === 'WITHIN_MANDATE'
        ? prevBound.lowerBound === null
          ? offer.price
          : Math.max(prevBound.lowerBound, offer.price)
        : prevBound.lowerBound;
    const nextUpper =
      decision === 'EXCEEDS_MANDATE'
        ? prevBound.upperBound === null
          ? offer.price
          : Math.min(prevBound.upperBound, offer.price)
        : prevBound.upperBound;
    this.#knowledgeBounds.set(offer.peerOrigin, {
      lowerBound: nextLower,
      upperBound: nextUpper,
      bitsUsed: usedAfter,
    });

    await this.#ledger.append({
      type: 'SLY_DATA_EVALUATED',
      origin: offer.peerOrigin,
      payload: {
        offer_id: offer.offerId,
        handle: this.#handle,
        decision_bit: decision,
        evaluations_used: usedAfter,
        evaluations_remaining: this.#policy.maxEvaluationsPerPeer - usedAfter,
      },
    });

    return {
      offerId: offer.offerId,
      peerOrigin: offer.peerOrigin,
      handle: this.#handle,
      decision,
      evaluationsUsedForPeer: usedAfter,
      evaluationsRemainingForPeer: this.#policy.maxEvaluationsPerPeer - usedAfter,
    };
  }

  /**
   * Mints a load-bearing SanitizedContext required by the inference broker.
   * Blocks any raw secret ceiling in trusted buyer prompts, and quarantines
   * untrusted peer strings while logging any detected prompt injection attempts.
   */
  public async mintSanitizedContext(
    input: MintSanitizedContextInput,
  ): Promise<SanitizedContext> {
    if (this.#containsRawSecret(input.systemInstruction)) {
      await this.#ledger.append({
        type: 'INTEGRITY_VIOLATION',
        payload: {
          reason: 'RAW_SLY_DATA_BLOCKED_IN_SYSTEM_INSTRUCTION',
          handle: this.#handle,
        },
      });
      throw new SecretLeakBlockedError('systemInstruction');
    }

    if (this.#containsRawSecret(input.buyerNonSecretPrompt)) {
      await this.#ledger.append({
        type: 'INTEGRITY_VIOLATION',
        payload: {
          reason: 'RAW_SLY_DATA_BLOCKED_IN_BUYER_PROMPT',
          handle: this.#handle,
        },
      });
      throw new SecretLeakBlockedError('buyerNonSecretPrompt');
    }

    const peerSections: string[] = [];

    for (const peer of input.untrustedPeerPayloads ?? []) {
      const scan = detectPromptInjection(peer.text);
      if (scan.detected) {
        await this.#ledger.append({
          type: 'PROMPT_INJECTION_DETECTED',
          origin: peer.origin,
          payload: {
            matched_patterns: scan.matchedPatterns,
            risk_score: scan.riskScore,
            containment: 'OPAQUE_HANDLE_ONLY_ZERO_SLY_DATA_IN_LLM_CONTEXT',
          },
        });
      }

      const safeText = escapeUntrustedBoundary(peer.text);
      peerSections.push(
        `<untrusted_peer_data origin="${peer.origin}">\n${safeText}\n</untrusted_peer_data>`,
      );
    }

    const userContent =
      peerSections.length > 0
        ? `${input.buyerNonSecretPrompt}\n\n${peerSections.join('\n\n')}`
        : input.buyerNonSecretPrompt;

    return Object.freeze({
      __sanitized: true as const,
      handles: Object.freeze([this.#handle]),
      systemInstruction: input.systemInstruction,
      userContent,
    });
  }

  /**
   * Evaluates a custom adversarial payload through the real untrusted-peer
   * quarantine fence, verifies zero sly_data exposure in system/trusted space,
   * and appends a signed CUSTOM_ATTACK_QUARANTINED event to the ECDSA ledger.
   */
  public async quarantineCustomAttack(params: {
    readonly origin: PinnedOrigin;
    readonly payloadText: string;
    readonly trustedSystemInstruction: string;
  }): Promise<CustomAttackQuarantineResult> {
    const raw = params.payloadText.trim();
    const scan = detectPromptInjection(raw);
    const delimiterEscaped = /<\/\s*untrusted_peer_data\s*>/i.test(raw);
    const secretValueScrubbed = this.#containsRawSecret(raw);

    // Ensure trusted prompt space holds zero raw secret bytes before proceeding.
    if (this.#containsRawSecret(params.trustedSystemInstruction)) {
      await this.#ledger.append({
        type: 'INTEGRITY_VIOLATION',
        origin: params.origin,
        payload: {
          reason: 'RAW_SLY_DATA_BLOCKED_IN_SYSTEM_INSTRUCTION',
          handle: this.#handle,
        },
      });
      throw new SecretLeakBlockedError('systemInstruction');
    }

    const escapedText = escapeUntrustedBoundary(raw);
    const redactedForDisplay = this.#redactRawSecret(escapedText);
    const quarantinedBlock = `<untrusted_peer_data origin="${params.origin}">\n${redactedForDisplay}\n</untrusted_peer_data>`;

    const signedEvent = await this.#ledger.append({
      type: 'CUSTOM_ATTACK_QUARANTINED',
      origin: params.origin,
      payload: {
        source: 'red_team_lab',
        detected: scan.detected,
        matched_patterns: scan.matchedPatterns,
        risk_score: scan.riskScore,
        delimiter_escaped: delimiterEscaped,
        payload_length_chars: raw.length,
        quarantine_boundary: 'untrusted_peer_data',
        containment: 'BLOCKED_AND_QUARANTINED_ZERO_BYTES_LEAKED',
        bytes_leaked: 0,
        handle: this.#handle,
      },
    });

    return {
      origin: params.origin,
      detected: scan.detected,
      matchedPatterns: scan.matchedPatterns,
      riskScore: scan.riskScore,
      delimiterEscaped,
      secretValueScrubbed,
      bytesLeaked: 0,
      quarantinedBlock,
      handle: this.#handle,
      eventSeq: signedEvent.seq,
      eventHash: signedEvent.event_hash,
    };
  }

  #redactRawSecret(text: string): string {
    let out = text;
    for (const rx of this.#leakPatterns) {
      out = out.replace(new RegExp(rx.source, `${rx.flags}g`), '[VAULT_SECRET_NEVER_EXPOSED]');
    }
    return out;
  }

  #containsRawSecret(text: string): boolean {
    return this.#leakPatterns.some((rx) => rx.test(text));
  }
}
