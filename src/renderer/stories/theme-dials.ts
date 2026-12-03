import themeSource from '../theme.css?raw';
import darkThemeSource from '../theme-dark.css?raw';

type Dial = {
  token: `--${string}`;
  label: string;
} & (
  | { type: 'color' }
  | { type: 'range'; min: number; max: number; step: number; unit: string }
  | { type: 'select'; options: ReadonlyArray<{ label: string; value: string }> }
);

function color(token: Dial['token'], label: string): Dial {
  return { token, label, type: 'color' };
}

function range(
  token: Dial['token'],
  label: string,
  { min, max, unit = 'px', step = 1 }: { min: number; max: number; unit?: string; step?: number },
): Dial {
  return { token, label, type: 'range', min, max, unit, step };
}

export const groups: ReadonlyArray<{ name: string; dials: readonly Dial[] }> = [
  {
    name: 'Palette',
    dials: [
      color('--color-canvas', 'Chat background'),
      color('--color-sidebar', 'Conversation sidebar'),
      color('--color-header', 'Window bar and agent rail'),
      color('--color-surface', 'Composer'),
      color('--color-text', 'Text'),
      color('--color-muted', 'Muted text'),
      color('--color-border', 'Dividers'),
      color('--color-border-strong', 'Control borders'),
      color('--color-hover', 'Hover'),
      color('--color-scrollbar-thumb', 'Scrollbar thumb'),
      color('--color-error', 'Error text'),
      color('--color-accent', 'Accent'),
      color('--color-on-accent', 'Text on accent'),
      color('--color-accent-text', 'Accent text'),
      color('--color-accent-surface', 'New Chat pressed'),
      color('--color-accent-hover', 'New Chat hover'),
      color('--color-selection', 'Selected conversation'),
      color('--color-bubble', 'Your message bubble'),
      color('--color-memory-core', 'Core memory tiles'),
      color('--color-memory-external', 'External memory tiles'),
      color('--color-memory-skills', 'Skill memory tiles'),
      {
        token: '--color-scheme',
        label: 'Native controls',
        type: 'select',
        options: [
          { label: 'Dark', value: 'dark' },
          { label: 'Light', value: 'light' },
        ],
      },
    ],
  },
  {
    name: 'Typography',
    dials: [
      {
        token: '--font-family',
        label: 'Font family',
        type: 'select',
        options: [
          { label: 'System', value: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" },
          { label: 'Rounded', value: "ui-rounded, 'Trebuchet MS', sans-serif" },
          { label: 'Serif', value: 'Georgia, serif' },
          { label: 'Monospace', value: 'ui-monospace, monospace' },
        ],
      },
      range('--font-size-body', 'Body size', { min: 11, max: 24 }),
      range('--font-size-label', 'Label size', { min: 9, max: 18 }),
      range('--font-size-small', 'Small text size', { min: 10, max: 20 }),
      range('--font-size-detail', 'Detail size', { min: 10, max: 22 }),
      range('--font-size-heading', 'Empty state heading', { min: 12, max: 32 }),
      range('--font-size-brand', 'Wordmark size', { min: 14, max: 30 }),
      range('--font-weight-semibold', 'Control weight', { min: 400, max: 850, unit: '', step: 10 }),
      range('--font-weight-bold', 'Heading weight', { min: 400, max: 900, unit: '', step: 10 }),
      range('--line-height-body', 'Line height', { min: 1.2, max: 2, unit: '', step: 0.01 }),
    ],
  },
  {
    name: 'Layout and shape',
    dials: [
      range('--rail-width', 'Agent rail width', { min: 44, max: 86 }),
      range('--scrollbar-size', 'Scrollbar width', { min: 4, max: 16 }),
      range('--conversation-width', 'Conversation width', { min: 150, max: 360 }),
      range('--header-height', 'Header height', { min: 44, max: 92 }),
      range('--conversation-row-height', 'Conversation row height', { min: 28, max: 60 }),
      range('--chat-content-width', 'Chat content width', { min: 320, max: 1040 }),
      range('--message-gap', 'Message spacing', { min: 6, max: 48 }),
      range('--avatar-size', 'Avatar size', { min: 22, max: 56 }),
      range('--avatar-size-small', 'Small avatar size', { min: 20, max: 44 }),
      range('--radius-avatar', 'Avatar radius', { min: 0, max: 28 }),
      range('--radius-window', 'Frame corner radius', { min: 0, max: 32 }),
      range('--radius-small', 'Small radius', { min: 0, max: 20 }),
      range('--radius-medium', 'Medium radius', { min: 0, max: 24 }),
      range('--radius-large', 'Large radius', { min: 0, max: 32 }),
    ],
  },
  {
    name: 'Avatar palette',
    dials: [
      color('--avatar-pixel-1', 'Pixel color 1'),
      color('--avatar-pixel-2', 'Pixel color 2'),
      color('--avatar-pixel-3', 'Pixel color 3'),
      color('--avatar-pixel-4', 'Pixel color 4'),
      color('--avatar-pixel-5', 'Pixel color 5'),
    ],
  },
];

function readTokens(source: string): ThemeOverrides {
  const tokens: ThemeOverrides = {};
  for (const [, token, value] of source.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)) {
    if (token && value) tokens[token] = value.trim();
  }
  return tokens;
}

