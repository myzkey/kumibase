import { useEffect, useId, useRef, useState } from "react";

import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { Link } from "../../../shared/lib/navigation/index.ts";

export function AccountMenu({
  email,
  name,
  signOut,
}: {
  email: string;
  name: string | undefined;
  signOut: () => void;
}) {
  useTranslation();
  const [open, setOpen] = useState(false),
    container = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null),
    menuId = useId();
  useEffect(() => {
    if (!open) return undefined;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <div
      className="account"
      ref={container}
      onBlur={(event) => {
        if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="account-trigger"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="account-avatar" aria-hidden="true">
          {Array.from(name || email)[0]?.toUpperCase()}
        </span>
        <span className="account-identity">
          <strong>{name || email}</strong>
          <small>{name ? email : t("アカウント設定")}</small>
        </span>
        <span aria-hidden="true">⌃</span>
        <span className="account-menu-label">{t("アカウントメニュー")}</span>
      </button>
      <div id={menuId} className="account-popover" hidden={!open}>
        <Link href="/account" onNavigate={() => setOpen(false)}>
          {t("マイページ")}
        </Link>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            signOut();
          }}
        >
          {t("ログアウト")}
        </button>
      </div>
    </div>
  );
}
