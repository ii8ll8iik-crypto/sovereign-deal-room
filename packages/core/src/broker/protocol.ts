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
      readonly request: BrokerInvokeRequest;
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
      readonly response: BrokerInvokeResponse;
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
  invoke(request: BrokerInvokeRequest): Promise<BrokerInvokeResponse>;
  destroy(): Promise<void>;
}
