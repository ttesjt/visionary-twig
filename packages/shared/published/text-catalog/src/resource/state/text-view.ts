import type {
  MissingText,
  TextArguments,
  TextKey,
  TextContractsInput,
  TextReadOptions,
} from '../contracts/types.js';
import type { TextEntries } from './types.js';
import { interpolateText } from './interpolation.js';
export interface TextReadView<C extends TextContractsInput> {
  readonly locale: string;
  readonly namespaces: readonly string[];
  hasText(namespace: string, locale?: string, version?: string): boolean;
  getText<N extends keyof C & string, K extends TextKey<C, N>>(
    namespace: N,
    key: K,
    ...args: TextArguments<C, N, K>
  ): string;
  /** Optional dynamic lookup. Absence uses fallback or undefined, without diagnostics. */
  tryGetText(
    namespace: string,
    key: string,
    values?: Readonly<Record<string, string | number>>,
    options?: TextReadOptions
  ): string | undefined;
}
function readFallback(
  options: TextReadOptions | undefined,
  namespace: string,
  key: string
): string | undefined {
  const fallback = options?.fallback;
  if (fallback !== undefined && typeof fallback !== 'string')
    throw new TypeError(`Text fallback must be a string: ${namespace}.${key}`);
  return fallback;
}
function tryReadText(
  entries: TextEntries,
  namespace: string,
  key: string,
  locale: string,
  values: Readonly<Record<string, string | number>> | undefined
): string | undefined {
  const entry = entries.get(namespace)?.get(locale);
  if (!entry || !Object.hasOwn(entry.dictionary, key)) return undefined;
  const raw = entry.dictionary[key];
  if (raw === undefined) throw new Error('Missing installed text.');
  if (values === undefined) return raw;
  const parts = entry.templates.get(key);
  const allowed = entry.contract[key];
  if (!parts || !allowed) throw new Error('Missing installed text template.');
  return interpolateText(parts, allowed, values, namespace, key, locale);
}
export function createTextReadView<C extends TextContractsInput>(
  locale: string,
  entries: TextEntries,
  missing: MissingText | undefined
): TextReadView<C> {
  const owned = new Map(
    [...entries].map(([namespace, languages]) => [namespace, new Map(languages)])
  );
  return Object.freeze({
    locale,
    namespaces: Object.freeze([...owned.keys()]),
    hasText(namespace: string, language = locale, version?: string): boolean {
      const entry = owned.get(namespace)?.get(language);
      return entry !== undefined && (version === undefined || entry.version === version);
    },
    getText<N extends keyof C & string, K extends TextKey<C, N>>(
      namespace: N,
      key: K,
      ...args: TextArguments<C, N, K>
    ): string {
      const language = args[1]?.locale ?? locale;
      const value = tryReadText(owned, namespace, key, language, args[0]);
      if (value !== undefined) return value;
      const fallback = readFallback(args[1], namespace, key);
      missing?.(namespace, key, language);
      return fallback ?? `${namespace}.${key}`;
    },
    tryGetText(
      namespace: string,
      key: string,
      values?: Readonly<Record<string, string | number>>,
      options?: TextReadOptions
    ): string | undefined {
      const value = tryReadText(owned, namespace, key, options?.locale ?? locale, values);
      return value === undefined ? readFallback(options, namespace, key) : value;
    },
  });
}
/** Pure read inheritance. Reuses both immutable views without reparsing/copying dictionaries. */
export function composeTextViews<C extends TextContractsInput>(
  parent: TextReadView<C>,
  local: TextReadView<C>
): TextReadView<C> {
  if (parent.locale !== local.locale) throw new Error('Inherited text locale mismatch.');
  const namespaces = new Set(local.namespaces);
  for (const namespace of namespaces)
    if (parent.namespaces.includes(namespace))
      throw new Error(`Cannot replace inherited text namespace: ${namespace}`);
  return Object.freeze({
    locale: local.locale,
    namespaces: Object.freeze([...parent.namespaces, ...local.namespaces]),
    hasText(namespace: string, locale = local.locale, version?: string): boolean {
      return (namespaces.has(namespace) ? local : parent).hasText(namespace, locale, version);
    },
    getText<N extends keyof C & string, K extends TextKey<C, N>>(
      namespace: N,
      key: K,
      ...args: TextArguments<C, N, K>
    ): string {
      return (namespaces.has(namespace) ? local : parent).getText(namespace, key, ...args);
    },
    tryGetText(
      namespace: string,
      key: string,
      values?: Readonly<Record<string, string | number>>,
      options?: TextReadOptions
    ): string | undefined {
      return (namespaces.has(namespace) ? local : parent).tryGetText(
        namespace,
        key,
        values,
        options
      );
    },
  });
}
