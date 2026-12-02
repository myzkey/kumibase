import { useCallback, useEffect, useMemo, useState } from "react";

import type { ApiArgs, ApiFunction } from "./api.ts";
import { ApiError, messageOf } from "./api.ts";
import type { RequestApi } from "./api.ts";
export function useResource<T>(loader: ((signal: AbortSignal) => Promise<T>) | null) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{
    loader: typeof loader;
    data: T | undefined;
    loaded: boolean;
    loading: boolean;
    error: unknown;
  }>({ loader: null, data: undefined, loaded: false, loading: false, error: null });
  useEffect(() => {
    if (!loader) return undefined;
    const controller = new AbortController();
    let live = true;
    setState((old) => ({
      ...old,
      loader,
      data: old.loader === loader ? old.data : undefined,
      loaded: old.loader === loader && old.loaded,
      loading: true,
      error: null,
    }));
    void loader(controller.signal)
      .then((data) => {
        if (live) setState({ loader, data, loaded: true, loading: false, error: null });
      })
      .catch((error: unknown) => {
        if (live) setState((old) => ({ ...old, loader, loading: false, error }));
      });
    return () => {
      live = false;
      controller.abort();
    };
  }, [loader, revision]);
  const reload = useCallback(() => setRevision((v) => v + 1), []);
  const current =
    loader !== state.loader ? { data: undefined, loaded: false, loading: Boolean(loader), error: null } : state;
  return {
    ...current,
    error: current.error === null ? null : messageOf(current.error),
    errorCode: current.error instanceof ApiError ? current.error.code : null,
    reload,
  };
}
export function useGet<Args extends unknown[], Result>(
  request: RequestApi,
  operation: ApiFunction<Args, Result>,
  input: NoInfer<ApiArgs<Args>> | null,
) {
  // 値が同じ入力は同じ読み取りとして扱い、会社・操作・値が変わった場合だけ古い応答を破棄する。
  const key = JSON.stringify(input);
  const loader = useMemo(
    () => (input === null ? null : (signal: AbortSignal) => request(operation, input, { signal })),
    [request, operation, key],
  );
  return useResource(loader);
}
