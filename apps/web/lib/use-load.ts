import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";
import { errorMessage } from "./api";

const remembered = new Map<string, unknown>();
/** Must be called when the user leaves, so the next one never sees their data. */
export const forgetLoaded = () => remembered.clear();

/** Corrects remembered data after a change made on another page, so the old state never shows. */
export function changeLoaded<T>(name: string, change: (data: T) => T) {
  if (remembered.has(name)) remembered.set(name, change(remembered.get(name) as T));
}

/**
 * Loads data when the component appears. With `pollWhile` it loads again every 2 seconds
 * for as long as that returns true. Give the component a `key` to load something else.
 * With `name` the last data is shown at once when the component appears again, while fresh data
 * is on its way.
 */
export function useLoad<T>(
  load: () => Promise<T>,
  pollWhile?: (data: T) => boolean,
  name?: string,
) {
  const [data, setLoaded] = useState(() =>
    name === undefined ? undefined : (remembered.get(name) as T | undefined),
  );
  const [error, setError] = useState<string>();
  const latest = useRef(load);
  const request = useRef(0);
  useEffect(() => {
    latest.current = load;
  });

  const reload = useCallback(async () => {
    const mine = ++request.current;
    try {
      const result = await latest.current();
      // An older, slower answer must not replace a newer one.
      if (mine !== request.current) return;
      setLoaded(result);
      setError(undefined);
    } catch (e) {
      if (mine === request.current) setError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => {
    if (name !== undefined && data !== undefined) remembered.set(name, data);
  }, [name, data]);

  /** A change made here is newer than an answer that is still on its way. */
  const setData = useCallback((change: SetStateAction<T | undefined>) => {
    request.current++;
    setLoaded(change);
  }, []);

  const polling = data !== undefined && Boolean(pollWhile?.(data));
  useEffect(() => {
    if (!polling) return;
    const timer = setInterval(() => void reload(), 2000);
    return () => clearInterval(timer);
  }, [polling, reload]);

  return { data, setData, error, reload };
}
