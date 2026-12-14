import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchMovers } from './lib/api.js';
import { loadWatchlist } from './lib/solana.js';

const REFRESH_MS = 120_000;

/** Returns a function that starts a request and tells whether it is still the latest one. */
function useLatestRequest() {
  const counter = useRef(0);
  useEffect(() => () => {
    counter.current += 1; // unmount: every pending request becomes stale
  }, []);
  return useCallback(() => {
    counter.current += 1;
    const id = counter.current;
    return () => id === counter.current;
  }, []);
}

export function useMovers() {
  const [state, setState] = useState({ report: null, error: null, loading: true });
  const begin = useLatestRequest();

  const refresh = useCallback(async () => {
    const isLatest = begin();
    setState((prev) => ({ ...prev, loading: true }));
    try {
      const report = await fetchMovers();
      if (isLatest()) setState({ report, error: null, loading: false });
    } catch (error) {
      if (isLatest()) setState((prev) => ({ ...prev, error: error.message, loading: false }));
    }
  }, [begin]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  return { ...state, refresh };
}

const mergeSaved = (entries, saved) => [
  ...saved.filter((entry) => !entries.some((e) => e.id === entry.id)),
  ...entries,
];

/** The connected wallet's watchlist, read back from its memo transactions. */
export function useWatchlist() {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const [state, setState] = useState({ entries: [], error: null, loading: false });
  // Saves confirmed in this session; the RPC history can lag a few seconds behind.
  const recentSaves = useRef([]);
  const begin = useLatestRequest();

  const refresh = useCallback(async () => {
    const isLatest = begin();
    if (!publicKey) {
      recentSaves.current = [];
      setState({ entries: [], error: null, loading: false });
      return;
    }
    setState((prev) => ({ ...prev, loading: true }));
    try {
      const entries = await loadWatchlist(connection, publicKey);
      if (isLatest()) setState({ entries: mergeSaved(entries, recentSaves.current), error: null, loading: false });
    } catch (error) {
      if (isLatest()) {
        setState({ entries: recentSaves.current, error: `Could not read your watchlist: ${error.message}`, loading: false });
      }
    }
  }, [begin, connection, publicKey]);

  useEffect(() => {
    recentSaves.current = [];
    setState({ entries: [], error: null, loading: false });
    refresh();
  }, [refresh]);

  const addSaved = useCallback((entry) => {
    recentSaves.current = [entry, ...recentSaves.current.filter((e) => e.id !== entry.id)];
    setState((prev) => ({ ...prev, entries: [entry, ...prev.entries.filter((e) => e.id !== entry.id)] }));
  }, []);

  return { ...state, refresh, addSaved };
}
