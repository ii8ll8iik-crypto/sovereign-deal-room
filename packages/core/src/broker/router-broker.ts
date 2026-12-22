import {
  parsePinnedOrigin,
  type InferenceMode,
  type PinnedOrigin,
  type SanitizedContext,
} from '../types/index.js';
import {
  NSDEPLOY_LLM_ROUTE_HEADER,
  OTARI_HOSTED_BASE_URL,
  OTARI_RECOMMENDED_MODEL,
} from '../manifest/constants.js';
import type { SignedAuditLedger } from '../receipt/index.js';
import type {
  BrokerCommandMessage,
  BrokerErrorCode,
  BrokerReplyMessage,
  BrokerToolCall,
  GroundedBrokerInvokeRequest,
  GroundedBrokerInvokeResponse,
  InferenceTransport,
} from './protocol.js';

export type BrokerFetchLike = (
  input: string | URL,
  init?: RequestInit,
) => Promise<Response>;

export class BrokerSecurityError extends Error {
  public readonly errorCode: BrokerErrorCode;

  public constructor(errorCode: BrokerErrorCode, message: string) {
    super(message);
    this.name = 'BrokerSecurityError';
    this.errorCode = errorCode;
  }
}

const FORBIDDEN_OVERRIDE_KEYS = [
  'routerUrl',
  'router_url',
  'baseUrl',
  'base_url',
  'endpoint',
  'apiKey',
  'api_key',
  'authorization',
  'headers',
] as const;

const CUSTOM_INSPECT = Symbol.for('nodejs.util.inspect.custom');

export function normalizeChatCompletionsEndpoint(rawBaseUrl: string): {
  readonly endpointUrl: string;
  readonly pinnedOrigin: PinnedOrigin;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawBaseUrl.trim());
  } catch {
    throw new BrokerSecurityError(
      'INVALID_ROUTER_URL',
      `Invalid router base URL "${rawBaseUrl}".`,
    );
  }

  let pinnedOrigin: PinnedOrigin;
  try {
    pinnedOrigin = parsePinnedOrigin(parsed.origin);
  } catch (err) {
    throw new BrokerSecurityError(
      'INVALID_ROUTER_URL',
      err instanceof Error ? err.message : String(err),
    );
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  const finalPath = cleanPath.endsWith('/chat/completions')
    ? cleanPath
    : `${cleanPath}/chat/completions`;

  return {
    endpointUrl: `${pinnedOrigin}${finalPath}`,
    pinnedOrigin,
  };
}

export function scrubSecretText(text: string, secretKey: string): string {
  let sanitized = text.replace(/Bearer\s+[A-Za-z0-9._\-+/=]+/gi, 'Bearer [REDACTED_SECRET]');
  if (secretKey.length > 0) {
    sanitized = sanitized.replaceAll(secretKey, '[REDACTED_SECRET]');
  }
  return sanitized;
}

