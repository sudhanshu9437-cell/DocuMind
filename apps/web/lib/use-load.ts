import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "./api";

/**
 * Loads data when the component appears. With `pollWhile` it loads again every 2 seconds
 * for as long as that returns true. Give the component a `key` to load something else.
 */
export function useLoad<T>(load: () => Promise<T>, pollWhile?: (data: T) => boolean) {
  const [data, setData] = useState<T>();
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
      setData(result);
      setError(undefined);
    } catch (e) {
      if (mine === request.current) setError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);

  const polling = data !== undefined && Boolean(pollWhile?.(data));
  useEffect(() => {
    if (!polling) return;
    const timer = setInterval(() => void reload(), 2000);
    return () => clearInterval(timer);
  }, [polling, reload]);

  return { data, setData, error, reload };
}
