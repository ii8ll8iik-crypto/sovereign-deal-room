import type {
  BrokerInvokeRequest,
  BrokerInvokeResponse,
  InferenceMode,
  PinnedOrigin,
} from '../types/index.js';

export type BrokerErrorCode =
  | 'NOT_INITIALIZED'
  | 'ROUTER_OVERRIDE_BLOCKED'
  | 'UNSANITIZED_CONTEXT'
  | 'INVALID_ROUTER_URL'
  | 'UPSTREAM_HTTP_ERROR'
  | 'NETWORK_ERROR'
  | 'TIMEOUT';

export interface BrokerToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly parameters: Readonly<Record<string, unknown>>;
}

export interface BrokerToolCall {
  readonly id: string;
  readonly name: string;
  readonly argumentsJson: string;
  readonly extraContent?: Readonly<Record<string, unknown>>;
  readonly thoughtSignature?: string;
}

export interface BrokerToolResultMessage {
  readonly toolCallId: string;
  readonly name: string;
  readonly content: string;
}

export interface BrokerConversationMessage {
  readonly role: 'assistant' | 'user' | 'tool';
  readonly content: string | null;
  readonly toolCalls?: readonly BrokerToolCall[];
  readonly extraContent?: Readonly<Record<string, unknown>>;
  readonly toolCallId?: string;
  readonly name?: string;
}

export interface GroundedBrokerInvokeRequest extends BrokerInvokeRequest {
  readonly tools?: readonly BrokerToolDefinition[];
  readonly toolResults?: readonly BrokerToolResultMessage[];
  readonly conversation?: readonly BrokerConversationMessage[];
}

export interface GroundedBrokerInvokeResponse extends BrokerInvokeResponse {
  readonly toolCalls?: readonly BrokerToolCall[];
  readonly extraContent?: Readonly<Record<string, unknown>>;
}

export type BrokerCommandMessage =
  | {
      readonly kind: 'INIT';
      readonly mode: Exclude<InferenceMode, 'instant_live'>;
      readonly routerBaseUrl: string;
      readonly defaultModel: string;
      readonly apiKey: string;
      readonly timeoutMs?: number;
    }
  | {
      readonly kind: 'INVOKE';
      readonly request: GroundedBrokerInvokeRequest;
    }
  | {
      readonly kind: 'GET_STATUS';
      readonly requestId: string;
    }
  | {
      readonly kind: 'DESTROY';
      readonly requestId: string;
    };

export type BrokerReplyMessage =
  | {
      readonly kind: 'READY';
      readonly mode: Exclude<InferenceMode, 'instant_live'>;
      readonly pinnedOrigin: PinnedOrigin;
      readonly defaultModel: string;
    }
  | {
      readonly kind: 'INVOKE_RESULT';
      readonly ok: true;
      readonly response: GroundedBrokerInvokeResponse;
    }
  | {
      readonly kind: 'INVOKE_RESULT';
      readonly ok: false;
      readonly requestId: string;
      readonly errorCode: BrokerErrorCode;
      readonly message: string;
    }
  | {
      readonly kind: 'STATUS';
      readonly requestId: string;
      readonly initialized: boolean;
      readonly mode: Exclude<InferenceMode, 'instant_live'> | null;
      readonly pinnedOrigin: PinnedOrigin | null;
      readonly defaultModel: string | null;
    }
  | {
      readonly kind: 'DESTROYED';
      readonly requestId: string;
    };

export interface InferenceTransport {
  readonly mode: InferenceMode;
  readonly pinnedOrigin: PinnedOrigin | 'local://deterministic-mock';
  invoke(request: GroundedBrokerInvokeRequest): Promise<GroundedBrokerInvokeResponse>;
  destroy(): Promise<void>;
}
