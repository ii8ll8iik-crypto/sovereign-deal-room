import { markCanonicalJson, type CanonicalJson } from '../types/index.js';

function serializeJcs(value: unknown, seen: WeakSet<object>): string {
  if (value === null) {
    return 'null';
  }

  const type = typeof value;

  if (type === 'boolean') {
    return value ? 'true' : 'false';
  }

  if (type === 'number') {
    const num = value as number;
    if (!Number.isFinite(num)) {
      throw new TypeError(`RFC 8785 JCS does not allow non-finite numbers: ${String(num)}`);
    }
    return Object.is(num, -0) ? '0' : JSON.stringify(num);
  }

  if (type === 'string') {
    return JSON.stringify(value);
  }

  if (type === 'bigint' || type === 'function' || type === 'symbol' || type === 'undefined') {
    throw new TypeError(`RFC 8785 JCS cannot serialize value of type "${type}".`);
  }

  const obj = value as Record<string, unknown>;

  if (seen.has(obj)) {
    throw new TypeError('RFC 8785 JCS detected a circular reference.');
  }

  if (typeof (obj as { toJSON?: unknown }).toJSON === 'function') {
    const converted = (obj as { toJSON: () => unknown }).toJSON();
    return serializeJcs(converted, seen);
  }

  seen.add(obj);
  try {
    if (Array.isArray(obj)) {
      const items: string[] = [];
      for (const item of obj) {
        if (item === undefined || typeof item === 'function' || typeof item === 'symbol') {
          items.push('null');
        } else {
          items.push(serializeJcs(item, seen));
        }
      }
      return `[${items.join(',')}]`;
    }

    // RFC 8785 §3.2.3: sort property names by UTF-16 code units (standard JS < / >)
    const keys = Object.keys(obj).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const entries: string[] = [];

    for (const key of keys) {
      const propVal = obj[key];
      if (propVal === undefined || typeof propVal === 'function' || typeof propVal === 'symbol') {
        continue;
      }
      entries.push(`${JSON.stringify(key)}:${serializeJcs(propVal, seen)}`);
    }

    return `{${entries.join(',')}}`;
  } finally {
    seen.delete(obj);
  }
}

/**
 * Deterministic RFC 8785 JSON Canonicalization Scheme (JCS).
 * Guarantees byte-identical serialization across Browser and Node.js runtimes.
 */
export function canonicalizeJson(value: unknown): CanonicalJson {
  return markCanonicalJson(serializeJcs(value, new WeakSet<object>()));
}
