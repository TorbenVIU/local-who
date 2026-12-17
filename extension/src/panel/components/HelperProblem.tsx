import { EXTENSION_ID } from '@localwho/shared';
import type { HelperFailure } from '../hooks/useHelper.ts';

interface HelperProblemProps {
  failure: HelperFailure;
  message: string;
  compact: boolean;
  onRetry: () => void;
}

const TITLES: Record<HelperFailure, string> = {
  'not-installed': 'Helper ist nicht installiert',
  forbidden: 'Der Helper kennt diese Extension nicht',
  exited: 'Der Helper wurde beendet',
  protocol: 'Der Helper antwortet unverständlich',
  timeout: 'Der Helper antwortet nicht',
  incompatible: 'Helper und Extension passen nicht zusammen',
  unknown: 'Keine Verbindung zum Helper',
};

function Commands({ lines }: { lines: string[] }) {
  return <pre class="commands">{lines.join('\n')}</pre>;
}

function Help({ failure }: { failure: HelperFailure }) {
  switch (failure) {
    case 'not-installed':
      return (
        <>
          <p>
            localWho braucht einen kleinen lokalen Helper, der die Ports abfragt. Im localWho-Repo:
          </p>
          <Commands lines={['npm install', 'npm run install-host']} />
        </>
      );
    case 'forbidden':
      return chrome.runtime.id === EXTENSION_ID ? (
        <>
          <p>Der installierte Helper erlaubt eine andere Extension-ID. Neu installieren:</p>
          <Commands lines={['npm run install-host']} />
        </>
      ) : (
        <p>
          Diese Extension hat die ID <code>{chrome.runtime.id}</code> statt{' '}
          <code>{EXTENSION_ID}</code>. Lade den Ordner <code>extension/dist</code> als «entpackte
          Extension», nicht eine Kopie ohne Manifest-Key.
        </p>
      );
    case 'exited':
      return (
        <>
          <p>
            Meist ist der Node-Pfad im Start-Script ungültig, z.B. nach dem Entfernen einer
            nvm-Version. Neu installieren:
          </p>
          <Commands lines={['npm run install-host']} />
        </>
      );
    case 'incompatible':
      return (
        <>
          <p>Helper neu bauen und installieren, danach die Extension neu laden:</p>
          <Commands lines={['npm run build', 'npm run install-host']} />
        </>
      );
    default:
      return (
        <>
          <p>Falls das Problem bleibt, den Helper neu installieren:</p>
          <Commands lines={['npm run install-host']} />
        </>
      );
  }
}

export function HelperProblem({ failure, message, compact, onRetry }: HelperProblemProps) {
  return (
    <section class={compact ? 'notice notice-error problem-compact' : 'problem'} role="alert">
      <h2>{TITLES[failure]}</h2>
      {compact ? (
        <p class="small">Die Liste zeigt den letzten bekannten Stand.</p>
      ) : (
        <Help failure={failure} />
      )}
      <p class="small muted">{message}</p>
      <button type="button" class="button button-primary" onClick={onRetry}>
        Erneut versuchen
      </button>
    </section>
  );
}