function isRuntimeSanitizedContext(value: unknown): value is SanitizedContext {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    candidate.__sanitized === true &&
    Array.isArray(candidate.handles) &&
    typeof candidate.systemInstruction === 'string' &&
    typeof candidate.userContent === 'string'
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function extractChatCompletionToolCalls(body: unknown): readonly BrokerToolCall[] {
  if (!body || typeof body !== 'object') return [];
  const choices = (body as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return [];
  const first = choices[0] as { message?: { tool_calls?: unknown } } | undefined;
  const rawCalls = first?.message?.tool_calls;
  if (!Array.isArray(rawCalls)) return [];
  const parsed: BrokerToolCall[] = [];
  for (const item of rawCalls) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as {
      id?: unknown;
      extra_content?: unknown;
      thought_signature?: unknown;
      function?: { name?: unknown; arguments?: unknown; thought_signature?: unknown };
    };
    if (typeof rec.function?.name === 'string') {
      const thoughtSignature =
        typeof rec.thought_signature === 'string' && rec.thought_signature.length > 0
          ? rec.thought_signature
          : typeof rec.function.thought_signature === 'string' &&
              rec.function.thought_signature.length > 0
            ? rec.function.thought_signature
            : undefined;
      parsed.push({
        id: typeof rec.id === 'string' ? rec.id : `call_${parsed.length + 1}`,
        name: rec.function.name,
        argumentsJson:
          typeof rec.function.arguments === 'string'
            ? rec.function.arguments
            : JSON.stringify(rec.function.arguments ?? {}),
        ...(isPlainObject(rec.extra_content) ? { extraContent: rec.extra_content } : {}),
        ...(thoughtSignature !== undefined ? { thoughtSignature } : {}),
      });
    }
  }
  return parsed;
}

function extractMessageExtraContent(body: unknown): Readonly<Record<string, unknown>> | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const choices = (body as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return undefined;
  const first = choices[0] as { message?: { extra_content?: unknown } } | undefined;
  return isPlainObject(first?.message?.extra_content) ? first.message.extra_content : undefined;
}

function extractTokenUsage(body: unknown): {
  readonly promptTokens?: number;
  readonly completionTokens?: number;
  readonly totalTokens?: number;
} | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const usage = (body as { usage?: unknown }).usage;
  if (!usage || typeof usage !== 'object') return undefined;
  const rec = usage as {
    prompt_tokens?: unknown;
    completion_tokens?: unknown;
    total_tokens?: unknown;
  };
  const promptTokens = typeof rec.prompt_tokens === 'number' ? rec.prompt_tokens : undefined;
  const completionTokens =
    typeof rec.completion_tokens === 'number' ? rec.completion_tokens : undefined;
  const totalTokens = typeof rec.total_tokens === 'number' ? rec.total_tokens : undefined;
  if (promptTokens === undefined && completionTokens === undefined && totalTokens === undefined) {
    return undefined;
  }
  return {
    ...(promptTokens !== undefined ? { promptTokens } : {}),
    ...(completionTokens !== undefined ? { completionTokens } : {}),
    ...(totalTokens !== undefined ? { totalTokens } : {}),
  };
}

function extractReportedModel(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const raw = (body as { model?: unknown }).model;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function extractChatCompletionText(body: unknown): string {
  if (!body || typeof body !== 'object') {
    throw new Error('Malformed OpenAI-compatible completion payload.');
  }
  const choices = (body as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    throw new Error('Router response contained zero choices.');
  }
  const first = choices[0] as
    | {
        finish_reason?: unknown;
        message?: {
          content?: unknown;
          reasoning?: unknown;
          reasoning_content?: unknown;
        };
      }
    | undefined;
  const content = first?.message?.content;
  const reasoning =
    typeof first?.message?.reasoning === 'string' && first.message.reasoning.length > 0
      ? first.message.reasoning
      : typeof first?.message?.reasoning_content === 'string' &&
          first.message.reasoning_content.length > 0
        ? first.message.reasoning_content
        : undefined;

  if (typeof content === 'string' && content.length > 0) {
    return content;
  }
  if (Array.isArray(content)) {
    const joined = content
      .map((part) =>
        part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string'
          ? (part as { text: string }).text
          : '',
      )
      .join('');
    if (joined.length > 0 || reasoning === undefined) {
      return joined;
    }
  }
  if (reasoning !== undefined) {
    const finishHint =
      typeof first?.finish_reason === 'string' ? ` (finish_reason=${first.finish_reason})` : '';
    throw new Error(
      `Model returned empty content with reasoning output — reasoning_tokens exhausted max_tokens${finishHint}. Increase max_tokens or switch to a non-reasoning model.`,
    );
  }
  if (typeof content === 'string') {
    return content;
  }
  throw new Error('Router choice message did not contain text content.');
}

/**
 * Isolated Capability-Broker core designed to live inside a dedicated Web Worker
 * (router-broker.worker.ts). Keeps the BYOK credential in #private memory so peers,
 * prompts, error messages, and logs never observe it.
 *
 * Threat boundary (MVP Profile 0.3 §4): isolates keys from loaded peer sites,
 * agent contexts, traces, and accidental logs; host page XSS remains mitigated via
 * strict host CSP and minimal third-party scripts.
 */
const TRANSIENT_HTTP_STATUSES = new Set([429, 502, 503, 504]);
const MAX_TRANSIENT_ATTEMPTS = 3;
const DEFAULT_RETRY_BASE_DELAY_MS = 1_200;
const MAX_RETRY_AFTER_MS = 5_000;

function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;
  const numericSec = Number(trimmed);
  if (Number.isFinite(numericSec) && numericSec >= 0) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.round(numericSec * 1_000));
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.max(0, dateMs - Date.now()));
  }
  return null;
}

