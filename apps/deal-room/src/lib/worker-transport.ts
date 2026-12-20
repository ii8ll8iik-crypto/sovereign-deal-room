import {
  AuditedBrokerTransport,
  type BrokerCommandMessage,
  type BrokerReplyMessage,
  type InferenceMode,
  type PinnedOrigin,
  type SignedAuditLedger,
} from '@sovereign-web/core';

/**
 * Spawns a genuine isolated Browser Web Worker hosting CapabilityBrokerCore.
 * The raw API key is transferred once on INIT and NEVER stored on the main thread.
 */
export class BrowserWorkerBrokerSession {
  readonly #worker: Worker;
  #queue: Promise<unknown> = Promise.resolve();
  #terminated = false;

  private constructor(worker: Worker) {
    this.#worker = worker;
  }

  public static async create(params: {
    readonly mode: Exclude<InferenceMode, 'instant_live'>;
    readonly routerBaseUrl: string;
    readonly defaultModel: string;
    readonly apiKey: string;
    readonly ledger: SignedAuditLedger;
    readonly timeoutMs?: number;
  }): Promise<{
    readonly session: BrowserWorkerBrokerSession;
    readonly transport: AuditedBrokerTransport;
    readonly pinnedOrigin: PinnedOrigin;
    readonly defaultModel: string;
  }> {
    const worker = new Worker(
      new URL('../workers/broker.worker.ts', import.meta.url),
      { type: 'module' },
    );
    const session = new BrowserWorkerBrokerSession(worker);

    const initReply = await session.send({
      kind: 'INIT',
      mode: params.mode,
      routerBaseUrl: params.routerBaseUrl,
      defaultModel: params.defaultModel,
      apiKey: params.apiKey,
      ...(params.timeoutMs !== undefined ? { timeoutMs: params.timeoutMs } : {}),
    });

    if (initReply.kind !== 'READY') {
      session.terminate();
      const errMsg =
        initReply.kind === 'INVOKE_RESULT' && !initReply.ok
          ? initReply.message
          : 'Failed to initialize Capability-Broker Web Worker.';
      throw new Error(errMsg);
    }

    const transport = new AuditedBrokerTransport({
      mode: params.mode,
      pinnedOrigin: initReply.pinnedOrigin,
      dispatch: (msg) => session.send(msg),
      ledger: params.ledger,
    });

    return {
      session,
      transport,
      pinnedOrigin: initReply.pinnedOrigin,
      defaultModel: initReply.defaultModel,
    };
  }

  public send(message: BrokerCommandMessage): Promise<BrokerReplyMessage> {
    if (this.#terminated) {
      return Promise.reject(new Error('Capability-Broker Web Worker has been terminated.'));
    }

    const task = this.#queue.then(
      () =>
        new Promise<BrokerReplyMessage>((resolve, reject) => {
          const onMessage = (ev: MessageEvent<BrokerReplyMessage>) => {
            cleanup();
            resolve(ev.data);
          };
          const onError = (ev: ErrorEvent) => {
            cleanup();
            reject(new Error(ev.message || 'Capability-Broker Worker error.'));
          };
          const cleanup = () => {
            this.#worker.removeEventListener('message', onMessage);
            this.#worker.removeEventListener('error', onError);
          };
          this.#worker.addEventListener('message', onMessage);
          this.#worker.addEventListener('error', onError);
          this.#worker.postMessage(message);
        }),
    );

    this.#queue = task.catch(() => undefined);
    return task;
  }

  public terminate(): void {
    if (this.#terminated) return;
    this.#terminated = true;
    this.#worker.terminate();
  }
}