export type ThemeOverrides = Record<string, string>;
export type Appearance = 'light' | 'dark';
const light = readTokens(themeSource);
export const palettes = { light, dark: { ...light, ...readTokens(darkThemeSource) } };

export function defaultValue(dial: Dial, appearance: Appearance = 'light'): string {
  return palettes[appearance][dial.token] ?? '';
}

const prefix = '#violet-theme-v1.';
const byToken = new Map(groups.flatMap(({ dials }) => dials.map((dial) => [dial.token, dial])));
const retiredAvatarColor =
  /^(?:--color-avatar-text|--avatar-(?:orchid|lilac|blue|green|peach)-(?:start|end))$/;

export function encodeTheme(overrides: ThemeOverrides, appearance: Appearance = 'light'): string {
  const pairs = Object.entries(overrides)
    .filter(([token, value]) => palettes[appearance][token] !== value)
    .sort(([left], [right]) => left.localeCompare(right));
  if (appearance === 'dark') pairs.unshift(['appearance', appearance]);
  return (
    prefix +
    btoa(JSON.stringify(Object.fromEntries(pairs)))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')
  );
}

export function decodeTheme(hash: string): { appearance: Appearance; overrides: ThemeOverrides } {
  const input = hash.trim();
  if (!input.startsWith(prefix) || input.length > 12_000)
    throw new Error('Enter a Violet theme hash.');
  const raw: unknown = JSON.parse(
    atob(input.slice(prefix.length).replace(/-/g, '+').replace(/_/g, '/')),
  );
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid theme hash.');

  const values: Array<[string, string]> = [];
  let appearance: Appearance = 'light';
  for (const [token, value] of Object.entries(raw as Record<string, unknown>)) {
    if (token === 'appearance' && (value === 'light' || value === 'dark')) {
      appearance = value;
      continue;
    }
    // Earlier hashes can contain overrides for the separate workspace radius and rail color.
    if (token === '--radius-workspace') continue;
    if (
      (retiredAvatarColor.test(token) || token === '--color-rail') &&
      typeof value === 'string' &&
      /^#[0-9a-f]{6}$/i.test(value)
    ) {
      continue;
    }
    const dial = byToken.get(token as Dial['token']);
    if (!dial || typeof value !== 'string' || !validValue(dial, value)) {
      throw new Error(`Invalid theme value for ${token}.`);
    }
    values.push([token, value]);
  }
  return { appearance, overrides: Object.fromEntries(values) };
}

function validValue(dial: Dial, value: string) {
  switch (dial.type) {
    case 'color':
      return /^#[0-9a-f]{6}$/i.test(value);
    case 'select':
      return dial.options.some((option) => option.value === value);
    case 'range': {
      const number = dial.unit ? value.slice(0, -dial.unit.length) : value;
      const parsed = Number(number);
      return (
        /^\d+(?:\.\d+)?$/.test(number) &&
        value.endsWith(dial.unit) &&
        parsed >= dial.min &&
        parsed <= dial.max
      );
    }
  }
}
