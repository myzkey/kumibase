import { useRef, useState, type FormEvent } from "react";

import { messageOf } from "../../api/index.ts";
import { t } from "../../i18n/index.ts";
export function choice<const T extends string>(value: string, ...options: T[]): T {
  const selected = options.find((option) => option === value);
  if (selected === undefined) throw new Error("invalid_form_choice");
  return selected;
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
export const value = (form: FormData, key: string) => {
  const v = form.get(key);
  return typeof v === "string" ? v : "";
};
export const optional = (form: FormData, key: string) => value(form, key).trim() || null;
export const number = (form: FormData, key: string) => Number(value(form, key));
export const checked = (form: FormData, key: string) => form.get(key) === "on";
