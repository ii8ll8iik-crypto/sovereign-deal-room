/**
 * Sovereign Deal Room — Isolated Coded-Tool Sandbox Worker
 * Served with strict CSP: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'
 */
'use strict';
self.onmessage = function (event) {
  self.postMessage({
    ok: false,
    errorCode: 'CSP_VIOLATION',
    message: 'Direct static sandbox-worker requires SRI-verified Blob execution via @sovereign-web/core.',
    receivedType: typeof (event && event.data),
  });
};
