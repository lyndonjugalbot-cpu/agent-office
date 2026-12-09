import { useEffect, useState } from 'react';
import { api } from '../api';

type Listing = Awaited<ReturnType<typeof api.dirs>>;

/** Browses folders (directories only), starting at the home folder; "Choose this folder" picks the one being shown. */
export function FolderBrowser({ onChoose }: { onChoose: (path: string) => void }) {
  const [path, setPath] = useState<string | undefined>(undefined);
  const [listing, setListing] = useState<Listing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    api.dirs(path).then(
      (l) => {
        if (!current) return;
        setListing(l);
        setError(null);
      },
      (e: unknown) => current && setError(e instanceof Error ? e.message : 'Could not open that folder'),
    );
    return () => {
      current = false;
    };
  }, [path, attempt]);

  const btn = 'rounded-full border border-line bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent px-2 py-1 text-xs hover:border-accent';
  return (
    <div data-testid="folder-browser" className="space-y-2 rounded-xl border border-line bg-night-2 p-2 backdrop-blur-md">
      <div className="flex flex-wrap gap-1">
        {listing?.shortcuts.map((s, i) => (
          <button key={s} type="button" data-testid={`folder-shortcut-${i}`} className={btn} onClick={() => setPath(s)}>{s}</button>
        ))}
      </div>
      {listing && <p data-testid="folder-path" className="break-all text-xs text-ink">{listing.path}</p>}
      {error && (
        <div className="flex items-center gap-2">
          <p role="alert" className="text-xs text-danger">{error}</p>
          <button type="button" data-testid="folder-retry" className={btn} onClick={() => { setPath(undefined); setAttempt((n) => n + 1); }}>Back to home</button>
        </div>
      )}
      {listing && (
        <ul className="max-h-48 overflow-y-auto text-sm">
          {listing.parent !== null && (
            <li><button type="button" data-testid="folder-up" className="w-full px-1 py-0.5 text-left hover:bg-surface"
              onClick={() => setPath(listing.parent!)}>.. (up)</button></li>
          )}
          {listing.dirs.map((d) => (
            <li key={d}>
              <button type="button" data-testid={`folder-entry-${d}`} className="w-full px-1 py-0.5 text-left hover:bg-surface"
                onClick={() => setPath(`${listing.path === '/' ? '' : listing.path}/${d}`)}>{d}</button>
            </li>
          ))}
          {listing.dirs.length === 0 && <li className="px-1 text-xs text-muted">No folders here.</li>}
        </ul>
      )}
      <button type="button" data-testid="folder-choose" disabled={!listing} className="rounded-full border border-accent bg-accent-strong outline-none focus-visible:ring-2 focus-visible:ring-accent px-3 py-1 text-sm disabled:opacity-50"
        onClick={() => listing && onChoose(listing.path)}>Choose this folder</button>
    </div>
  );
}
