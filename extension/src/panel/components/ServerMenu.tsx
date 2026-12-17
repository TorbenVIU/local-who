import { appUrl, distinctPackageName, formatRunningSince, type PortInfo } from '@localwho/shared';
import type { ComponentChildren, RefObject } from 'preact';
import { useEffect } from 'preact/hooks';
import type { PreviewView } from '../hooks/usePreviews.ts';
import { FrameworkIcon, frameworkLabel } from './FrameworkIcon.tsx';
import { CameraIcon, CopyIcon, FolderIcon, OpenIcon, StopIcon } from './icons.tsx';

export interface ServerActions {
  onOpen: (info: PortInfo) => void;
  onCopy: (info: PortInfo) => void;
  onOpenFolder: (info: PortInfo) => void;
  onStop: (info: PortInfo) => void;
  onRefreshPreview: (info: PortInfo) => void;
}

export interface ServerViewProps extends ServerActions {
  info: PortInfo;
  preview: PreviewView | undefined;
  previewsActive: boolean;
  folderLabel: string;
  now: number;
}

/** A point (right-click) or an element rect (menu button). */
export type MenuAnchor = { kind: 'point'; x: number; y: number } | { kind: 'rect'; rect: DOMRect };

const MENU_WIDTH = 280;
const VIEWPORT_MARGIN = 8;
const PREFERRED_HEIGHT = 300;

export function serverName(info: PortInfo): string {
  return info.repo?.name ?? info.tool ?? info.processName;
}

export function canCapture(info: PortInfo, previewsActive: boolean): boolean {
  return previewsActive && info.framework !== 'spfx' && !info.sharedPort && !!info.repo;
}

function shortenPath(path: string): string {
  return path.replace(/^\/Users\/[^/]+/, '~');
}

/**
 * Positions the popover next to its anchor before it is shown, so it never flashes at the
 * default (centered) popover position. Opens upwards when there is more room above.
 */
function place(menu: HTMLElement, anchor: MenuAnchor): void {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const top = anchor.kind === 'rect' ? anchor.rect.top : anchor.y;
  const bottom = anchor.kind === 'rect' ? anchor.rect.bottom : anchor.y;
  const width = Math.min(MENU_WIDTH, vw - 2 * VIEWPORT_MARGIN);
  const preferredLeft = anchor.kind === 'rect' ? anchor.rect.right - width : anchor.x;
  const left = Math.min(Math.max(preferredLeft, VIEWPORT_MARGIN), vw - width - VIEWPORT_MARGIN);
  const spaceBelow = vh - bottom - VIEWPORT_MARGIN - 4;
  const spaceAbove = top - VIEWPORT_MARGIN - 4;

  const style = menu.style;
  style.width = `${width}px`;
  style.left = `${left}px`;
  if (spaceBelow >= PREFERRED_HEIGHT || spaceBelow >= spaceAbove) {
    style.top = `${bottom + 4}px`;
    style.bottom = 'auto';
    style.maxHeight = `${spaceBelow}px`;
  } else {
    style.top = 'auto';
    style.bottom = `${vh - top + 4}px`;
    style.maxHeight = `${spaceAbove}px`;
  }
}

