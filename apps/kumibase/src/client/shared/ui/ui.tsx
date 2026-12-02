import { Children, cloneElement, isValidElement, useId, type ReactNode } from "react";

import { t, useTranslation } from "../i18n/index.ts";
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
