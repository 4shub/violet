import { useEffect, useId, useRef, useState } from 'react';
import type { ChatApi } from '../../shared/chat';
import type { MemoryCommit, MemoryFile } from '../../shared/memory';
import { memoryTiles } from '../memory-layout';
import { useResource } from '../use-resource';
import { AgentPage } from './AgentPage';
import { PaneMessage } from './PaneMessage';

const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const sectors = ['Core', 'External', 'Skills'] as const;
type Sector = (typeof sectors)[number];

function sectorFor(path: string): Sector {
  if (!path.includes('/') || path.startsWith('system/')) return 'Core';
  if (path.startsWith('skills/')) return 'Skills';
  return 'External';
}

function fileSize(bytes: number) {
  if (bytes >= 1048576) return `${numberFormat.format(bytes / 1048576)} MiB`;
  if (bytes >= 1024) return `${numberFormat.format(bytes / 1024)} KiB`;
  return `${numberFormat.format(bytes)} B`;
}

function fileName(path: string, sector: Sector) {
  if (path.startsWith('system/')) return path.slice('system/'.length);
  if (sector === 'Skills') return path.slice('skills/'.length).replace(/\/SKILL\.md$/i, '');
  return path;
}

function MemorySector({
  sector,
  files = [],
  loading = false,
  onSelect,
}: {
  sector: Sector;
  files?: MemoryFile[];
  loading?: boolean;
  onSelect: (file: MemoryFile) => void;
}) {
  const id = useId();
  const tooltip = useRef<HTMLSpanElement>(null);
  const total = files.reduce((bytes, file) => bytes + file.bytes, 0);

  function showName(tile: HTMLButtonElement, path: string) {
    const label = tooltip.current;
    if (!label) return;
    label.textContent = fileName(path, sector);
    label.showPopover();
    const { left, top, bottom } = tile.getBoundingClientRect();
    const gap = 6;
    label.style.left = `${Math.max(gap, Math.min(left, window.innerWidth - label.offsetWidth - gap))}px`;
    const above = top - label.offsetHeight - gap;
    label.style.top = `${Math.max(gap, Math.min(above >= gap ? above : bottom + gap, window.innerHeight - label.offsetHeight - gap))}px`;
  }

  return (
    <section className="memory-sector" data-sector={sector.toLowerCase()} aria-labelledby={id}>
      <header>
        <h3 id={id}>{sector}</h3>
        {loading ? (
          <span className="skeleton memory-size-skeleton" aria-hidden="true" />
        ) : (
          <span>{fileSize(total)}</span>
        )}
      </header>
      {loading ? (
        <div className="memory-map memory-map-skeleton" aria-hidden="true">
          <span className="skeleton" />
          <span className="skeleton" />
          <span className="skeleton" />
        </div>
      ) : files.length ? (
        <div className="memory-map">
          {memoryTiles(files).map(({ file, bounds }) => (
            <button
              type="button"
              key={file.path}
              aria-label={`${file.path}, ${fileSize(file.bytes)}`}
              className="memory-tile"
              style={{
                left: `${bounds.x}%`,
                top: `${bounds.y}%`,
                width: `${bounds.width}%`,
                height: `${bounds.height}%`,
              }}
              onPointerEnter={(event) => {
                if (event.pointerType !== 'touch') showName(event.currentTarget, file.path);
              }}
              onPointerLeave={(event) => {
                if (!event.currentTarget.matches(':focus-visible')) tooltip.current?.hidePopover();
              }}
              onFocus={(event) => {
                if (event.currentTarget.matches(':focus-visible'))
                  showName(event.currentTarget, file.path);
              }}
              onBlur={(event) => {
                if (!event.currentTarget.matches(':hover')) tooltip.current?.hidePopover();
              }}
              onClick={() => {
                tooltip.current?.hidePopover();
                onSelect(file);
              }}
            >
              <span className="memory-tile-label">
                <strong>{fileName(file.path, sector)}</strong>
                <span>{fileSize(file.bytes)}</span>
              </span>
            </button>
          ))}
          <span ref={tooltip} role="tooltip" popover="hint" className="memory-tile-tooltip" />
        </div>
      ) : (
        <p className="memory-note">No files</p>
      )}
    </section>
  );
}

