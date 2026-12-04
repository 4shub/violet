import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { Conversation, ConversationAction } from '../../shared/chat';
import type { Project, SidebarDisplay } from '../../shared/projects';
import type { ContextMenuTarget } from './ContextMenu';

const relativeTime = new Intl.RelativeTimeFormat();

function PinIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m10 2 4 4-2 1-2 3v2L4 6h2l3-2 1-2ZM7 9l-4 4" />
    </svg>
  );
}

function ArchiveActionIcon({ action }: { action: 'archive' | 'confirm' | 'cancel' }) {
  const paths = {
    archive: 'M3 6v7h10V6M2 3h12v3H2zm4 5h4',
    confirm: 'm3.5 8 3 3L12.5 5',
    cancel: 'm4.5 4.5 7 7m0-7-7 7',
  };
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[action]} />
    </svg>
  );
}

function ConversationRowActions({
  item,
  changing,
  busy,
  onAction,
}: {
  item: Conversation;
  changing: boolean;
  busy: boolean;
  onAction: (id: string, action: ConversationAction) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const archiveButton = useRef<HTMLButtonElement>(null);
  const pinAction = item.pinned ? 'unpin' : 'pin';
  return (
    <div
      className="conversation-row-actions"
      data-confirming={confirming ? 'true' : undefined}
      role="group"
      aria-label={confirming ? `Archive ${item.title}?` : undefined}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setConfirming(false);
      }}
      onKeyDown={(event) => {
        if (!confirming || event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        setConfirming(false);
        archiveButton.current?.focus();
      }}
    >
      <button
        type="button"
        disabled={changing || (confirming && busy)}
        aria-label={
          confirming
            ? `Confirm archive ${item.title}`
            : `${item.pinned ? 'Unpin' : 'Pin'} ${item.title}`
        }
        title={
          confirming ? 'Confirm archive' : item.pinned ? 'Unpin conversation' : 'Pin conversation'
        }
        onClick={() => {
          setConfirming(false);
          onAction(item.id, confirming ? 'archive' : pinAction);
        }}
      >
        {confirming ? <ArchiveActionIcon action="confirm" /> : <PinIcon />}
      </button>
      <button
        ref={archiveButton}
        type="button"
        disabled={!confirming && (changing || busy)}
        aria-label={confirming ? `Cancel archive ${item.title}` : `Archive ${item.title}`}
        title={
          confirming
            ? 'Cancel archive'
            : busy
              ? 'Wait for the response to finish'
              : 'Archive conversation'
        }
        onClick={(event) => {
          event.currentTarget.focus();
          setConfirming(!confirming);
        }}
      >
        <ArchiveActionIcon action={confirming ? 'cancel' : 'archive'} />
      </button>
    </div>
  );
}

function SpinnerIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle
        className="conversation-spinner-track"
        cx="8"
        cy="8"
        r="6"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <path
        d="M8 2a6 6 0 0 1 5.196 9"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

function MoreIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <circle cx="3.5" cy="8" r="1.15" />
      <circle cx="8" cy="8" r="1.15" />
      <circle cx="12.5" cy="8" r="1.15" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M8 3.25v9.5M3.25 8h9.5" />
    </svg>
  );
}

function FolderIcon({ open }: { open: boolean }) {
  return (
    <svg
      className="project-folder-icon"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {open ? (
        <path d="M2 11.75v-7A1.25 1.25 0 0 1 3.25 3.5h3.1l1.4 1.5h4.5a1 1 0 0 1 1 1v1M2 11.75l1.35-4.3a1 1 0 0 1 .95-.7h9.2a.85.85 0 0 1 .81 1.1l-1.16 4.1a1.25 1.25 0 0 1-1.2.9H3.25A1.25 1.25 0 0 1 2 11.75Z" />
      ) : (
        <path d="M2 4.75A1.25 1.25 0 0 1 3.25 3.5h3.1l1.4 1.5h5A1.25 1.25 0 0 1 14 6.25v5.5A1.25 1.25 0 0 1 12.75 13h-9.5A1.25 1.25 0 0 1 2 11.75Z" />
      )}
    </svg>
  );
}

function NewChatIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12.5 8.5v3.25A1.25 1.25 0 0 1 11.25 13h-7.5A1.25 1.25 0 0 1 2.5 11.75v-7.5A1.25 1.25 0 0 1 3.75 3H7" />
      <path d="M11.6 2.4a1.1 1.1 0 0 1 1.55 0l.45.45a1.1 1.1 0 0 1 0 1.55L8.2 9.8l-2.3.55.55-2.3 5.15-5.65Z" />
    </svg>
  );
}

function lastMessageLabel(timestamp: number, now: number) {
  if (!Number.isFinite(timestamp)) return undefined;
  const elapsedMinutes = Math.floor((now - timestamp) / 60_000);
  if (elapsedMinutes < 1) return 'Just now';
  if (elapsedMinutes < 60) return relativeTime.format(-elapsedMinutes, 'minute');
  if (elapsedMinutes < 1440) return relativeTime.format(-Math.floor(elapsedMinutes / 60), 'hour');
  return relativeTime.format(-Math.floor(elapsedMinutes / 1440), 'day');
}

