import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { isRuntimeMessage } from '../../lib/messages.ts';
import { getPreviews } from '../../lib/previews-db.ts';

export interface PreviewView {
  imageUrl: string;
  faviconUrl: string | null;
  title: string;
  urlPath: string;
  capturedAt: number;
}

/** Loads cached screenshots for the given apps as object URLs and refreshes on updates. */
export function usePreviews(appKeys: readonly string[]): {
  previews: Map<string, PreviewView>;
  reload: () => void;
} {
  const [previews, setPreviews] = useState<Map<string, PreviewView>>(new Map());
  const [version, setVersion] = useState(0);
  const urls = useRef<string[]>([]);
  const keysId = [...appKeys].sort().join('\n');

  useEffect(() => {
    const listener = (message: unknown): void => {
      if (isRuntimeMessage(message) && message.type === 'preview-updated') {
        setVersion((n) => n + 1);
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void getPreviews(keysId ? keysId.split('\n') : []).then((records) => {
      if (cancelled) return;
      const created: string[] = [];
      const next = new Map<string, PreviewView>();
      for (const record of records.values()) {
        const imageUrl = URL.createObjectURL(record.image);
        const faviconUrl = record.favicon ? URL.createObjectURL(record.favicon) : null;
        created.push(imageUrl, ...(faviconUrl ? [faviconUrl] : []));
        next.set(record.appKey, {
          imageUrl,
          faviconUrl,
          title: record.title,
          urlPath: record.urlPath,
          capturedAt: record.capturedAt,
        });
      }
      // Revoke the old URLs only after the new ones are in place, to avoid flicker.
      const previous = urls.current;
      urls.current = created;
      setPreviews(next);
      previous.forEach((url) => URL.revokeObjectURL(url));
    });
    return () => {
      cancelled = true;
    };
  }, [keysId, version]);

  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), []);

  return { previews, reload: useCallback(() => setVersion((n) => n + 1), []) };
}