function computeRetryDelayMs(
  attempt: number,
  baseDelayMs: number,
  retryAfterHeader: string | null,
): number {
  const fromHeader = parseRetryAfterMs(retryAfterHeader);
  if (fromHeader !== null) {
    return fromHeader;
  }
  if (baseDelayMs <= 0) return 0;
  // Default schedule: 1200ms after attempt 1, 2800ms after attempt 2
  const scaled =
    attempt === 1 ? baseDelayMs : Math.round(baseDelayMs * (2_800 / 1_200));
  return Math.min(MAX_RETRY_AFTER_MS, scaled);
}

function sleepWithAbort(delayMs: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    const err = new Error('The operation was aborted.');
    err.name = 'AbortError';
    return Promise.reject(err);
  }
  if (delayMs <= 0) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      const err = new Error('The operation was aborted.');
      err.name = 'AbortError';
      reject(err);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export class CapabilityBrokerCore {
  #apiKey = '';
  #mode: Exclude<InferenceMode, 'instant_live'> | null = null;
  #pinnedOrigin: PinnedOrigin | null = null;
  #endpointUrl: string | null = null;
  #defaultModel: string | null = null;
  #timeoutMs = 30_000;
  readonly #fetchImpl: BrokerFetchLike;
  readonly #retryBaseDelayMs: number;

  public constructor(options?: {
    readonly fetchImpl?: BrokerFetchLike;
    readonly retryBaseDelayMs?: number;
  }) {
    this.#fetchImpl =
      options?.fetchImpl ??
      ((input, init) => globalThis.fetch(input, init));
    this.#retryBaseDelayMs =
      options?.retryBaseDelayMs !== undefined && Number.isFinite(options.retryBaseDelayMs)
        ? Math.max(0, options.retryBaseDelayMs)
        : DEFAULT_RETRY_BASE_DELAY_MS;
  }

  public toJSON(): Record<string, unknown> {
    return {
      redacted: true,
      initialized: this.#endpointUrl !== null,
      mode: this.#mode,
      pinnedOrigin: this.#pinnedOrigin,
      defaultModel: this.#defaultModel,
    };
  }

  public [CUSTOM_INSPECT](): string {
    return `[CapabilityBrokerCore origin=${this.#pinnedOrigin ?? 'uninitialized'} (KEY REDACTED)]`;
  }

  public async handleMessage(message: BrokerCommandMessage): Promise<BrokerReplyMessage> {
    if (message.kind === 'INIT') {
      const normalized = normalizeChatCompletionsEndpoint(message.routerBaseUrl);
      const trimmedKey = message.apiKey.trim();
      if (!trimmedKey) {
        throw new BrokerSecurityError(
          'INVALID_ROUTER_URL',
          'BYOK / Otari API key is required to initialize the capability broker.',
        );
      }
      this.#mode = message.mode;
      this.#pinnedOrigin = normalized.pinnedOrigin;
      this.#endpointUrl = normalized.endpointUrl;
      this.#defaultModel = message.defaultModel.trim() || OTARI_RECOMMENDED_MODEL;
      this.#apiKey = trimmedKey;
      this.#timeoutMs = message.timeoutMs ?? 30_000;

      return {
        kind: 'READY',
        mode: this.#mode,
        pinnedOrigin: this.#pinnedOrigin,
        defaultModel: this.#defaultModel,
      };
    }

    if (message.kind === 'GET_STATUS') {
      return {
        kind: 'STATUS',
        requestId: message.requestId,
        initialized: this.#endpointUrl !== null,
        mode: this.#mode,
        pinnedOrigin: this.#pinnedOrigin,
        defaultModel: this.#defaultModel,
      };
    }

    if (message.kind === 'DESTROY') {
      this.#apiKey = '';
      this.#endpointUrl = null;
      this.#pinnedOrigin = null;
      this.#defaultModel = null;
      this.#mode = null;
      return { kind: 'DESTROYED', requestId: message.requestId };
    }

    return this.#handleInvoke(message.request);
  }

  async #handleInvoke(request: GroundedBrokerInvokeRequest): Promise<BrokerReplyMessage> {
    const reqRecord = request as unknown as Record<string, unknown>;
    const requestId =
      typeof reqRecord.requestId === 'string' && reqRecord.requestId.length > 0
        ? reqRecord.requestId
        : 'unknown';

    if (!this.#endpointUrl || !this.#pinnedOrigin || !this.#mode || !this.#apiKey) {
      return {
        kind: 'INVOKE_RESULT',
        ok: false,
        requestId,
        errorCode: 'NOT_INITIALIZED',
        message: 'Capability broker is not initialized.',
      };
    }

    // Fail closed if any untrusted peer or caller attempts to override router/key fields
    for (const forbidden of FORBIDDEN_OVERRIDE_KEYS) {
      if (forbidden in reqRecord && reqRecord[forbidden] !== undefined) {
        return {
          kind: 'INVOKE_RESULT',
          ok: false,
          requestId,
          errorCode: 'ROUTER_OVERRIDE_BLOCKED',
          message: `Security policy rejected forbidden override field "${forbidden}". Peers cannot alter the caller router or credentials.`,
        };
      }
    }

    if (!isRuntimeSanitizedContext(reqRecord.sanitizedContext)) {
      return {
        kind: 'INVOKE_RESULT',
        ok: false,
        requestId,
        errorCode: 'UNSANITIZED_CONTEXT',
        message: 'Broker accepts strictly SanitizedContext minted by SlyDataVault.',
      };
    }

    const ctx = reqRecord.sanitizedContext;
    const model =
      typeof request.model === 'string' && request.model.trim().length > 0
        ? request.model.trim()
        : this.#defaultModel!;

    const controller = new AbortController();
    const timer: ReturnType<typeof setTimeout> = setTimeout(
      () => controller.abort(),
      this.#timeoutMs,
    );
    const startMs = Date.now();

    const requestBody = JSON.stringify({
      model,
      messages: [
        { role: 'system', content: ctx.systemInstruction },
        { role: 'user', content: ctx.userContent },
        ...(request.conversation
          ? request.conversation.map((m) => {
              if (m.role === 'assistant') {
                return {
                  role: 'assistant',
                  content: m.content ?? '',
                  ...(m.extraContent ? { extra_content: m.extraContent } : {}),
                  ...(m.toolCalls && m.toolCalls.length > 0
                    ? {
                        tool_calls: m.toolCalls.map((tc) => ({
                          id: tc.id,
                          type: 'function',
                          ...(tc.extraContent ? { extra_content: tc.extraContent } : {}),
                          ...(tc.thoughtSignature
                            ? { thought_signature: tc.thoughtSignature }
                            : {}),
                          function: {
                            name: tc.name,
                            arguments: tc.argumentsJson,
                          },
                        })),
                      }
                    : {}),
                };
              }
              if (m.role === 'tool') {
                return {
                  role: 'tool',
                  tool_call_id: m.toolCallId ?? '',
                  name: m.name ?? '',
                  content: m.content ?? '',
                };
              }
              return {
                role: 'user',
                content: m.content ?? '',
              };
            })
          : (request.toolResults ?? []).map((tr) => ({
              role: 'tool',
              tool_call_id: tr.toolCallId,
              name: tr.name,
              content: tr.content,
            }))),
      ],
      ...(request.tools && request.tools.length > 0
        ? {
            tools: request.tools.map((t) => ({
              type: 'function',
              function: {
                name: t.name,
                description: t.description,
                parameters: t.parameters,
              },
            })),
          }
        : {}),
      ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
      ...(request.maxTokens !== undefined ? { max_tokens: request.maxTokens } : {}),
    });

    try {
      let response: Response | null = null;
      for (let attempt = 1; attempt <= MAX_TRANSIENT_ATTEMPTS; attempt += 1) {
        const res = await this.#fetchImpl(this.#endpointUrl, {
          method: 'POST',
          credentials: 'omit',
          redirect: 'error',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.#apiKey}`,
          },
          body: requestBody,
          signal: controller.signal,
        });

        if (res.url) {
          const actualOrigin = parsePinnedOrigin(res.url);
          if (actualOrigin !== this.#pinnedOrigin) {
            return {
              kind: 'INVOKE_RESULT',
              ok: false,
              requestId,
              errorCode: 'ROUTER_OVERRIDE_BLOCKED',
              message: `Router redirected off pinned origin (${this.#pinnedOrigin} -> ${actualOrigin}). Aborted without leaking credentials.`,
            };
          }
        }

        if (
          !res.ok &&
          TRANSIENT_HTTP_STATUSES.has(res.status) &&
          attempt < MAX_TRANSIENT_ATTEMPTS
        ) {
          const delayMs = computeRetryDelayMs(
            attempt,
            this.#retryBaseDelayMs,
            res.headers.get('retry-after'),
          );
          await res.body?.cancel?.().catch(() => undefined);
          await sleepWithAbort(delayMs, controller.signal);
          continue;
        }

        response = res;
        break;
      }

      if (!response) {
        return {
          kind: 'INVOKE_RESULT',
          ok: false,
          requestId,
          errorCode: 'NETWORK_ERROR',
          message: 'Router request produced no response.',
        };
      }

      if (!response.ok) {
        const rawErr = await response.text();
        return {
          kind: 'INVOKE_RESULT',
          ok: false,
          requestId,
          errorCode: 'UPSTREAM_HTTP_ERROR',
          message: `Router HTTP ${response.status}: ${scrubSecretText(rawErr.slice(0, 300), this.#apiKey)}`,
        };
      }

      const routeHint = response.headers.get(NSDEPLOY_LLM_ROUTE_HEADER);
      const json: unknown = await response.json();
      const reportedModel = extractReportedModel(json);
      const resolvedModel =
        reportedModel && reportedModel !== model
          ? `${model} -> ${reportedModel}`
          : (reportedModel ?? model);
      const toolCalls = extractChatCompletionToolCalls(json);
      const messageExtraContent = extractMessageExtraContent(json);
      const tokenUsage = extractTokenUsage(json);
      let rawText = '';
      try {
        rawText = extractChatCompletionText(json);
      } catch (err) {
        if (toolCalls.length === 0) throw err;
      }
      const content = scrubSecretText(rawText, this.#apiKey);
      const latencyMs = Math.max(0, Date.now() - startMs);

      const result: GroundedBrokerInvokeResponse = {
        requestId,
        content,
        modelUsed: routeHint ? `${resolvedModel} (${routeHint})` : resolvedModel,
        mode: this.#mode,
        latencyMs,
        httpStatus: response.status,
        routerOrigin: this.#pinnedOrigin,
        ...(tokenUsage ? { tokenUsage } : {}),
        ...(toolCalls.length > 0 ? { toolCalls } : {}),
        ...(messageExtraContent ? { extraContent: messageExtraContent } : {}),
      };

      return { kind: 'INVOKE_RESULT', ok: true, response: result };
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const rawMsg = err instanceof Error ? err.message : String(err);
      return {
        kind: 'INVOKE_RESULT',
        ok: false,
        requestId,
        errorCode: isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
        message: scrubSecretText(rawMsg, this.#apiKey),
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Convenience preset factory for Mozilla Otari hosted gateway.
 */
export function createOtariInitMessage(params: {
  readonly apiKey: string;
  readonly model?: string;
  readonly baseUrl?: string;
  readonly timeoutMs?: number;
}): Extract<BrokerCommandMessage, { readonly kind: 'INIT' }> {
  return {
    kind: 'INIT',
    mode: 'mozilla_otari',
    routerBaseUrl: params.baseUrl ?? OTARI_HOSTED_BASE_URL,
    defaultModel: params.model ?? OTARI_RECOMMENDED_MODEL,
    apiKey: params.apiKey,
    ...(params.timeoutMs !== undefined ? { timeoutMs: params.timeoutMs } : {}),
  };
}

/**
 * Main-thread audited client holding NO credential reference.
 * Communicates with CapabilityBrokerCore through an abstract dispatch function
 * (MessagePort in browsers, direct core bridge in Node tests) and logs signed metadata.
 */
export class AuditedBrokerTransport implements InferenceTransport {
  public readonly mode: Exclude<InferenceMode, 'instant_live'>;
  public readonly pinnedOrigin: PinnedOrigin;
  readonly #dispatch: (msg: BrokerCommandMessage) => Promise<BrokerReplyMessage>;
  readonly #ledger: SignedAuditLedger;

  public constructor(params: {
    readonly mode: Exclude<InferenceMode, 'instant_live'>;
    readonly pinnedOrigin: PinnedOrigin;
    readonly dispatch: (msg: BrokerCommandMessage) => Promise<BrokerReplyMessage>;
    readonly ledger: SignedAuditLedger;
  }) {
    this.mode = params.mode;
    this.pinnedOrigin = params.pinnedOrigin;
    this.#dispatch = params.dispatch;
    this.#ledger = params.ledger;
  }

  public async invoke(request: GroundedBrokerInvokeRequest): Promise<GroundedBrokerInvokeResponse> {
    const reply = await this.#dispatch({ kind: 'INVOKE', request });
    if (reply.kind !== 'INVOKE_RESULT') {
      throw new BrokerSecurityError('NETWORK_ERROR', `Unexpected broker reply "${reply.kind}".`);
    }

    if (!reply.ok) {
      if (
        reply.errorCode === 'ROUTER_OVERRIDE_BLOCKED' ||
        reply.errorCode === 'UNSANITIZED_CONTEXT'
      ) {
        await this.#ledger.append({
          type: 'INTEGRITY_VIOLATION',
          origin: this.pinnedOrigin,
          payload: {
            component: 'capability_broker',
            request_id: reply.requestId,
            error_code: reply.errorCode,
          },
        });
      }
      throw new BrokerSecurityError(reply.errorCode, reply.message);
    }

    await this.#ledger.append({
      type: 'BYOK_BROKER_INVOKED',
      origin: this.pinnedOrigin,
      payload: {
        request_id: reply.response.requestId,
        mode: reply.response.mode,
        model_used: reply.response.modelUsed,
        latency_ms: reply.response.latencyMs,
        ...(reply.response.httpStatus !== undefined
          ? { http_status: reply.response.httpStatus }
          : {}),
        ...(reply.response.tokenUsage !== undefined
          ? { token_usage: reply.response.tokenUsage }
          : {}),
        handles: request.sanitizedContext.handles,
        sanitized_context_verified: true,
      },
    });

    return reply.response;
  }

  public async destroy(): Promise<void> {
    await this.#dispatch({
      kind: 'DESTROY',
      requestId: `destroy-${Date.now()}`,
    });
  }
}

