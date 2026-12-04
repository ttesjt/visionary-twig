import { describe, expect, it, vi } from 'vitest';
import { deriveTextContract } from '../contracts/dictionary.js';
import { TextResource } from './text-resource.js';
import { TextInterpolationError } from './interpolation.js';

const registry = {
  main: deriveTextContract({ title: 'Welcome', blank: '', greeting: 'Hello {name}' }),
  page: deriveTextContract({ title: 'Page' }),
};

describe('text lookup fallbacks', () => {
  it('uses literal fallback only for absent keys, namespaces or languages', () => {
    const missing = vi.fn();
    const text = new TextResource(registry, [], { onMissing: missing }).createView('en');
    const row = { title: 'Stored title' };
    const key: string = 'entry.title';
    expect(text.getText('main', key, undefined, { fallback: row.title })).toBe('Stored title');
    expect(text.tryGetText('main', key, undefined, { fallback: row.title })).toBe('Stored title');
    expect(text.getText('main', 'title', undefined, { fallback: '' })).toBe('');
    expect(text.tryGetText('missing', 'title', undefined, { fallback: '' })).toBe('');
    expect(text.getText('main', 'title')).toBe('main.title');
    expect(text.tryGetText('main', 'title')).toBeUndefined();
    expect(text.getText('main', 'title', undefined, { fallback: undefined })).toBe('main.title');
    expect(text.tryGetText('main', 'title', undefined, { fallback: undefined })).toBeUndefined();
    expect(text.getText('main', 'greeting', { name: 'Reader' }, { fallback: '{name}' })).toBe(
      '{name}'
    );
    expect(text.tryGetText('main', 'greeting', {}, { fallback: '{name}' })).toBe('{name}');
    // Only required reads diagnose missing text, even when they return a fallback.
    expect(missing).toHaveBeenCalledTimes(5);
    expect(missing).toHaveBeenCalledWith('main', key, 'en');
  });

  it('preserves hits and empty strings, does not resolve unused fallbacks, and retains interpolation failures', () => {
    const text = new TextResource(registry, [
      {
        locale: 'en',
        dictionaries: [
          {
            namespace: 'main',
            dictionary: { title: 'Welcome', blank: '', greeting: 'Hello {name}' },
            version: '1',
          },
        ],
      },
    ]).createView('en');
    const unused = vi.fn(() => {
      throw new Error('Unused fallback must not be read');
    });
    const options = Object.defineProperty({}, 'fallback', { get: unused, enumerable: true });
    for (const method of [text.getText.bind(text), text.tryGetText.bind(text)]) {
      expect(method('main', 'title', undefined, options)).toBe('Welcome');
      expect(method('main', 'blank', undefined, { fallback: 'Stored' })).toBe('');
      expect(method('main', 'greeting', { name: 0 }, { fallback: 'Stored' })).toBe('Hello 0');
      expect(() => method('main', 'greeting', {}, { fallback: 'Stored' })).toThrow(
        TextInterpolationError
      );
      expect(method('main', 'title', undefined, { locale: 'zh', fallback: '中文备用' })).toBe(
        '中文备用'
      );
    }
    expect(unused).not.toHaveBeenCalled();
    expect(() =>
      text.tryGetText('main', 'greeting', { wrong: 'Reader' }, { fallback: 'Stored' })
    ).toThrow(TextInterpolationError);
  });

  it('passes fallback and locale options through parent and local readers', () => {
    const missing = vi.fn();
    const parent = new TextResource(
      registry,
      [
        {
          locale: 'en',
          dictionaries: [
            {
              namespace: 'main',
              dictionary: { title: 'Welcome', blank: '', greeting: 'Hello {name}' },
              version: '1',
            },
          ],
        },
      ],
      { onMissing: missing }
    ).createView('en');
    const local = new TextResource(
      registry,
      [
        {
          locale: 'en',
          dictionaries: [{ namespace: 'page', dictionary: { title: 'Page' }, version: '1' }],
        },
      ],
      { onMissing: missing }
    ).createView('en', { parent });
    for (const namespace of ['main', 'page'] as const) {
      expect(
        local.getText(namespace, 'title', undefined, { locale: 'zh', fallback: 'Stored' })
      ).toBe('Stored');
      expect(local.tryGetText(namespace, 'optional', undefined, { fallback: 'Note' })).toBe('Note');
      expect(local.tryGetText(namespace, 'optional')).toBeUndefined();
    }
    expect(local.getText('page', 'title', undefined, { fallback: 'Stored' })).toBe('Page');
    expect(parent.getText('main', 'title', undefined, { fallback: 'Stored' })).toBe('Welcome');
    expect(missing).toHaveBeenCalledTimes(2);
    expect(missing).toHaveBeenCalledWith('main', 'title', 'zh');
    expect(missing).toHaveBeenCalledWith('page', 'title', 'zh');
  });

  it('rejects non-string fallback values on a miss instead of returning invalid text', () => {
    const text = new TextResource(registry, []).createView('en');
    for (const fallback of [null, 0, false, {}, []]) {
      for (const method of [text.getText.bind(text), text.tryGetText.bind(text)])
        expect(() => {
          Reflect.apply(method, undefined, ['main', 'title', undefined, { fallback }]);
        }).toThrow('Text fallback must be a string: main.title');
    }
  });
});
