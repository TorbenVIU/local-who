import type { KillPlan, KillResult, PortInfo } from '@localwho/shared';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { HelperApi } from '../hooks/useHelper.ts';

type Phase =
  | { kind: 'loading' }
  | { kind: 'confirm'; plan: KillPlan }
  | { kind: 'stopping'; plan: KillPlan }
  | { kind: 'error'; message: string; plan?: KillPlan };

interface StopDialogProps {
  info: PortInfo;
  request: HelperApi['request'];
  onClose: () => void;
  onStopped: (result: KillResult) => void;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function StopDialog({ info, request, onClose, onStopped }: StopDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });

  useEffect(() => {
    dialog.current?.showModal();
    let cancelled = false;
    request('killPlan', { port: info.port, pid: info.pid }).then(
      (plan) => !cancelled && setPhase({ kind: 'confirm', plan }),
      (error: unknown) => !cancelled && setPhase({ kind: 'error', message: message(error) }),
    );
    return () => {
      cancelled = true;
    };
  }, [info.port, info.pid, request]);

  const stop = async (plan: KillPlan): Promise<void> => {
    setPhase({ kind: 'stopping', plan });
    try {
      const result = await request('kill', { planId: plan.planId });
      if (result.portFree) {
        onStopped(result);
        return;
      }
      const surviving = result.survivingPids.length
        ? ` Noch aktiv: PID ${result.survivingPids.join(', ')}.`
        : '';
      setPhase({ kind: 'error', message: `Port ${info.port} ist noch belegt.${surviving}`, plan });
    } catch (error) {
      setPhase({ kind: 'error', message: message(error), plan });
    }
  };

  const plan = phase.kind === 'loading' ? undefined : phase.plan;
  const busy = phase.kind === 'stopping';

  return (
    <dialog
      ref={dialog}
      class="dialog"
      aria-labelledby="stop-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <h2 id="stop-title">Port {info.port} stoppen?</h2>
      {phase.kind === 'loading' && <p class="muted">Prozesse werden ermittelt …</p>}

      {plan && (
        <>
          <p>Diese Prozesse werden beendet:</p>
          <ul class="process-list">
            {plan.processes.map((proc) => (
              <li key={proc.pid} style={{ paddingLeft: `${proc.depth * 12}px` }}>
                <span class="process-name">{proc.name}</span>
                <span class="process-pid">PID {proc.pid}</span>
                <code title={proc.commandLine}>{proc.commandLine}</code>
              </li>
            ))}
          </ul>
          {plan.alsoStopsPorts.length > 0 && (
            <p class="notice notice-warning">
              Damit {plan.alsoStopsPorts.length === 1 ? 'wird' : 'werden'} auch Port{' '}
              {plan.alsoStopsPorts.join(', ')} gestoppt.
            </p>
          )}
          <p class="muted small">Das Terminal bleibt offen.</p>
        </>
      )}

      {phase.kind === 'error' && <p class="notice notice-error">{phase.message}</p>}

      <div class="dialog-actions">
        <button type="button" class="button" disabled={busy} onClick={onClose}>
          {phase.kind === 'error' ? 'Schliessen' : 'Abbrechen'}
        </button>
        {phase.kind === 'confirm' && (
          <button type="button" class="button button-danger" onClick={() => void stop(phase.plan)}>
            Stoppen
          </button>
        )}
        {busy && (
          <button type="button" class="button button-danger" disabled>
            Wird gestoppt …
          </button>
        )}
      </div>
    </dialog>
  );
}
