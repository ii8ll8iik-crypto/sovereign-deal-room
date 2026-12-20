import type { BrokerCommandMessage } from './protocol.js';
import { CapabilityBrokerCore } from './router-broker.js';

interface MinimalWorkerScope {
  onmessage: ((ev: { readonly data: unknown }) => void) | null;
  postMessage(message: unknown): void;
}

const broker = new CapabilityBrokerCore();
const workerScope = globalThis as unknown as MinimalWorkerScope;

workerScope.onmessage = (event: { readonly data: unknown }) => {
  const msg = event.data as BrokerCommandMessage;
  void broker.handleMessage(msg).then(
    (reply) => {
      workerScope.postMessage(reply);
    },
    (err: unknown) => {
      const requestId =
        msg && 'request' in msg && msg.request
          ? msg.request.requestId
          : msg && 'requestId' in msg
            ? msg.requestId
            : 'unknown';
      workerScope.postMessage({
        kind: 'INVOKE_RESULT',
        ok: false,
        requestId,
        errorCode: 'INVALID_ROUTER_URL',
        message: err instanceof Error ? err.message : String(err),
      });
    },
  );
};
