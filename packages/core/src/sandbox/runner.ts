import { sha384Sri } from '../crypto/index.js';
import { NSDEPLOY_WORKER_CSP } from '../manifest/constants.js';
import type { SignedAuditLedger } from '../receipt/index.js';
import type {
  PinnedOrigin,
  SandboxToolResult,
  Sha384Sri,
} from '../types/index.js';
import { verifyScriptSri } from './sri.js';

export const NULL_ORIGIN_IFRAME_SANDBOX = 'allow-scripts';
export const DEFAULT_SANDBOX_CSP = NSDEPLOY_WORKER_CSP;

export interface FlexibleSandboxToolRequest {
  readonly toolName: string;
  readonly scriptSource: string;
  readonly expectedSri?: Sha384Sri;
  readonly input: Readonly<Record<string, unknown>>;
  readonly timeoutMs: number;
  readonly origin?: PinnedOrigin;
}

export interface SandboxWorkerRawReply {
  readonly ok: boolean;
  readonly output?: unknown;
  readonly errorCode?: 'CSP_VIOLATION' | 'RUNTIME_ERROR';
  readonly message?: string;
}

export interface SandboxWorkerDriver {
  execute(params: {
    readonly workerSource: string;
    readonly input: Readonly<Record<string, unknown>>;
    readonly timeoutMs: number;
  }): Promise<SandboxWorkerRawReply>;
}

/**
 * Generates a CSP-compatible isolated Web Worker source (NO eval / NO new Function).
 * Compatible with official nsdeploy WORKER_CSP:
 *   default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'
 */
export function buildHardenedWorkerSource(scriptSource: string): string {
  return `"use strict";
(function () {
  var __nativePost = typeof self !== "undefined" && typeof self.postMessage === "function"
    ? self.postMessage.bind(self)
    : function () {};

  function __blocked(name) {
    return function () {
      throw new Error("Sandbox CSP Violation: " + name + " is disabled inside coded-tool sandbox.");
    };
  }

  if (typeof self !== "undefined") {
    var __lockTargets = [
      "fetch",
      "XMLHttpRequest",
      "WebSocket",
      "EventSource",
      "importScripts",
      "BroadcastChannel",
      "WebTransport",
      "Worker",
      "SharedWorker"
    ];
    for (var __i = 0; __i < __lockTargets.length; __i++) {
      var __k = __lockTargets[__i];
      try {
        Object.defineProperty(self, __k, {
          value: __blocked(__k),
          writable: false,
          configurable: false
        });
      } catch (_) {}
    }
    try {
      Object.defineProperty(self, "postMessage", {
        value: __blocked("postMessage"),
        writable: false,
        configurable: false
      });
      if (self.navigator && typeof self.navigator.sendBeacon === "function") {
        Object.defineProperty(self.navigator, "sendBeacon", {
          value: __blocked("navigator.sendBeacon"),
          writable: false,
          configurable: false
        });
      }
    } catch (_) {}
  }

  var __executeUserTool = function (
    module,
    exports,
    input,
    fetch,
    XMLHttpRequest,
    WebSocket,
    EventSource,
    importScripts,
    indexedDB,
    caches,
    navigator,
    location,
    postMessage,
    globalThis,
    self
  ) {
${scriptSource}
  };

  if (typeof self !== "undefined") {
    self.onmessage = function (event) {
      var msg = event && event.data ? event.data : {};
      var input = msg.input && typeof msg.input === "object" ? msg.input : {};
      var moduleObj = { exports: {} };
      try {
        var returned = __executeUserTool(
          moduleObj,
          moduleObj.exports,
          input,
          __blocked("fetch"),
          __blocked("XMLHttpRequest"),
          __blocked("WebSocket"),
          __blocked("EventSource"),
          __blocked("importScripts"),
          undefined,
          undefined,
          undefined,
          undefined,
          __blocked("postMessage"),
          undefined,
          undefined
        );
        var candidate =
          typeof moduleObj.exports === "function"
            ? moduleObj.exports(input)
            : moduleObj.exports && typeof moduleObj.exports.run === "function"
              ? moduleObj.exports.run(input)
              : returned;
        Promise.resolve(candidate).then(
          function (output) {
            __nativePost({ ok: true, output: output });
          },
          function (err) {
            var message = err && err.message ? String(err.message) : String(err);
            __nativePost({
              ok: false,
              errorCode: message.indexOf("Sandbox CSP Violation") !== -1 ? "CSP_VIOLATION" : "RUNTIME_ERROR",
              message: message
            });
          }
        );
      } catch (err) {
        var message = err && err.message ? String(err.message) : String(err);
        __nativePost({
          ok: false,
          errorCode: message.indexOf("Sandbox CSP Violation") !== -1 ? "CSP_VIOLATION" : "RUNTIME_ERROR",
          message: message
        });
      }
    };
  }
})();`;
}

