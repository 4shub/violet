import { describe, expect, it } from 'vitest';
import { decodeTheme, defaultValue, encodeTheme, groups } from './theme-dials';

describe('theme hash', () => {
  it('round-trips overrides in a stable order and leaves out base values', () => {
    const changes = { '--rail-width': '64px', '--color-canvas': '#202020' };
    const canvas = groups
      .flatMap(({ dials }) => dials)
      .find(({ token }) => token === '--color-canvas');
    if (!canvas) throw new Error('Missing canvas dial');

    const hash = encodeTheme(changes);
    expect(decodeTheme(hash)).toEqual({ appearance: 'light', overrides: changes });
    expect(encodeTheme({ '--color-canvas': '#202020', '--rail-width': '64px' })).toBe(hash);
    expect(encodeTheme({ '--color-canvas': defaultValue(canvas) })).toBe(encodeTheme({}));
    expect(defaultValue(canvas, 'dark')).not.toBe(defaultValue(canvas));
    expect(decodeTheme(encodeTheme(changes, 'dark'))).toEqual({
      appearance: 'dark',
      overrides: changes,
    });
  });

  it('sources a default for every dial from the CSS and rejects unsupported values', () => {
    for (const { dials } of groups) {
      for (const dial of dials) expect(defaultValue(dial)).not.toBe('');
    }

    expect(() => decodeTheme(encodeTheme({ '--unknown': 'red' }))).toThrow();
    expect(() => decodeTheme(encodeTheme({ '--color-canvas': 'url(test)' }))).toThrow();
    expect(() => decodeTheme(encodeTheme({ '--rail-width': '5000px' }))).toThrow();
    expect(() => decodeTheme('#violet-theme-v1.invalid')).toThrow();
  });
});