function MemoryHistory({ commits }: { commits: MemoryCommit[] }) {
  if (!commits.length) return <p className="memory-note">No memory commits yet.</p>;
  return (
    <ol className="memory-commits">
      {commits.map(({ sha, message, timestamp, author }) => {
        const date = new Date(timestamp);
        return (
          <li key={sha}>
            <p>{message || 'Memory update'}</p>
            <div className="memory-commit-meta">
              <code title={sha}>{sha.slice(0, 7)}</code>
              {Number.isFinite(+date) && (
                <time dateTime={timestamp}>{dateFormat.format(date)}</time>
              )}
            </div>
            {author && <span className="memory-note">{author}</span>}
          </li>
        );
      })}
    </ol>
  );
}

function MemoryHistorySkeleton() {
  return (
    <div role="status" aria-label="Loading memory history">
      <ol className="memory-commits memory-history-skeleton" aria-hidden="true">
        {[0, 1, 2].map((row) => (
          <li key={row}>
            <span className="skeleton" />
            <span className="skeleton" />
          </li>
        ))}
      </ol>
    </div>
  );
}

function MemoryFileDialog({ file, onClose }: { file: MemoryFile; onClose: () => void }) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="app-dialog memory-file-dialog"
      aria-labelledby={id}
      onClose={onClose}
    >
      <h2 id={id}>{file.path}</h2>
      {file.preview === null ? (
        <p className="memory-note">Image file · {fileSize(file.bytes)}</p>
      ) : (
        <>
          <pre>{file.preview || 'Empty file'}</pre>
          {file.truncated && <p className="memory-note">Preview truncated.</p>}
        </>
      )}
      <div className="dialog-actions">
        <button type="button" className="settings-action" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </div>
    </dialog>
  );
}

export function MemoryView({
  agentId,
  api,
}: {
  agentId: string;
  api: Pick<ChatApi, 'listMemory' | 'listMemoryHistory'>;
}) {
  const index = useResource(api.listMemory, agentId);
  const memory = index.result.status === 'ready' ? index.result.data : undefined;
  const history = useResource(api.listMemoryHistory, memory?.enabled ? agentId : undefined);
  const [selected, setSelected] = useState<MemoryFile>();
  const loading = index.result.status === 'loading';

  return (
    <AgentPage label="Memory" title="Memory">
      <div className="memory-layout">
        <div
          className="memory-sectors"
          aria-label="Memory sectors"
          aria-busy={loading}
          role="group"
        >
          {index.result.status === 'error' && (
            <PaneMessage title="Couldn’t load memory" onRetry={index.refresh}>
              {index.result.message}
            </PaneMessage>
          )}
          {memory?.enabled === false && <PaneMessage title="Memory is disabled for this agent" />}
          {(loading || memory?.enabled) &&
            sectors.map((sector) => (
              <MemorySector
                key={sector}
                sector={sector}
                loading={loading}
                files={memory?.files.filter(({ path }) => sectorFor(path) === sector)}
                onSelect={setSelected}
              />
            ))}
        </div>
        {(loading || memory) && (
          <section className="memory-history" aria-labelledby="memory-history-heading">
            <h3 id="memory-history-heading">Memory History</h3>
            <div
              className="memory-history-scroll"
              role="group"
              aria-label="Memory commits"
              tabIndex={0}
            >
              {(loading || (memory?.enabled && history.result.status === 'loading')) && (
                <MemoryHistorySkeleton />
              )}
              {memory?.enabled && history.result.status === 'error' && (
                <PaneMessage title="Couldn’t load history" onRetry={history.refresh}>
                  {history.result.message}
                </PaneMessage>
              )}
              {memory?.enabled && history.result.status === 'ready' && (
                <MemoryHistory commits={history.result.data} />
              )}
              {memory?.enabled === false && <p className="memory-note">No memory history.</p>}
            </div>
          </section>
        )}
      </div>
      {selected && <MemoryFileDialog file={selected} onClose={() => setSelected(undefined)} />}
    </AgentPage>
  );
}