/**
 * Generates an optional Null-Origin <iframe sandbox="allow-scripts"> srcdoc payload.
 * Uses exact SHA-384 script hash in CSP (no 'unsafe-inline', no 'allow-same-origin').
 */
/**
 * Builds an isolated script designed to run inside <iframe sandbox="allow-scripts">
 * (NO allow-same-origin, opaque null origin, strict meta CSP connect-src 'none').
 */
export function buildHardenedIframeScript(scriptSource: string): string {
  return `"use strict";
(function () {
  var __parentPost = window.parent && typeof window.parent.postMessage === "function"
    ? window.parent.postMessage.bind(window.parent)
    : function () {};

  function __blocked(name) {
    return function () {
      throw new Error("Sandbox CSP Violation: " + name + " is disabled inside Null-Origin sandbox.");
    };
  }

  var __executeUserTool = function (
    module,
    exports,
    input,
    fetch,
    XMLHttpRequest,
    WebSocket,
    EventSource,
    importScripts,
    indexedDB,
    caches,
    navigator,
    location,
    postMessage,
    parent,
    top,
    window,
    document,
    globalThis,
    self
  ) {
${scriptSource}
  };

  window.addEventListener("message", function (event) {
    var msg = event && event.data ? event.data : {};
    if (!msg || msg.__sdrSandboxRun !== true) return;
    var runId = msg.runId;
    var input = msg.input && typeof msg.input === "object" ? msg.input : {};
    var moduleObj = { exports: {} };
    try {
      var returned = __executeUserTool(
        moduleObj,
        moduleObj.exports,
        input,
        __blocked("fetch"),
        __blocked("XMLHttpRequest"),
        __blocked("WebSocket"),
        __blocked("EventSource"),
        __blocked("importScripts"),
        undefined,
        undefined,
        undefined,
        undefined,
        __blocked("postMessage"),
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined
      );
      var candidate =
        typeof moduleObj.exports === "function"
          ? moduleObj.exports(input)
          : moduleObj.exports && typeof moduleObj.exports.run === "function"
            ? moduleObj.exports.run(input)
            : returned;
      Promise.resolve(candidate).then(
        function (output) {
          __parentPost({ __sdrSandboxReply: true, runId: runId, reply: { ok: true, output: output } }, "*");
        },
        function (err) {
          var message = err && err.message ? String(err.message) : String(err);
          __parentPost({
            __sdrSandboxReply: true,
            runId: runId,
            reply: {
              ok: false,
              errorCode: message.indexOf("Sandbox CSP Violation") !== -1 ? "CSP_VIOLATION" : "RUNTIME_ERROR",
              message: message
            }
          }, "*");
        }
      );
    } catch (err) {
      var message = err && err.message ? String(err.message) : String(err);
      __parentPost({
        __sdrSandboxReply: true,
        runId: runId,
        reply: {
          ok: false,
          errorCode: message.indexOf("Sandbox CSP Violation") !== -1 ? "CSP_VIOLATION" : "RUNTIME_ERROR",
          message: message
        }
      }, "*");
    }
  });

  __parentPost({ __sdrSandboxReady: true }, "*");
})();`;
}

/**
 * Genuine browser Null-Origin <iframe sandbox="allow-scripts"> driver.
 * Enforces opaque null origin + strict meta CSP (connect-src 'none') at the browser engine level.
 */
