import { useId } from 'react';
import type { CloudApiKeyProfile, ConnectionType, Environment } from '../../shared/chat';

const environments = {
  local: { name: 'Local', description: 'Self-hosted Letta agents' },
  cloud: { name: 'Cloud', description: 'Agents hosted on Letta Cloud' },
};

export function EnvironmentIcon({ environment }: { environment: Environment }) {
  return (
    <svg
      className="environment-icon"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {environment === 'local' ? (
        <path d="M4 4.5h12a1 1 0 0 1 1 1v7H3v-7a1 1 0 0 1 1-1ZM3 12.5l-1 3h16l-1-3" />
      ) : (
        <path d="M5.5 14.5a3 3 0 0 1-.6-5.9 5 5 0 0 1 9.4-1.1 3.5 3.5 0 0 1 .2 7Z" />
      )}
    </svg>
  );
}

export function EnvironmentPicker({
  connectionType,
  environment,
  cloudProfiles,
  cloudWorkspaceId,
  onSelect,
  onConfigure,
}: {
  connectionType: ConnectionType;
  environment: Environment;
  cloudProfiles?: CloudApiKeyProfile[];
  cloudWorkspaceId?: string;
  onSelect: (environment: Environment, workspaceId?: string) => void;
  onConfigure: () => void;
}) {
  const id = useId();
  const label =
    (environment === 'cloud' &&
      cloudProfiles?.find((profile) => profile.workspaceId === cloudWorkspaceId)?.name) ||
    environments[environment].name;
  const cloudOptions = cloudProfiles?.length
    ? cloudProfiles
    : [{ name: environments.cloud.name, workspaceId: undefined }];
  return (
    <div className="environment-picker">
      <button type="button" className="environment-pill" popoverTarget={id} title={label}>
        <EnvironmentIcon environment={environment} />
        <span>{label}</span>
      </button>
      <div
        id={id}
        popover="auto"
        className="environment-popover"
        role="group"
        aria-label="Agent environment"
      >
        {connectionType !== 'Cloud' && (
          <button
            type="button"
            className="environment-option"
            popoverTarget={id}
            popoverTargetAction="hide"
            aria-current={environment === 'local' ? 'true' : undefined}
            disabled={environment === 'local'}
            onClick={() => onSelect('local')}
          >
            <EnvironmentIcon environment="local" />
            <span className="environment-option-copy">
              <strong>{environments.local.name}</strong>
              <small>{environments.local.description}</small>
            </span>
          </button>
        )}
        {connectionType === 'Both' && <hr className="environment-divider" />}
        {connectionType !== 'Local' &&
          cloudOptions.map(({ name, workspaceId }) => {
            const current =
              environment === 'cloud' && (!workspaceId || workspaceId === cloudWorkspaceId);
            return (
              <button
                key={workspaceId ?? 'cloud'}
                type="button"
                className="environment-option"
                popoverTarget={id}
                popoverTargetAction="hide"
                disabled={current}
                aria-current={current ? 'true' : undefined}
                onClick={() => onSelect('cloud', workspaceId)}
              >
                <EnvironmentIcon environment="cloud" />
                <span className="environment-option-copy">
                  <strong>{name}</strong>
                  <small>{environments.cloud.description}</small>
                </span>
              </button>
            );
          })}
        <hr className="environment-divider" />
        <button
          type="button"
          className="environment-option"
          popoverTarget={id}
          popoverTargetAction="hide"
          onClick={onConfigure}
        >
          Configure Letta Settings
        </button>
      </div>
    </div>
  );
}
