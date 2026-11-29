import { useId, useRef, useState, type ReactNode } from 'react';
import type { ChatComputer, DeviceDirectories } from '../../shared/chat';
import { describeError } from '../use-resource';
import { EnvironmentIcon } from './EnvironmentPicker';

const computers = [
  { kind: 'device', name: 'This device' },
  { kind: 'cloud', name: 'Cloud' },
] as const;

function ComposerIconButton({
  label,
  tooltip,
  disabled,
  popoverTarget,
  onClick,
  children,
}: {
  label: string;
  tooltip: string;
  disabled: boolean;
  popoverTarget?: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  const hint = useRef<HTMLSpanElement>(null);

  return (
    <div
      className="composer-icon-control"
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch') hint.current?.showPopover();
      }}
      onPointerLeave={(event) => {
        if (!event.currentTarget.querySelector(':focus-visible')) hint.current?.hidePopover();
      }}
    >
      <button
        className="composer-icon-button"
        type="button"
        aria-label={label}
        disabled={disabled}
        popoverTarget={popoverTarget}
        onFocus={(event) => {
          if (event.currentTarget.matches(':focus-visible')) hint.current?.showPopover();
        }}
        onBlur={(event) => {
          if (!event.currentTarget.parentElement?.matches(':hover')) hint.current?.hidePopover();
        }}
        onClick={() => {
          hint.current?.hidePopover();
          onClick?.();
        }}
      >
        {children}
      </button>
      <span ref={hint} popover="hint" role="tooltip" className="composer-icon-tooltip">
        {tooltip}
      </span>
    </div>
  );
}

export function ComputerPicker({
  computer,
  disabled,
  onChange,
}: {
  computer: ChatComputer['kind'];
  disabled: boolean;
  onChange: (computer: ChatComputer['kind']) => void;
}) {
  const id = useId();
  const name = computer === 'device' ? 'This device' : 'Cloud';

  return (
    <>
      <ComposerIconButton
        popoverTarget={id}
        label={`Execution environment: ${name}`}
        tooltip={name}
        disabled={disabled}
      >
        <EnvironmentIcon environment="local" />
      </ComposerIconButton>
      <div
        id={id}
        popover="auto"
        className="environment-popover composer-computer-popover"
        role="group"
        aria-label="Execution environments"
      >
        {computers.map(({ kind, name }) => (
          <button
            key={kind}
            className="environment-option"
            type="button"
            popoverTarget={id}
            popoverTargetAction="hide"
            aria-pressed={computer === kind}
            disabled={disabled}
            onClick={() => onChange(kind)}
          >
            <EnvironmentIcon environment={kind === 'cloud' ? 'cloud' : 'local'} />
            {name}
          </button>
        ))}
      </div>
    </>
  );
}

function shortenPath(path: string) {
  const characters = Array.from(path);
  if (characters.length <= 52) return path;
  return `${characters.slice(0, 23).join('')}…${characters.slice(-28).join('')}`;
}

export function WorkingDirectoryPicker({
  conversationId,
  directories,
  directory,
  disabled,
  onChange,
  onError,
}: {
  conversationId: string;
  directories: DeviceDirectories;
  directory?: string;
  disabled: boolean;
  onChange: (directory: string) => void;
  onError: (message: string) => void;
}) {
  const [choosing, setChoosing] = useState(false);

  async function choose() {
    setChoosing(true);
    onError('');
    try {
      const next = await directories.choose(conversationId);
      if (next) onChange(next);
    } catch (error) {
      onError(describeError(error));
    } finally {
      setChoosing(false);
    }
  }

  return (
    <ComposerIconButton
      label={directory ? `Change working directory: ${directory}` : 'Change working directory'}
      tooltip={directory ? shortenPath(directory) : 'Change working directory'}
      disabled={disabled || choosing}
      onClick={() => void choose()}
    >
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
        <path d="M2.5 5.5A1.5 1.5 0 0 1 4 4h4l2 2h6a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 16 16H4a1.5 1.5 0 0 1-1.5-1.5Z" />
      </svg>
    </ComposerIconButton>
  );
}
