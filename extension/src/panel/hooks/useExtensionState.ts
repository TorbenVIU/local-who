import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { hasCapturePermission, onCapturePermissionChanged } from '../../lib/permissions.ts';
import { loadSettings, onSettingsChanged, type Settings } from '../../lib/settings.ts';

export function useSettings(): Settings | null {
  const [settings, setSettings] = useState<Settings | null>(null);
  useEffect(() => {
    void loadSettings().then(setSettings);
    return onSettingsChanged(setSettings);
  }, []);
  return settings;
}

/** Whether the optional `<all_urls>` permission needed for screenshots is granted. */
export function useCapturePermission(): boolean | null {
  const [granted, setGranted] = useState<boolean | null>(null);
  useEffect(() => {
    const check = (): void => void hasCapturePermission().then(setGranted);
    check();
    return onCapturePermissionChanged(check);
  }, []);
  return granted;
}

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'error';
}

export function useToasts(): {
  toasts: Toast[];
  show: (text: string, tone?: Toast['tone']) => void;
} {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const show = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = nextId.current++;
    setToasts((current) => [...current.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((current) => current.filter((t) => t.id !== id)), 3500);
  }, []);
  return { toasts, show };
}

/** The window this side panel belongs to (each window has its own panel instance). */
export function useWindowId(): number | null {
  const [windowId, setWindowId] = useState<number | null>(null);
  useEffect(() => {
    void chrome.windows.getCurrent().then((win) => setWindowId(win.id ?? null));
  }, []);
  return windowId;
}
