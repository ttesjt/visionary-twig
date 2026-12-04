import { describe, expect, it, vi } from 'vitest';
import { deriveTextContract } from '../contracts/dictionary.js';
import { TextResource } from './text-resource.js';
import { TextInterpolationError } from './interpolation.js';

const artwork = { 'first.title': 'First work', 'first.body': '', 'second.title': 'Second work' };
const registry = {
  'personal-artwork': deriveTextContract(artwork),
  main: deriveTextContract({ title: 'Welcome', greeting: 'Hello {name}' }),
};

describe('optional text lookups', () => {
  it('accepts dynamic keys, preserves empty strings and falls back only on absence', () => {
    const missing = vi.fn(() => {
      throw new Error('Missing diagnostics must not run');
    });
    const text = new TextResource(
      registry,
      [
        {
          locale: 'en',
          dictionaries: [{ namespace: 'personal-artwork', dictionary: artwork, version: '1' }],
        },
      ],
      { onMissing: missing }
    ).createView('en');
    const id: string = 'second';
    expect(text.tryGetText('personal-artwork', `${id}.body`) ?? 'Note').toBe('Note');
    expect(text.tryGetText('personal-artwork', 'first.body') ?? 'Note').toBe('');
    expect(text.tryGetText('personal-artwork', 'second.title')).toBe('Second work');
    expect(text.tryGetText('unknown', 'body')).toBeUndefined();
    expect(text.tryGetText('main', 'title')).toBeUndefined();
    expect(
      text.tryGetText('personal-artwork', 'first.title', undefined, { locale: 'zh' })
    ).toBeUndefined();
    for (const key of ['constructor', 'toString', '__proto__'])
      expect(text.tryGetText('personal-artwork', key)).toBeUndefined();
    expect(missing).not.toHaveBeenCalled();
  });

  it('shares raw-template, interpolation and explicit locale behavior with getText', () => {
    const dictionary = { title: 'Welcome', greeting: 'Hello {name}' };
    const text = new TextResource(registry, [
      { locale: 'en', dictionaries: [{ namespace: 'main', dictionary, version: '1' }] },
      {
        locale: 'zh',
        dictionaries: [
          {
            namespace: 'main',
            dictionary: { title: '欢迎', greeting: '你好，{name}' },
            version: '1',
          },
        ],
      },
    ]).createView('en');
    expect(text.tryGetText('main', 'greeting')).toBe('Hello {name}');
    expect(text.tryGetText('main', 'greeting', { name: 0 })).toBe('Hello 0');
    expect(text.tryGetText('main', 'greeting', { name: '' })).toBe('Hello ');
    expect(text.tryGetText('main', 'greeting', { name: '{literal}' })).toBe('Hello {literal}');
    expect(text.tryGetText('main', 'title', undefined, { locale: 'zh' })).toBe('欢迎');
    expect(() => text.tryGetText('main', 'greeting', {})).toThrow(TextInterpolationError);
    expect(() => text.tryGetText('main', 'greeting', { wrong: 'value' })).toThrow(
      TextInterpolationError
    );
    const getter = vi.fn(() => {
      throw new Error('Accessor must not run');
    });
    const values = Object.defineProperty({}, 'name', { get: getter, enumerable: true });
    expect(() => text.tryGetText('main', 'greeting', values)).toThrow(TextInterpolationError);
    expect(text.tryGetText('main', 'absent', values)).toBeUndefined();
    expect(getter).not.toHaveBeenCalled();
  });

  it('preserves strict dictionary preparation and getText diagnostics', () => {
    const missing = vi.fn();
    const resource = new TextResource(registry, [], { onMissing: missing });
    const text = resource.createView('en');
    expect(text.tryGetText('main', 'title')).toBeUndefined();
    expect(missing).not.toHaveBeenCalled();
    expect(() => resource.createView('en', { required: { main: '1' } })).toThrow(/not prepared/);
    expect(text.getText('main', 'title')).toBe('main.title');
    expect(missing).toHaveBeenCalledExactlyOnceWith('main', 'title', 'en');
    expect(
      () =>
        new TextResource(registry, [
          {
            locale: 'en',
            dictionaries: [
              {
                namespace: 'personal-artwork',
                dictionary: { 'first.title': 'First work' },
                version: '1',
              },
            ],
          },
        ])
    ).toThrow(/Missing text keys/);
  });
});