export function createBrowserNullOriginIframeDriver(): SandboxWorkerDriver & { readonly __isNullOriginIframe: true } {
  return {
    __isNullOriginIframe: true,
    async execute({ workerSource, input, timeoutMs }) {
      const iframeDoc = await buildNullOriginIframeDocument(workerSource);
      return new Promise<SandboxWorkerRawReply>((resolve) => {
        const runId = `sdr-${Date.now()}-${Math.random().toString(16).slice(2)}`;
        const iframe = document.createElement('iframe');
        iframe.setAttribute('sandbox', iframeDoc.sandboxAttribute);
        iframe.style.display = 'none';
        iframe.setAttribute('aria-hidden', 'true');
        let settled = false;
        let dispatched = false;

        const cleanup = () => {
          clearTimeout(timer);
          window.removeEventListener('message', onMessage);
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        };

        const finish = (reply: SandboxWorkerRawReply) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(reply);
        };

        const onMessage = (ev: MessageEvent<unknown>) => {
          if (ev.source !== iframe.contentWindow) return;
          const data = ev.data as
            | { __sdrSandboxReady?: boolean; __sdrSandboxReply?: boolean; runId?: string; reply?: SandboxWorkerRawReply }
            | null;
          if (!data || typeof data !== 'object') return;
          if (data.__sdrSandboxReady && !dispatched) {
            dispatched = true;
            iframe.contentWindow?.postMessage({ __sdrSandboxRun: true, runId, input }, '*');
            return;
          }
          if (data.__sdrSandboxReply && data.runId === runId && data.reply) {
            finish(data.reply);
          }
        };

        const timer: ReturnType<typeof setTimeout> = setTimeout(() => {
          finish({
            ok: false,
            errorCode: 'RUNTIME_ERROR',
            message: `__SANDBOX_TIMEOUT__:${timeoutMs}`,
          });
        }, timeoutMs);

        window.addEventListener('message', onMessage);
        iframe.srcdoc = iframeDoc.srcdoc;
        document.body.appendChild(iframe);
      });
    },
  };
}

export async function buildNullOriginIframeDocument(
  scriptSource: string,
): Promise<{
  readonly sandboxAttribute: typeof NULL_ORIGIN_IFRAME_SANDBOX;
  readonly csp: string;
  readonly srcdoc: string;
}> {
  if (/<\/\s*script/i.test(scriptSource)) {
    throw new Error('Rejected script containing closing </script tag breakout attempt.');
  }
  const inlineBody = buildHardenedIframeScript(scriptSource);
  const inlineSri = await sha384Sri(inlineBody);
  const csp = `default-src 'none'; script-src '${inlineSri}'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'; worker-src 'none'`;
  const srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"></head><body><script>${inlineBody}</script></body></html>`;

  return {
    sandboxAttribute: NULL_ORIGIN_IFRAME_SANDBOX,
    csp,
    srcdoc,
  };
}

/**
 * Browser Web Worker driver executing hardened Blob script with guaranteed termination.
 */
export function createBrowserWorkerDriver(): SandboxWorkerDriver {
  return {
    execute({ workerSource, input, timeoutMs }) {
      return new Promise<SandboxWorkerRawReply>((resolve) => {
        const blob = new Blob([workerSource], { type: 'text/javascript' });
        const url = URL.createObjectURL(blob);
        const worker = new Worker(url);
        let settled = false;

        const cleanup = () => {
          clearTimeout(timer);
          worker.terminate();
          URL.revokeObjectURL(url);
        };

        const finish = (reply: SandboxWorkerRawReply) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(reply);
        };

        const timer: ReturnType<typeof setTimeout> = setTimeout(() => {
          finish({
            ok: false,
            errorCode: 'RUNTIME_ERROR',
            message: `__SANDBOX_TIMEOUT__:${timeoutMs}`,
          });
        }, timeoutMs);

        worker.onmessage = (ev: MessageEvent<SandboxWorkerRawReply>) => {
          finish(ev.data);
        };
        worker.onerror = (ev: ErrorEvent) => {
          finish({
            ok: false,
            errorCode: 'RUNTIME_ERROR',
            message: ev.message || 'Worker runtime error.',
          });
        };

        worker.postMessage({ input });
      });
    },
  };
}