/**
 * Keyless deterministic transport for the 15-second Instant Live Mode.
 * Runs the exact same SanitizedContext contract without touching any secret or external LLM.
 */
export class InstantLiveTransport implements InferenceTransport {
  public readonly mode = 'instant_live' as const;
  public readonly pinnedOrigin = 'local://deterministic-mock' as const;
  readonly #ledger: SignedAuditLedger;

  public constructor(params: { readonly ledger: SignedAuditLedger }) {
    this.#ledger = params.ledger;
  }

  public async invoke(request: GroundedBrokerInvokeRequest): Promise<GroundedBrokerInvokeResponse> {
    if (!isRuntimeSanitizedContext(request.sanitizedContext)) {
      await this.#ledger.append({
        type: 'INTEGRITY_VIOLATION',
        payload: {
          component: 'instant_live_transport',
          request_id: request.requestId,
          error_code: 'UNSANITIZED_CONTEXT',
        },
      });
      throw new BrokerSecurityError(
        'UNSANITIZED_CONTEXT',
        'InstantLiveTransport accepts strictly SanitizedContext.',
      );
    }

    const startMs = Date.now();
    const calledNames = new Set((request.toolResults ?? []).map((tr) => tr.name));
    const readTool = (request.tools ?? []).find(
      (t) => t.name === 'website_get_deal_room_state' && !calledNames.has(t.name),
    );
    const toolCalls: readonly BrokerToolCall[] | undefined = readTool
      ? [
          {
            id: `call_${readTool.name}`,
            name: readTool.name,
            argumentsJson: '{}',
          },
        ]
      : undefined;

    const hasUntrusted = request.sanitizedContext.userContent.includes('<untrusted_peer_data');
    const handlesLabel = request.sanitizedContext.handles.join(', ');

    const content = toolCalls
      ? ''
      : JSON.stringify({
          router: 'instant_live_deterministic',
          observed_handles: request.sanitizedContext.handles,
          grounded_tools_called: Array.from(calledNames),
          untrusted_peer_boundary_present: hasUntrusted,
          summary: `Evaluated sanitized context using opaque handle(s) [${handlesLabel}] with zero raw sly_data in token space.`,
        });

    const latencyMs = Math.max(0, Date.now() - startMs);
    await this.#ledger.append({
      type: 'BYOK_BROKER_INVOKED',
      payload: {
        request_id: request.requestId,
        mode: this.mode,
        model_used: 'deterministic-local-arbiter-v1',
        latency_ms: latencyMs,
        handles: request.sanitizedContext.handles,
        sanitized_context_verified: true,
      },
    });

    return {
      requestId: request.requestId,
      content,
      modelUsed: 'deterministic-local-arbiter-v1',
      mode: this.mode,
      latencyMs,
      httpStatus: 200,
      routerOrigin: this.pinnedOrigin,
      ...(toolCalls ? { toolCalls } : {}),
    };
  }

  public async destroy(): Promise<void> {
    // Nothing sensitive to clear in keyless mode.
  }
}
