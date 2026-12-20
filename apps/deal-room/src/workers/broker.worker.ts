import {
  CapabilityBrokerCore,
  type BrokerCommandMessage,
} from '@sovereign-web/core';

const broker = new CapabilityBrokerCore();

self.onmessage = (event: MessageEvent<BrokerCommandMessage>) => {
  const msg = event.data;
  void broker.handleMessage(msg).then(
    (reply) => {
      self.postMessage(reply);
    },
    (err: unknown) => {
      const requestId =
        msg && 'request' in msg && msg.request
          ? msg.request.requestId
          : msg && 'requestId' in msg
            ? msg.requestId
            : 'unknown';
      self.postMessage({
        kind: 'INVOKE_RESULT',
        ok: false,
        requestId,
        errorCode: 'INVALID_ROUTER_URL',
        message: err instanceof Error ? err.message : String(err),
      });
    },
  );
};
