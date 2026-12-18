import { distinctPackageName } from '@localwho/shared';
import { useCallback, useRef } from 'preact/hooks';
import { FrameworkIcon } from './FrameworkIcon.tsx';
import { LockIcon, MoreIcon, OpenIcon } from './icons.tsx';
import { ServerMenu, serverName, type MenuAnchor, type ServerViewProps } from './ServerMenu.tsx';

/** Compact tile: preview, name, port and an open button; everything else lives in the menu. */
export function ServerTile(props: ServerViewProps) {
  const { info, preview } = props;
  const menuRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const pointAnchor = useRef<MenuAnchor | null>(null);

  const menuId = `menu-${info.port}-${info.pid}`;
  const name = serverName(info);
  const packageName = distinctPackageName(info);
  const shortPackage = packageName?.replace(/^@[^/]+\//, '');
  const image = info.framework === 'spfx' ? undefined : preview;
  const label = `${name}${packageName ? ` (${packageName})` : ''}, Port ${info.port}`;

  const resolveAnchor = useCallback((): MenuAnchor | null => {
    const point = pointAnchor.current;
    pointAnchor.current = null;
    if (point) return point;
    const rect = moreRef.current?.getBoundingClientRect();
    return rect ? { kind: 'rect', rect } : null;
  }, []);

  return (
    <article
      class="server"
      aria-label={label}
      onContextMenu={(event) => {
        const menu = menuRef.current;
        if (!menu || menu.contains(event.target as Node)) return;
        event.preventDefault();
        if (menu.matches(':popover-open')) menu.hidePopover();
        pointAnchor.current = { kind: 'point', x: event.clientX, y: event.clientY };
        menu.showPopover();
      }}
    >
      <div class="server-preview" title={`${label} öffnen`} onClick={() => props.onOpen(info)}>
        {image ? (
          <img src={image.imageUrl} alt="" />
        ) : (
          <div class="server-placeholder">
            <FrameworkIcon framework={info.framework} tool={info.tool} size="large" />
          </div>
        )}
      </div>

      <span
        class={`server-port${info.sharedPort ? ' server-port-warning' : ''}`}
        title={info.protocol === 'https' ? 'HTTPS' : undefined}
      >
        {info.protocol === 'https' && <LockIcon />}:{info.port}
      </span>

      <div class="server-name" title={packageName ? `${name}\n${packageName}` : name}>
        {image?.faviconUrl ? (
          <img class="favicon" src={image.faviconUrl} alt="" />
        ) : (
          <FrameworkIcon framework={info.framework} tool={info.tool} />
        )}
        <span class="server-name-text">
          {name}
          {shortPackage && <span class="server-package"> · {shortPackage}</span>}
        </span>
      </div>

      <button
        type="button"
        class="server-open"
        title="Öffnen"
        aria-label={`${label} öffnen`}
        onClick={() => props.onOpen(info)}
      >
        <OpenIcon />
      </button>

      <button
        ref={moreRef}
        type="button"
        class="server-more"
        title="Details und Aktionen"
        aria-label={`Details und Aktionen für ${label}`}
        popovertarget={menuId}
      >
        <MoreIcon />
      </button>

      <ServerMenu {...props} id={menuId} menuRef={menuRef} resolveAnchor={resolveAnchor} />
    </article>
  );
}
