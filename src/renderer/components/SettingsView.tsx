import { useId, useRef, useState } from 'react';
import type { ChatApi, ConnectedProvider, ModelCatalog } from '../../shared/chat';
import { useResource } from '../use-resource';
import { ActionMenu } from './ActionMenu';
import { ConnectProviderDialog } from './ConnectProviderDialog';
import { DisconnectProviderDialog } from './DisconnectProviderDialog';
import { PaneMessage } from './PaneMessage';

const tabs = ['Models', 'Providers'] as const;
type Tab = (typeof tabs)[number];

function ModelList({ catalog }: { catalog: ModelCatalog }) {
  if (!catalog.connectedHandles) {
    return <p className="model-settings-note">Letta couldn’t report which models are connected.</p>;
  }

  const handles = new Set(catalog.connectedHandles);
  const models = catalog.models.filter(({ handle }) => handles.has(handle));
  if (!models.length) return <p className="model-settings-note">No connected models.</p>;

  return (
    <ul className="model-settings-list" aria-label="Connected models">
      {models.map(({ handle, label }) => (
        <li key={handle}>
          <div>
            <strong>{label || handle}</strong>
            {label && label !== handle && <small>{handle}</small>}
          </div>
        </li>
      ))}
    </ul>
  );
}

function ProviderList({
  providers,
  onDisconnect,
}: {
  providers: ConnectedProvider[];
  onDisconnect: (provider: ConnectedProvider) => void;
}) {
  if (!providers.length) return <p className="model-settings-note">No connected providers.</p>;

  return (
    <ul className="model-settings-list" aria-label="Connected providers">
      {providers.map((provider) => (
        <li key={provider.providerName}>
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

export function SettingsView({ api }: { api: ChatApi }) {
  const id = useId();
  const tabButtons = useRef<Partial<Record<Tab, HTMLButtonElement>>>({});
  const [tab, setTab] = useState<Tab>('Models');
  const [showConnect, setShowConnect] = useState(false);
  const [disconnecting, setDisconnecting] = useState<ConnectedProvider>();
  const [notice, setNotice] = useState('');
  const models = useResource(api.listModelCatalog, tab === 'Models' ? tab : undefined);
  const providers = useResource(api.listConnectedProviders, tab === 'Providers' ? tab : undefined);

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
      </aside>
      <main className="settings-pane" aria-label="Settings content">
        <section className="model-settings">
          <div className="model-settings-heading">
            <div className="model-settings-toolbar" role="tablist" aria-label="Model settings">
              {tabs.map((item) => (
                <button
                  key={item}
                  ref={(button) => {
                    tabButtons.current[item] = button ?? undefined;
                  }}
                  id={`${id}-${item}`}
                  type="button"
                  role="tab"
                  aria-selected={tab === item}
                  aria-controls={`${id}-panel-${item}`}
                  tabIndex={tab === item ? 0 : -1}
                  onClick={() => setTab(item)}
                  onKeyDown={(event) => {
                    let next: Tab;
                    switch (event.key) {
                      case 'ArrowLeft':
                      case 'ArrowRight':
                        next = item === 'Models' ? 'Providers' : 'Models';
                        break;
                      case 'Home':
                        next = 'Models';
                        break;
                      case 'End':
                        next = 'Providers';
                        break;
                      default:
                        return;
                    }
                    event.preventDefault();
                    setTab(next);
                    tabButtons.current[next]?.focus();
                  }}
                >
                  {item}
                </button>
              ))}
            </div>
            <button type="button" className="settings-action" onClick={() => setShowConnect(true)}>
              Connect provider
            </button>
          </div>
          {notice && (
            <p className="model-settings-note" role="status">
              {notice}
            </p>
          )}
          <div
            role="tabpanel"
            id={`${id}-panel-Models`}
            aria-labelledby={`${id}-Models`}
            hidden={tab !== 'Models'}
            tabIndex={0}
          >
            {tab === 'Models' && (
              <>
                {models.result.status === 'loading' && (
                  <p className="model-settings-note" role="status">
                    Loading models…
                  </p>
                )}
                {models.result.status === 'error' && (
                  <PaneMessage title="Couldn’t load models" onRetry={models.refresh}>
                    {models.result.message}
                  </PaneMessage>
                )}
                {models.result.status === 'ready' && <ModelList catalog={models.result.data} />}
              </>
            )}
          </div>
          <div
            role="tabpanel"
            id={`${id}-panel-Providers`}
            aria-labelledby={`${id}-Providers`}
            hidden={tab !== 'Providers'}
            tabIndex={0}
          >
            {tab === 'Providers' && (
              <>
                {providers.result.status === 'loading' && (
                  <p className="model-settings-note" role="status">
                    Loading providers…
                  </p>
                )}
                {providers.result.status === 'error' && (
                  <PaneMessage title="Couldn’t load providers" onRetry={providers.refresh}>
                    {providers.result.message}
                  </PaneMessage>
                )}
                {providers.result.status === 'ready' && (
                  <ProviderList providers={providers.result.data} onDisconnect={setDisconnecting} />
                )}
              </>
            )}
          </div>
        </section>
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
              if (confirmed) tabButtons.current.Providers?.focus();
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