function previewState(props: ServerViewProps): string {
  const { info, preview, previewsActive } = props;
  if (info.framework === 'spfx') return 'keine (Workbench läuft auf SharePoint)';
  if (info.sharedPort) return 'keine (Port doppelt belegt)';
  if (!info.repo) return 'keine (Repo unbekannt)';
  if (!previewsActive) return 'ausgeschaltet';
  if (!preview) return 'noch keine, App einmal öffnen';
  return new Date(preview.capturedAt).toLocaleString('de-CH', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

function Detail({
  label,
  children,
  title,
}: {
  label: string;
  children: ComponentChildren;
  title?: string;
}) {
  return (
    <>
      <dt>{label}</dt>
      <dd title={title}>{children}</dd>
    </>
  );
}

function MenuItem({
  icon,
  danger,
  onSelect,
  children,
}: {
  icon: ComponentChildren;
  danger?: boolean;
  onSelect: () => void;
  children: ComponentChildren;
}) {
  return (
    <button
      type="button"
      class={`menu-item${danger ? ' menu-item-danger' : ''}`}
      onClick={onSelect}
    >
      {icon}
      {children}
    </button>
  );
}

export function ServerMenu(
  props: ServerViewProps & {
    id: string;
    menuRef: RefObject<HTMLDivElement | null>;
    resolveAnchor: () => MenuAnchor | null;
  },
) {
  const { info, preview, now, menuRef, resolveAnchor } = props;
  const name = serverName(info);
  const packageName = distinctPackageName(info);
  const path = info.repo?.root ?? info.cwd;
  const ipFamily = info.addresses.some((a) => a.family === 'IPv6') ? 'IPv6' : 'IPv4';

  useEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    // Registered directly: Preact maps `onBeforeToggle` only where the IDL handler exists.
    const onBeforeToggle = (event: Event): void => {
      if ((event as ToggleEvent).newState !== 'open') return;
      const anchor = resolveAnchor();
      if (anchor) place(menu, anchor);
    };
    menu.addEventListener('beforetoggle', onBeforeToggle);
    return () => menu.removeEventListener('beforetoggle', onBeforeToggle);
  }, [menuRef, resolveAnchor]);

  const select = (action: (info: PortInfo) => void) => () => {
    menuRef.current?.hidePopover();
    action(info);
  };

  return (
    <div
      id={props.id}
      ref={menuRef}
      popover="auto"
      class="menu"
      aria-label={`${name}, Port ${info.port}`}
    >
      <div class="menu-header">
        <div class="menu-title">
          {preview?.faviconUrl && info.framework !== 'spfx' ? (
            <img class="favicon" src={preview.faviconUrl} alt="" />
          ) : (
            <FrameworkIcon framework={info.framework} tool={info.tool} />
          )}
          <span>{name}</span>
        </div>
        {packageName && <code class="menu-subtitle">{packageName}</code>}
      </div>

      <dl class="menu-details">
        {info.repo?.branch && (
          <Detail label="Branch">
            <code>{info.repo.branch}</code>
          </Detail>
        )}
        <Detail label="Framework">{frameworkLabel(info.framework, info.tool)}</Detail>
        <Detail label="Adresse">
          <code>{appUrl(info)}</code>
        </Detail>
        {info.sharedPort && (
          <Detail label="Achtung">
            Auf Port {info.port} lauscht ein weiterer Prozess, dieser hier auf {ipFamily}.
          </Detail>
        )}
        <Detail label="Läuft" title={new Date(info.startedAt).toLocaleString('de-CH')}>
          {formatRunningSince(info.startedAt, now)}
        </Detail>
        <Detail label="Prozess" title={info.commandLine}>
          {info.processName} · PID {info.pid}
        </Detail>
        {path ? (
          <Detail label="Ordner" title={path}>
            <code>{shortenPath(path)}</code>
          </Detail>
        ) : null}
        {!info.repo && <Detail label="Repo">unbekannt</Detail>}
        {info.repo?.remote && (
          <Detail label="Remote">
            <code>{info.repo.remote}</code>
          </Detail>
        )}
        {preview?.title && info.framework !== 'spfx' && (
          <Detail label="Zuletzt" title={preview.urlPath}>
            «{preview.title}»
          </Detail>
        )}
        <Detail label="Vorschau">{previewState(props)}</Detail>
      </dl>

      <div class="menu-actions">
        <MenuItem icon={<OpenIcon />} onSelect={select(props.onOpen)}>
          Öffnen
        </MenuItem>
        <MenuItem icon={<CopyIcon />} onSelect={select(props.onCopy)}>
          URL kopieren
        </MenuItem>
        {path && (
          <MenuItem icon={<FolderIcon />} onSelect={select(props.onOpenFolder)}>
            {props.folderLabel}
          </MenuItem>
        )}
        {canCapture(info, props.previewsActive) && (
          <MenuItem icon={<CameraIcon />} onSelect={select(props.onRefreshPreview)}>
            Vorschau aktualisieren
          </MenuItem>
        )}
      </div>

      {info.stoppable && (
        <div class="menu-actions">
          <MenuItem icon={<StopIcon />} danger onSelect={select(props.onStop)}>
            Dev-Server stoppen …
          </MenuItem>
        </div>
      )}
    </div>
  );
}
