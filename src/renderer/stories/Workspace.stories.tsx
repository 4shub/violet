import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent } from 'storybook/test';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { App } from '../App';
import { ConnectProviderDialog } from '../components/ConnectProviderDialog';
import { createDemoChat, scenarios, type Scenario } from './demo-chat';
import {
  decodeTheme,
  defaultValue,
  encodeTheme,
  groups,
  palettes,
  type Appearance,
  type ThemeOverrides,
} from './theme-dials';
import './theme-playground.css';

function DemoWorkspace({ scenario }: { scenario: Scenario }) {
  const api = useMemo(() => createDemoChat(scenario), [scenario]);
  return <App key={scenario} api={api} />;
}

type Dial = (typeof groups)[number]['dials'][number];

function ThemeControl({
  dial,
  value,
  onChange,
}: {
  dial: Dial;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="theme-dial">
      <span>{dial.label}</span>
      {dial.type === 'color' && (
        <span className="theme-dial-value">
          <input type="color" value={value} onChange={(event) => onChange(event.target.value)} />
          <code>{value}</code>
        </span>
      )}
      {dial.type === 'select' && (
        <select value={value} onChange={(event) => onChange(event.target.value)}>
          {dial.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
      {dial.type === 'range' && (
        <span className="theme-dial-value">
          <input
            type="range"
            min={dial.min}
            max={dial.max}
            step={dial.step}
            value={dial.unit ? value.slice(0, -dial.unit.length) : value}
            onChange={(event) => onChange(event.target.value + dial.unit)}
          />
          <output>{value}</output>
        </span>
      )}
    </label>
  );
}

const darkPreference = '(prefers-color-scheme: dark)';

function subscribeToAppearance(listener: () => void) {
  const query = window.matchMedia(darkPreference);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}

function getSystemAppearance(): Appearance {
  return window.matchMedia(darkPreference).matches ? 'dark' : 'light';
}

function ThemePlayground() {
  const [scenario, setScenario] = useState<Scenario>('populated');
  const [appearance, setAppearance] = useState<Appearance | 'system'>('system');
  const systemAppearance = useSyncExternalStore(subscribeToAppearance, getSystemAppearance);
  const palette = appearance === 'system' ? systemAppearance : appearance;
  const [edits, setEdits] = useState<Record<Appearance, ThemeOverrides>>({ light: {}, dark: {} });
  const [input, setInput] = useState('');
  const [feedback, setFeedback] = useState('');
  const overrides = edits[palette];
  const hash = encodeTheme(overrides, palette);

  function updateDial(dial: Dial, value: string) {
    setFeedback('');
    setEdits((current) => {
      const next = { ...current[palette] };
      if (value === defaultValue(dial, palette)) delete next[dial.token];
      else next[dial.token] = value;
      return { ...current, [palette]: next };
    });
  }

  async function copyHash() {
    try {
      await navigator.clipboard.writeText(hash);
      setFeedback('Theme hash copied.');
    } catch {
      setFeedback('Select the export field to copy the theme hash.');
    }
  }

  function applyHash() {
    try {
      const imported = decodeTheme(input);
      setAppearance(imported.appearance);
      setEdits((current) => ({ ...current, [imported.appearance]: imported.overrides }));
      setFeedback('Theme applied.');
    } catch {
      setFeedback('That theme hash is invalid or unsupported.');
    }
  }

  return (
    <div className="theme-playground">
      <div
        className="theme-preview"
        style={appearance === 'system' ? overrides : { ...palettes[palette], ...overrides }}
      >
        <DemoWorkspace scenario={scenario} />
      </div>
      <aside className="theme-controls" aria-label="Theme controls">
        <header className="theme-toolbar">
          <h2>Theme playground</h2>
          <button
            type="button"
            onClick={() => {
              setEdits((current) => ({ ...current, [palette]: {} }));
              setInput('');
              setFeedback('Base theme restored.');
            }}
          >
            Reset
          </button>
        </header>
        <div className="theme-control-scroll">
          <label className="theme-dial">
            <span>Appearance</span>
            <select
              value={appearance}
              onChange={(event) => {
                const value = event.target.value;
                if (value === 'system' || value === 'light' || value === 'dark')
                  setAppearance(value);
                setFeedback('');
              }}
            >
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
          <label className="theme-dial">
            <span>App state</span>
            <select
              value={scenario}
              onChange={(event) => setScenario(event.target.value as Scenario)}
            >
              {Object.entries(scenarios).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {groups.map(({ name, dials }, index) => (
            <details key={name} open={index === 0}>
              <summary>{name}</summary>
              {dials.map((dial) => (
                <ThemeControl
                  key={dial.token}
                  dial={dial}
                  value={overrides[dial.token] ?? defaultValue(dial, palette)}
                  onChange={(value) => updateDial(dial, value)}
                />
              ))}
            </details>
          ))}
        </div>
        <section className="theme-share" aria-label="Share a theme">
          <label>
            <span>Theme hash</span>
            <input value={hash} readOnly onFocus={(event) => event.currentTarget.select()} />
          </label>
          <button type="button" onClick={() => void copyHash()}>
            Copy hash
          </button>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              applyHash();
            }}
          >
            <label>
              <span>Import hash</span>
              <input
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder="#violet-theme-v1.…"
              />
            </label>
            <button type="submit" disabled={!input.trim()}>
              Apply
            </button>
          </form>
          <p role="status">{feedback}</p>
        </section>
      </aside>
    </div>
  );
}

const meta = {
  title: 'Violet/Workspace',
  component: DemoWorkspace,
  args: { scenario: 'populated' },
} satisfies Meta<typeof DemoWorkspace>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  name: 'Theme playground',
  render: () => <ThemePlayground />,
};
export const ActiveConversation: Story = {};
export const LongConversation: Story = { args: { scenario: 'longChat' } };
export const ThinkingAndToolCalls: Story = { args: { scenario: 'chatActivity' } };
export const AgentMemory: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Memory' }));
  },
};
export const LoadingMemory: Story = { ...AgentMemory, args: { scenario: 'loadingMemory' } };
export const AgentSchedules: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Schedules' }));
  },
};
export const LoadingSchedules: Story = {
  ...AgentSchedules,
  args: { scenario: 'loadingSchedules' },
};
const pendingProviders: ReturnType<typeof createDemoChat>['listProviders'] = () =>
  new Promise(() => {});

function ProviderPickerPreview({ loading = false }: { loading?: boolean }) {
  const api = useMemo(() => {
    const demo = createDemoChat('populated');
    return loading ? { ...demo, listProviders: pendingProviders } : demo;
  }, [loading]);
  const [open, setOpen] = useState(true);
  return (
    <div className="workspace">
      <button type="button" className="settings-action" onClick={() => setOpen(true)}>
        Connect provider
      </button>
      {open && (
        <ConnectProviderDialog api={api} onClose={() => setOpen(false)} onConnected={() => {}} />
      )}
    </div>
  );
}

export const ProviderPicker: Story = { render: () => <ProviderPickerPreview /> };
export const LoadingProviders: Story = { render: () => <ProviderPickerPreview loading /> };
export const LoadingAgents: Story = { args: { scenario: 'loading' } };
export const LoadingConversations: Story = { args: { scenario: 'loadingChats' } };
export const NewConversation: Story = { args: { scenario: 'blank' } };
export const NoConversations: Story = { args: { scenario: 'agents' } };
export const NoAgents: Story = { args: { scenario: 'empty' } };
export const ConnectionError: Story = { args: { scenario: 'error' } };
