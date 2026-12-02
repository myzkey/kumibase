import {
  Children,
  cloneElement,
  isValidElement,
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";

import type { ApiArgs, ApiFunction } from "./api.ts";
import { ApiError, messageOf } from "./api.ts";
import { t, useTranslation } from "./i18n.ts";
import type { RequestApi } from "./types.ts";

export function navigate(path: string): void {
  if (location.pathname !== path) {
    history.pushState(null, "", path);
    dispatchEvent(new PopStateEvent("popstate"));
  }
}
export function usePath() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const update = () => setPath(location.pathname);
    addEventListener("popstate", update);
    return () => removeEventListener("popstate", update);
  }, []);
  return path;
}
export function Link({
  href,
  children,
  onNavigate,
  ...props
}: {
  href: string;
  children: ReactNode;
  className?: string;
  onNavigate?: () => void;
  "aria-current"?: "page" | undefined;
}) {
  useTranslation();
  return (
    <a
      href={href}
      {...props}
      onClick={(e) => {
        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
          e.preventDefault();
          onNavigate?.();
          navigate(href);
        }
      }}
    >
      {children}
    </a>
  );
}
export function Notice({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "error" | "success" }) {
  useTranslation();
  return (
    <div className={`notice ${tone}`} role={tone === "error" ? "alert" : "status"}>
      {children}
    </div>
  );
}
export function PageTitle({
  title,
  description,
  children,
}: {
  title: string;
  description?: string | undefined;
  children?: ReactNode;
}) {
  useTranslation();
  return (
    <header className="page-heading">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {children}
    </header>
  );
}
export function Panel({
  title,
  description,
  children,
  className = "",
}: {
  title: string;
  description?: string | undefined;
  children: ReactNode;
  className?: string;
}) {
  useTranslation();
  const id = useId();
  return (
    <section className={`panel ${className}`} aria-labelledby={id}>
      <header className="panel-heading">
        <h2 id={id}>{title}</h2>
        {description && <p>{description}</p>}
      </header>
      {children}
    </section>
  );
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  useTranslation();
  return (
    <div className="empty">
      <span className="empty-mark" aria-hidden="true">
        —
      </span>
      <h2>{title}</h2>
      {children && <div>{children}</div>}
    </div>
  );
}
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
export function choice<const T extends string>(value: string, ...options: T[]): T {
  const selected = options.find((option) => option === value);
  if (selected === undefined) throw new Error("invalid_form_choice");
  return selected;
}
export function LoadState({ loading, error, reload }: { loading: boolean; error: string | null; reload: () => void }) {
  useTranslation();
  return (
    <>
      {loading && (
        <p className="muted" role="status">
          {t("読み込み中…")}
        </p>
      )}
      {error && (
        <Notice tone="error">
          {error}{" "}
          <button type="button" className="text-button" onClick={reload}>
            {t("再読み込み")}
          </button>
        </Notice>
      )}
    </>
  );
}
export function useForm(
  action: (form: FormData) => Promise<unknown>,
  options: { message?: string; reset?: boolean } = {},
) {
  const lock = useRef(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(null),
    [success, setSuccess] = useState(false);
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (lock.current) return;
    const form = event.currentTarget,
      data = new FormData(form);
    lock.current = true;
    setBusy(true);
    setError(null);
    setSuccess(false);
    void action(data)
      .then(() => {
        if (options.reset) form.reset();
        setSuccess(true);
      })
      .catch((e: unknown) => setError(e))
      .finally(() => {
        lock.current = false;
        setBusy(false);
      });
  };
  return {
    busy,
    error: error === null ? null : messageOf(error),
    success: success ? (options.message ?? t("保存しました。")) : null,
    onSubmit,
    clear: () => {
      setError(null);
      setSuccess(false);
    },
  };
}
export function FormStatus({ form }: { form: { busy: boolean; error: string | null; success: string | null } }) {
  useTranslation();
  return (
    <>
      {form.error && <Notice tone="error">{form.error}</Notice>}
      {form.success && <Notice tone="success">{form.success}</Notice>}
    </>
  );
}
export function Field({ label, help, children }: { label: string; help?: string | undefined; children: ReactNode }) {
  useTranslation();
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {Children.map(children, (child) =>
        isValidElement<{ id?: string; "aria-describedby"?: string }>(child) &&
        (typeof child.type !== "string" || ["input", "select", "textarea"].includes(child.type))
          ? cloneElement(child, { id, ...(help ? { "aria-describedby": `${id}-help` } : {}) })
          : child,
      )}
      {help && <small id={`${id}-help`}>{help}</small>}
    </div>
  );
}
export const value = (form: FormData, key: string) => {
  const v = form.get(key);
  return typeof v === "string" ? v : "";
};
export const optional = (form: FormData, key: string) => value(form, key).trim() || null;
export const number = (form: FormData, key: string) => Number(value(form, key));
export const checked = (form: FormData, key: string) => form.get(key) === "on";
export function Submit({
  busy,
  children = t("保存する"),
  disabled = false,
}: {
  busy: boolean;
  children?: ReactNode;
  disabled?: boolean;
}) {
  useTranslation();
  return (
    <button type="submit" className="primary" disabled={busy || disabled}>
      {busy ? t("保存中…") : children}
    </button>
  );
}
