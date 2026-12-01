import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  lettaModelsUrl,
  modelProviderId,
  type ChatApi,
  type ConnectedProvider,
  type ModelCatalog,
} from '../../shared/chat';
import { useResource } from '../use-resource';
import { ActionMenu } from './ActionMenu';
import { AppUpdateCard } from './AppUpdateCard';
import { ConnectProviderDialog } from './ConnectProviderDialog';
import { DisconnectProviderDialog } from './DisconnectProviderDialog';
import { PaneMessage } from './PaneMessage';
import { ProviderLogo } from './ProviderLogo';

const settingsTabs = [
  { key: 'general', label: 'General Settings' },
  { key: 'catalog', label: 'Models and Providers' },
] as const;
export type SettingsTab = (typeof settingsTabs)[number]['key'];

const catalogTabs = [
  { key: 'models', label: 'Models' },
  { key: 'providers', label: 'Providers' },
] as const;

function SettingsTabs<Key extends string>({
  id,
  label,
  tabs,
  selected,
  onSelect,
  vertical = false,
}: {
  id: string;
  label: string;
  tabs: readonly { key: Key; label: string }[];
  selected: Key;
  onSelect: (key: Key) => void;
  vertical?: boolean;
}) {
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = tabs.findIndex(({ key }) => key === selected);
    let next: number;
    if (event.key === (vertical ? 'ArrowUp' : 'ArrowLeft')) {
      next = (index + tabs.length - 1) % tabs.length;
    } else if (event.key === (vertical ? 'ArrowDown' : 'ArrowRight')) {
      next = (index + 1) % tabs.length;
    } else if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = tabs.length - 1;
    } else {
      return;
    }

    const nextTab = tabs[next];
    if (!nextTab) return;
    event.preventDefault();
    onSelect(nextTab.key);
    event.currentTarget.querySelectorAll('button')[next]?.focus();
  }

  return (
    <div
      className={vertical ? 'sidebar-content settings-sidebar-tabs' : 'settings-inline-tabs'}
      role="tablist"
      aria-label={label}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      onKeyDown={handleKeyDown}
    >
      {tabs.map(({ key, label: tabLabel }) => (
        <button
          key={key}
          id={`${id}-${key}-tab`}
          className={vertical ? 'sidebar-view-button' : undefined}
          type="button"
          role="tab"
          aria-selected={selected === key}
          aria-controls={`${id}-${key}-panel`}
          tabIndex={selected === key ? 0 : -1}
          onClick={() => onSelect(key)}
        >
          {tabLabel}
        </button>
      ))}
    </div>
  );
}

