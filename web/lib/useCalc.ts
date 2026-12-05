"use client";

import { useEffect, useState } from "react";

interface State<T> {
  key: string;
  data: T | null;
  error: string | null;
}

/** Calls `fn` (debounced) whenever `deps` change and keeps the last good result. */
export function useCalc<T>(fn: () => Promise<T>, deps: unknown[], delay = 250) {
  const key = JSON.stringify(deps);
  const [state, setState] = useState<State<T>>({ key: "", data: null, error: null });

  useEffect(() => {
    let alive = true;
    const id = setTimeout(() => {
      fn()
        .then((data) => alive && setState({ key, data, error: null }))
        .catch((e: unknown) =>
          alive && setState((s) => ({ key, data: s.data, error: e instanceof Error ? e.message : String(e) })),
        );
    }, delay);
    return () => {
      alive = false;
      clearTimeout(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { data: state.data, error: state.error, loading: state.key !== key };
}