type ConversationRowItem = Conversation & {
  lastMessageTime: number;
  lastMessageLabel?: string;
};

function buttonMenuTarget(anchor: HTMLButtonElement): ContextMenuTarget {
  const { left, bottom } = anchor.getBoundingClientRect();
  return { anchor, x: left, y: bottom + 4 };
}

export function ConversationList({
  items,
  selectedId,
  onSelect,
  onAction,
  onHideMainChat,
  onContextMenu,
  changing,
  isBusy,
  sidebarDisplay = 'projects',
  projects = [],
  collapsedProjects,
  projectsMenuOpen = false,
  activeProjectMenuId,
  canCreateProject = false,
  creatingProjectChat = false,
  onOpenProjectsMenu,
  onCreateProject,
  onToggleProject,
  onOpenProjectMenu,
  onNewProjectChat,
  children,
}: {
  items: Conversation[];
  selectedId?: string;
  onSelect: (id: string) => void;
  onAction: (id: string, action: ConversationAction) => void;
  onHideMainChat: (agentId: string) => void;
  onContextMenu: (id: string, target: ContextMenuTarget) => void;
  changing: boolean;
  isBusy: (id: string) => boolean;
  sidebarDisplay?: SidebarDisplay;
  projects?: readonly Project[];
  collapsedProjects?: ReadonlySet<string>;
  projectsMenuOpen?: boolean;
  activeProjectMenuId?: string;
  canCreateProject?: boolean;
  creatingProjectChat?: boolean;
  onOpenProjectsMenu?: (target: ContextMenuTarget) => void;
  onCreateProject?: () => void;
  onToggleProject?: (projectId: string) => void;
  onOpenProjectMenu?: (projectId: string, target: ContextMenuTarget) => void;
  onNewProjectChat?: (projectId: string) => void;
  children?: ReactNode;
}) {
  const projectListPrefix = useId();
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const rows: ConversationRowItem[] = items.map((item) => {
    const timestamp = Date.parse(item.lastMessageAt ?? '');
    const lastMessageTime = Number.isFinite(timestamp) ? timestamp : -Infinity;
    return { ...item, lastMessageTime, lastMessageLabel: lastMessageLabel(lastMessageTime, now) };
  });
  const main = rows.filter((row) => row.main);
  const pinned = rows.filter((row) => row.pinned);
  const recent = rows
    .filter((row) => !row.main && !row.pinned)
    .sort((a, b) => b.lastMessageTime - a.lastMessageTime || 0);
  function renderConversationRow(item: ConversationRowItem) {
    const busy = isBusy(item.id);
    const description = [
      item.pinned && 'Pinned',
      busy && 'Running',
      item.lastMessageLabel ?? 'Never',
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <li key={item.id}>
        <button
          type="button"
          className="selection-row-button"
          aria-label={item.title}
          aria-description={description}
          title={item.title}
          aria-pressed={item.id === selectedId}
          aria-haspopup="menu"
          onClick={() => onSelect(item.id)}
          onContextMenu={(event) => {
            event.preventDefault();
            onContextMenu(item.id, {
              anchor: event.currentTarget,
              x: event.clientX,
              y: event.clientY,
            });
          }}
          onKeyDown={(event) => {
            if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
            event.preventDefault();
            const anchor = event.currentTarget;
            const { right, top } = anchor.getBoundingClientRect();
            onContextMenu(item.id, { anchor, x: right, y: top });
          }}
        >
          <span className="conversation-title">{item.title}</span>
          {item.lastMessageAt && item.lastMessageLabel ? (
            <time className="conversation-date" dateTime={item.lastMessageAt}>
              {item.lastMessageLabel}
            </time>
          ) : (
            <span className="conversation-date">Never</span>
          )}
          {busy && (
            <span className="conversation-spinner" aria-hidden="true">
              <SpinnerIcon />
            </span>
          )}
        </button>
        {item.main ? (
          <div className="conversation-row-actions">
            <button
              type="button"
              aria-label="Hide Main Chat"
              title="Hide Main Chat"
              onClick={() => onHideMainChat(item.id)}
            >
              <svg
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.3"
                aria-hidden="true"
              >
                <path d="M1.5 8s2.3-4 6.5-4 6.5 4 6.5 4-2.3 4-6.5 4-6.5-4-6.5-4Z" />
                <circle cx="8" cy="8" r="1.7" />
              </svg>
            </button>
          </div>
        ) : (
          <ConversationRowActions item={item} changing={changing} busy={busy} onAction={onAction} />
        )}
      </li>
    );
  }

  return (
    <nav aria-label="Conversations" className="conversation-list">
      {main.length > 0 && <ul className="selection-list">{main.map(renderConversationRow)}</ul>}
      {pinned.length > 0 && (
        <>
          <h3 className="sidebar-list-heading">Pinned</h3>
          <ul className="selection-list" aria-label="Pinned">
            {pinned.map(renderConversationRow)}
          </ul>
        </>
      )}
      {sidebarDisplay === 'projects' && (
        <section className="sidebar-projects" aria-label="Projects">
          <div
            className="sidebar-section-header"
            data-menu-open={projectsMenuOpen ? 'true' : undefined}
          >
            <h3 className="sidebar-list-heading">Projects</h3>
            <div className="sidebar-section-actions">
              <button
                type="button"
                aria-label="Projects options"
                aria-haspopup="menu"
                title="Projects options"
                disabled={!onOpenProjectsMenu}
                onClick={(event) => onOpenProjectsMenu?.(buttonMenuTarget(event.currentTarget))}
              >
                <MoreIcon />
              </button>
              <button
                type="button"
                aria-label="Create project"
                title="Create project"
                disabled={!canCreateProject || !onCreateProject}
                onClick={() => onCreateProject?.()}
              >
                <PlusIcon />
              </button>
            </div>
          </div>
          {projects.length > 0 && (
            <ul className="project-list" aria-label="Projects">
              {projects.map((project) => {
                const collapsed = collapsedProjects?.has(project.id) ?? false;
                const listId = `${projectListPrefix}-${project.id}`;
                const projectIds = new Set(project.conversationIds);
                const projectConversations = recent.filter((row) => projectIds.has(row.id));
                return (
                  <li key={project.id} className="project-group">
                    <div
                      className="project-row"
                      data-menu-open={activeProjectMenuId === project.id ? 'true' : undefined}
                    >
                      <button
                        type="button"
                        className="project-row-button"
                        aria-expanded={!collapsed}
                        aria-controls={listId}
                        aria-haspopup={onOpenProjectMenu ? 'menu' : undefined}
                        title={project.directory}
                        onClick={() => onToggleProject?.(project.id)}
                        onContextMenu={(event) => {
                          if (!onOpenProjectMenu) return;
                          event.preventDefault();
                          onOpenProjectMenu(project.id, {
                            anchor: event.currentTarget,
                            x: event.clientX,
                            y: event.clientY,
                          });
                        }}
                        onKeyDown={(event) => {
                          if (
                            !onOpenProjectMenu ||
                            (event.key !== 'ContextMenu' &&
                              !(event.shiftKey && event.key === 'F10'))
                          ) {
                            return;
                          }
                          event.preventDefault();
                          const anchor = event.currentTarget;
                          const { right, top } = anchor.getBoundingClientRect();
                          onOpenProjectMenu(project.id, { anchor, x: right, y: top });
                        }}
                      >
                        <FolderIcon open={!collapsed} />
                        <span className="project-name">{project.name}</span>
                      </button>
                      <div className="project-row-actions">
                        <button
                          type="button"
                          aria-label={`Project options for ${project.name}`}
                          aria-haspopup="menu"
                          title="Project options"
                          disabled={!onOpenProjectMenu}
                          onClick={(event) =>
                            onOpenProjectMenu?.(project.id, buttonMenuTarget(event.currentTarget))
                          }
                        >
                          <MoreIcon />
                        </button>
                        <button
                          type="button"
                          aria-label={`New chat in ${project.name}`}
                          title={`New chat in ${project.name}`}
                          disabled={creatingProjectChat || !onNewProjectChat}
                          onClick={() => onNewProjectChat?.(project.id)}
                        >
                          <NewChatIcon />
                        </button>
                      </div>
                    </div>
                    <ul
                      id={listId}
                      className="selection-list project-conversation-list"
                      aria-label={`${project.name} conversations`}
                      hidden={collapsed}
                    >
                      {!collapsed &&
                        (projectConversations.length > 0 ? (
                          projectConversations.map(renderConversationRow)
                        ) : (
                          <li className="project-empty">No conversations yet</li>
                        ))}
                    </ul>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
      {sidebarDisplay === 'single' ? (
        <div
          className="sidebar-section-header sidebar-recent-header"
          data-menu-open={projectsMenuOpen ? 'true' : undefined}
        >
          <h3 className="sidebar-list-heading">Recent</h3>
          <div className="sidebar-section-actions">
            <button
              type="button"
              aria-label="Sidebar display options"
              aria-haspopup="menu"
              title="Sidebar display options"
              disabled={!onOpenProjectsMenu}
              onClick={(event) => onOpenProjectsMenu?.(buttonMenuTarget(event.currentTarget))}
            >
              <MoreIcon />
            </button>
          </div>
        </div>
      ) : (
        <h3 className="sidebar-list-heading sidebar-recent-heading">Recent</h3>
      )}
      <ul className="selection-list" aria-label="Recent">
        {recent.map(renderConversationRow)}
      </ul>
      {children}
    </nav>
  );
}