function ModelCards({ catalog }: { catalog: ModelCatalog }) {
  if (!catalog.connectedHandles) {
    return <p className="model-settings-note">Letta couldn’t report which models are connected.</p>;
  }

  const handles = new Set(catalog.connectedHandles);
  const models = catalog.models.filter(({ handle }) => handles.has(handle));
  if (!models.length) return <p className="model-settings-note">No connected models.</p>;

  const aliases = new Map(Object.entries(catalog.byokProviderAliases ?? {}));
  return (
    <ul className="model-settings-cards" aria-label="Connected models">
      {models.map(({ handle, label, providerId }) => {
        const separator = handle.indexOf('/');
        const provider = modelProviderId(handle);
        const name = label && label !== handle ? label : handle.slice(separator + 1) || handle;
        return (
          <li key={handle} className="model-settings-card">
            <ProviderLogo id={providerId ?? (provider && (aliases.get(provider) ?? provider))} />
            <div>
              <strong>{name}</strong>
              {name !== handle && <small>{handle}</small>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function ModelCardsSkeleton() {
  return (
    <div role="status" aria-label="Loading models…">
      <ul className="model-settings-cards" aria-hidden="true">
        {Array.from({ length: 4 }, (_, index) => (
          <li key={index} className="model-settings-card">
            <span className="provider-icon skeleton" />
            <div className="model-settings-skeleton-lines">
              <span className="skeleton" />
              <span className="skeleton" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ProviderCardsSkeleton() {
  return (
    <div role="status" aria-label="Loading providers…">
      <ul className="model-settings-cards" aria-hidden="true">
        {Array.from({ length: 3 }, (_, index) => (
          <li key={index} className="model-settings-card">
            <span className="provider-icon skeleton" />
            <div className="model-settings-skeleton-lines">
              <span className="skeleton" />
              <span className="skeleton" />
            </div>
            <span className="provider-card-skeleton-action skeleton" />
          </li>
        ))}
      </ul>
    </div>
  );
}

function ProviderCards({
  providers,
  onDisconnect,
}: {
  providers: ConnectedProvider[];
  onDisconnect: (provider: ConnectedProvider) => void;
}) {
  if (!providers.length) return <p className="model-settings-note">No connected providers.</p>;

  return (
    <ul className="model-settings-cards" aria-label="Connected providers">
      {providers.map((provider) => (
        <li key={provider.providerName} className="model-settings-card">
          <ProviderLogo id={provider.providerId} />
          <div>
            <strong>{provider.name}</strong>
            {provider.name !== provider.providerName && <small>{provider.providerName}</small>}
          </div>
          <ActionMenu
            label={`Actions for ${provider.providerName}`}
            actions={[
              { label: 'Disconnect', onSelect: () => onDisconnect(provider), destructive: true },
            ]}
          />
        </li>
      ))}
    </ul>
  );
}

export function SettingsView({
  api,
  settingsTab,
  onSettingsTabChange,
  generalSettings,
  cloud,
}: {
  api: ChatApi;
  settingsTab: SettingsTab;
  onSettingsTabChange: (tab: SettingsTab) => void;
  generalSettings: ReactNode;
  cloud: boolean;
}) {
  const id = useId();
  const connectButton = useRef<HTMLButtonElement>(null);
  const [catalogTab, setCatalogTab] = useState<(typeof catalogTabs)[number]['key']>('models');
  const [showConnect, setShowConnect] = useState(false);
  const [disconnecting, setDisconnecting] = useState<ConnectedProvider>();
  const [notice, setNotice] = useState('');
  const models = useResource(api.listModelCatalog, cloud ? undefined : 'settings');
  const providers = useResource(api.listConnectedProviders, cloud ? undefined : 'settings');
  const visibleTabs = cloud
    ? settingsTabs.map((tab) => (tab.key === 'catalog' ? { ...tab, label: 'Models' } : tab))
    : settingsTabs;

  function refresh() {
    models.refresh();
    providers.refresh();
  }

  return (
    <>
      <aside id="conversation-sidebar" className="conversation-pane" aria-label="Settings sidebar">
        <header className="sidebar-header">
          <h2>Settings</h2>
        </header>
        <SettingsTabs
          id={id}
          label="Settings"
          tabs={visibleTabs}
          selected={settingsTab}
          onSelect={onSettingsTabChange}
          vertical
        />
      </aside>
      <main className="settings-pane" aria-label="Settings content">
        <div
          className="model-settings"
          role="tabpanel"
          id={`${id}-catalog-panel`}
          aria-labelledby={`${id}-catalog-tab`}
          hidden={settingsTab !== 'catalog'}
        >
          <header className="model-settings-heading">
            <h2>{cloud ? 'Models' : 'Models and providers'}</h2>
            {cloud ? (
              <a
                className="settings-action settings-link"
                href={lettaModelsUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Configure models
              </a>
            ) : (
              <div className="model-settings-controls">
                <SettingsTabs
                  id={id}
                  label="Models and Providers"
                  tabs={catalogTabs}
                  selected={catalogTab}
                  onSelect={setCatalogTab}
                />
                <button
                  ref={connectButton}
                  type="button"
                  className="settings-action"
                  onClick={() => setShowConnect(true)}
                >
                  + New provider
                </button>
              </div>
            )}
          </header>
          {!cloud && (
            <>
              {notice && (
                <p className="model-settings-note model-settings-notice" role="status">
                  {notice}
                </p>
              )}
              <div
                role="tabpanel"
                id={`${id}-models-panel`}
                aria-labelledby={`${id}-models-tab`}
                hidden={catalogTab !== 'models'}
                tabIndex={0}
              >
                {models.result.status === 'loading' && <ModelCardsSkeleton />}
                {models.result.status === 'error' && (
                  <PaneMessage title="Couldn’t load models" onRetry={models.refresh}>
                    {models.result.message}
                  </PaneMessage>
                )}
                {models.result.status === 'ready' && <ModelCards catalog={models.result.data} />}
              </div>
              <div
                role="tabpanel"
                id={`${id}-providers-panel`}
                aria-labelledby={`${id}-providers-tab`}
                hidden={catalogTab !== 'providers'}
                tabIndex={0}
              >
                {providers.result.status === 'loading' && <ProviderCardsSkeleton />}
                {providers.result.status === 'error' && (
                  <PaneMessage title="Couldn’t load providers" onRetry={providers.refresh}>
                    {providers.result.message}
                  </PaneMessage>
                )}
                {providers.result.status === 'ready' && (
                  <ProviderCards
                    providers={providers.result.data}
                    onDisconnect={setDisconnecting}
                  />
                )}
              </div>
            </>
          )}
        </div>
        <div
          className="model-settings"
          role="tabpanel"
          id={`${id}-general-panel`}
          aria-labelledby={`${id}-general-tab`}
          hidden={settingsTab !== 'general'}
          tabIndex={0}
        >
          {settingsTab === 'general' && (
            <>
              <AppUpdateCard />
              {generalSettings}
            </>
          )}
        </div>
        {showConnect && (
          <ConnectProviderDialog
            api={api}
            onClose={() => setShowConnect(false)}
            onConnected={(name) => {
              setNotice(`${name} connected.`);
              refresh();
            }}
          />
        )}
        {disconnecting && (
          <DisconnectProviderDialog
            provider={disconnecting}
            onClose={(confirmed) => {
              setDisconnecting(undefined);
              if (confirmed) connectButton.current?.focus();
            }}
            onConfirm={async () => {
              await api.disconnectProvider(disconnecting.providerId, disconnecting.providerName);
              setNotice(`${disconnecting.name} disconnected.`);
              refresh();
            }}
          />
        )}
      </main>
    </>
  );
}
