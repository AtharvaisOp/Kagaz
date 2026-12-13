import { useEffect, useState } from 'react';

const PREFIX = '#/tools/';

/** Reads a tool id from `#/tools/<id>`; null for any other hash. */
export function parseToolHash(hash: string): string | null {
  if (!hash.startsWith(PREFIX)) return null;
  const id = hash.slice(PREFIX.length);
  return /^[a-z0-9-]+$/.test(id) ? id : null;
}

export function toolHref(id: string): string {
  return `${PREFIX}${id}`;
}

/**
 * Hash-based routing keeps deep links working on any static host without
 * server rewrites, and needs no router dependency for one level of routes.
 */
export function useToolRoute(): {
  readonly toolId: string | null;
  readonly clearTool: () => void;
} {
  const [toolId, setToolId] = useState(() =>
    parseToolHash(window.location.hash),
  );
  useEffect(() => {
    const sync = () => setToolId(parseToolHash(window.location.hash));
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  const clearTool = () => {
    if (parseToolHash(window.location.hash) === null) return;
    window.history.pushState(
      null,
      '',
      window.location.pathname + window.location.search,
    );
    setToolId(null);
  };
  return { toolId, clearTool };
}
