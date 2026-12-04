/** Locale helper shared by Studio's entry panel and Source tab. */
import type { Translate } from './dsh-types.ts';

function lookup(dictionary: unknown, key: string): string | undefined {
  let current: unknown = dictionary;
  for (const part of key.split('.')) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return typeof current === 'string' ? current : undefined;
}

/**
 * Bind the host translator with a bundled dictionary fallback.
 * @param host - the slot's bound translator, when the host supplied one.
 * @param dictionary - the bundled English dictionary.
 * @returns a translator that never throws and never renders a missing key.
 */
export function bindTranslator(host: Translate | undefined, dictionary: unknown): Translate {
  const fallback: Translate = (key, params) => interpolate(lookup(dictionary, key) ?? key, params);
  if (host === undefined) return fallback;
  return (key, params) => {
    let value = '';
    try { value = host(key); } catch { value = ''; }
    if (value.length === 0 || value === key) value = lookup(dictionary, key) ?? key;
    return interpolate(value, params);
  };
}

function interpolate(template: string, params?: Record<string, string | number>): string {
  if (params === undefined) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}
