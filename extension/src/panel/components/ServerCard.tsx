import { distinctPackageName, formatRunningSince, type PortInfo } from '@localwho/shared';
import type { PreviewView } from '../hooks/usePreviews.ts';
import { FrameworkIcon, frameworkLabel } from './FrameworkIcon.tsx';
import { BranchIcon, CameraIcon, CopyIcon, FolderIcon, OpenIcon, StopIcon } from './icons.tsx';

export interface CardActions {
  onOpen: (info: PortInfo) => void;
  onCopy: (info: PortInfo) => void;
  onOpenFolder: (info: PortInfo) => void;
  onStop: (info: PortInfo) => void;
  onRefreshPreview: (info: PortInfo) => void;
}

interface ServerCardProps extends CardActions {
  info: PortInfo;
  preview: PreviewView | undefined;
  previewsActive: boolean;
  now: number;
}

function Preview({
  info,
  preview,
  previewsActive,
  onRefreshPreview,
}: Pick<ServerCardProps, 'info' | 'preview' | 'previewsActive' | 'onRefreshPreview'>) {
  const isSpfx = info.framework === 'spfx';
  const canCapture = previewsActive && !isSpfx && !info.sharedPort && !!info.repo;
  const image = isSpfx ? undefined : preview;

  let hint: string | null = null;
  if (!image && canCapture) hint = 'Öffne die App einmal, um eine Vorschau zu erhalten.';
  else if (!image && previewsActive && info.sharedPort) {
    hint = 'Port doppelt belegt: keine eindeutige Vorschau möglich.';
  }

  return (
    <div class="preview">
      {image ? (
        <img src={image.imageUrl} alt={`Vorschau von ${info.repo?.name ?? `Port ${info.port}`}`} />
      ) : (
        <div class="preview-placeholder">
          <FrameworkIcon framework={info.framework} tool={info.tool} size="large" />
          {hint && <p>{hint}</p>}
        </div>
      )}
      {canCapture && (
        <button
          type="button"
          class="preview-refresh"
          title="Vorschau aktualisieren (App muss im aktiven Tab offen sein)"
          aria-label="Vorschau aktualisieren"
          onClick={() => onRefreshPreview(info)}
        >
          <CameraIcon />
        </button>
      )}
    </div>
  );
}

export function ServerCard(props: ServerCardProps) {
  const { info, preview, now } = props;
  const packageName = distinctPackageName(info);
  const name = info.repo?.name ?? info.tool ?? info.processName;
  const ipFamily = info.addresses.map((a) => a.family).includes('IPv6') ? 'IPv6' : 'IPv4';
  const repoTitle = info.repo
    ? [info.repo.root, info.repo.remote].filter(Boolean).join('\n')
    : (info.cwd ?? undefined);

  return (
    <article class="card" aria-label={`${name}, Port ${info.port}`}>
      <Preview {...props} />
      <div class="card-body">
        <div class="card-title">
          {preview?.faviconUrl && info.framework !== 'spfx' ? (
            <img class="favicon" src={preview.faviconUrl} alt="" />
          ) : (
            <FrameworkIcon framework={info.framework} tool={info.tool} />
          )}
          <h2 title={repoTitle}>{name}</h2>
          {info.repo?.branch && (
            <span class="branch" title={`Branch ${info.repo.branch}`}>
              <BranchIcon />
              {info.repo.branch}
            </span>
          )}
        </div>

        {packageName && <div class="package">{packageName}</div>}
        {!info.repo && (
          <div class="package muted" title={info.cwd ?? undefined}>
            Repo unbekannt{info.cwd ? ` · ${info.cwd}` : ''}
          </div>
        )}

        <div class="meta">
          <span class={`badge fw-badge fw-${info.framework}`}>
            {frameworkLabel(info.framework, info.tool)}
          </span>
          <span class="port">:{info.port}</span>
          {info.protocol === 'https' && <span class="badge badge-https">HTTPS</span>}
          {info.sharedPort && (
            <span class="badge badge-warning" title="Auf diesem Port lauscht ein weiterer Prozess">
              {ipFamily}
            </span>
          )}
          <span class="since" title={new Date(info.startedAt).toLocaleString('de-CH')}>
            {formatRunningSince(info.startedAt, now)}
          </span>
        </div>

        {preview?.title && info.framework !== 'spfx' && (
          <div class="last-title" title={`${preview.title}\n${preview.urlPath}`}>
            Zuletzt: «{preview.title}»
          </div>
        )}

        <div class="actions">
          <button type="button" class="button button-primary" onClick={() => props.onOpen(info)}>
            <OpenIcon />
            Öffnen
          </button>
          <button
            type="button"
            class="icon-button"
            title="URL kopieren"
            aria-label="URL kopieren"
            onClick={() => props.onCopy(info)}
          >
            <CopyIcon />
          </button>
          {(info.repo ?? info.cwd) && (
            <button
              type="button"
              class="icon-button"
              title="Ordner öffnen"
              aria-label="Ordner öffnen"
              onClick={() => props.onOpenFolder(info)}
            >
              <FolderIcon />
            </button>
          )}
          {info.stoppable && (
            <button
              type="button"
              class="icon-button icon-button-danger"
              title="Dev-Server stoppen"
              aria-label="Dev-Server stoppen"
              onClick={() => props.onStop(info)}
            >
              <StopIcon />
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
