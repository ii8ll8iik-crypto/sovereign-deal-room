import { sha384Sri } from '../crypto/index.js';
import type { Sha384Sri } from '../types/index.js';

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

export type SriCheckOutcome =
  | {
      readonly ok: true;
      readonly verifiedSri: Sha384Sri;
      readonly matchedExpected: boolean;
    }
  | {
      readonly ok: false;
      readonly actualSri: Sha384Sri;
      readonly reason: string;
    };

/**
 * Verifies SHA-384 Subresource Integrity over raw script bytes.
 * Default policy requires SRI (strict Deal Room mode); callers implementing
 * MVP Profile 0.3 optional SRI can pass { requireSri: false }.
 */
export async function verifyScriptSri(
  scriptSource: string,
  expectedSri: Sha384Sri | undefined,
  options?: { readonly requireSri?: boolean },
): Promise<SriCheckOutcome> {
  const requireSri = options?.requireSri ?? true;
  const actualSri = await sha384Sri(scriptSource);

  if (!expectedSri) {
    if (requireSri) {
      return {
        ok: false,
        actualSri,
        reason: 'Missing SHA-384 SRI digest under strict sandbox policy.',
      };
    }
    return {
      ok: true,
      verifiedSri: actualSri,
      matchedExpected: false,
    };
  }

  if (!timingSafeEqualStrings(actualSri, expectedSri)) {
    return {
      ok: false,
      actualSri,
      reason: `SRI mismatch: expected ${expectedSri}, computed ${actualSri}.`,
    };
  }

  return {
    ok: true,
    verifiedSri: actualSri,
    matchedExpected: true,
  };
}