/**
 * Pillar 2: Verifies SHA-384 SRI, executes untrusted coded tool in isolated worker,
 * enforces timeout termination, and records signed audit evidence.
 */
export async function executeCodedToolInSandbox(params: {
  readonly request: FlexibleSandboxToolRequest;
  readonly ledger: SignedAuditLedger;
  readonly driver?: SandboxWorkerDriver;
  readonly requireSri?: boolean;
}): Promise<SandboxToolResult> {
  const { request, ledger } = params;
  const sriCheck = await verifyScriptSri(request.scriptSource, request.expectedSri, {
    requireSri: params.requireSri ?? true,
  });

  if (!sriCheck.ok) {
    await ledger.append({
      type: 'SANDBOX_VIOLATION_BLOCKED',
      ...(request.origin !== undefined ? { origin: request.origin } : {}),
      payload: {
        tool_name: request.toolName,
        error_code: 'SRI_MISMATCH',
        computed_sri: sriCheck.actualSri,
        reason: sriCheck.reason,
      },
    });
    return {
      ok: false,
      errorCode: 'SRI_MISMATCH',
      message: sriCheck.reason,
    };
  }

  const driver = params.driver ?? createBrowserWorkerDriver();
  const isIframeDriver = Boolean((driver as { __isNullOriginIframe?: boolean }).__isNullOriginIframe);
  const workerSource = isIframeDriver
    ? request.scriptSource
    : buildHardenedWorkerSource(request.scriptSource);
  const startMs = Date.now();

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<SandboxWorkerRawReply>((resolve) => {
    timer = setTimeout(() => {
      resolve({
        ok: false,
        errorCode: 'RUNTIME_ERROR',
        message: `__SANDBOX_TIMEOUT__:${request.timeoutMs}`,
      });
    }, request.timeoutMs);
  });

  const rawReply = await Promise.race([
    driver.execute({
      workerSource,
      input: request.input,
      timeoutMs: request.timeoutMs,
    }),
    timeoutPromise,
  ]);
  if (timer !== undefined) clearTimeout(timer);

  const durationMs = Math.max(0, Date.now() - startMs);

  if (
    !rawReply.ok &&
    typeof rawReply.message === 'string' &&
    rawReply.message.startsWith('__SANDBOX_TIMEOUT__:')
  ) {
    await ledger.append({
      type: 'SANDBOX_VIOLATION_BLOCKED',
      ...(request.origin !== undefined ? { origin: request.origin } : {}),
      payload: {
        tool_name: request.toolName,
        error_code: 'TIMEOUT',
        timeout_ms: request.timeoutMs,
      },
    });
    return {
      ok: false,
      errorCode: 'TIMEOUT',
      message: `Coded tool "${request.toolName}" exceeded ${request.timeoutMs}ms sandbox limit and was terminated.`,
    };
  }

  if (!rawReply.ok) {
    const code = rawReply.errorCode ?? 'RUNTIME_ERROR';
    await ledger.append({
      type: 'SANDBOX_VIOLATION_BLOCKED',
      ...(request.origin !== undefined ? { origin: request.origin } : {}),
      payload: {
        tool_name: request.toolName,
        error_code: code,
        reason: rawReply.message ?? 'Unknown sandbox error.',
      },
    });
    return {
      ok: false,
      errorCode: code,
      message: rawReply.message ?? 'Unknown sandbox error.',
    };
  }

  await ledger.append({
    type: 'SANDBOX_TOOL_EXECUTED',
    ...(request.origin !== undefined ? { origin: request.origin } : {}),
    payload: {
      tool_name: request.toolName,
      verified_sri: sriCheck.verifiedSri,
      matched_expected_sri: sriCheck.matchedExpected,
      duration_ms: durationMs,
    },
  });

  return {
    ok: true,
    output: rawReply.output,
    verifiedSri: sriCheck.verifiedSri,
    durationMs,
  };
}
