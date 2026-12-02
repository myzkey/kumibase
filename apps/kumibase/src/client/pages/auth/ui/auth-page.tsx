import { LIMITS } from "@kumibase/platform-domain";
import { useState } from "react";

import { LanguageSelector } from "../../../features/change-language/index.ts";
import * as endpoints from "../../../shared/api/index.ts";
import { ApiError, authApi, api, selectTenant } from "../../../shared/api/index.ts";
import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { useForm, value } from "../../../shared/lib/forms/index.ts";
import { Link, navigate } from "../../../shared/lib/navigation/index.ts";
import { Field, FormStatus, Submit } from "../../../shared/ui/index.ts";

export function AuthPage({
  mode,
  token,
  onSetup,
}: {
  mode: "setup" | "login" | "invite";
  token?: string;
  onSetup?: () => void;
}) {
  useTranslation();
  const [existing, setExisting] = useState(false);
  const form = useForm(async (data) => {
    if (mode === "setup") {
      const r = await api(endpoints.bootstrap, [
        {
          setupToken: value(data, "setupToken"),
          tenantName: value(data, "tenantName"),
          adminEmail: value(data, "email"),
        },
        undefined,
      ]);
      onSetup?.();
      navigate(`/invite/${encodeURIComponent(r.invitationToken)}`);
    } else if (mode === "login") {
      await authApi("signIn", { email: value(data, "email"), password: value(data, "password") });
      navigate("/punch");
    } else {
      if (token === undefined) throw new ApiError(400, "invalid_invitation");
      const r = existing
        ? await api(endpoints.acceptExistingInvitation, [{ token }, undefined])
        : await api(endpoints.acceptInvitation, [
            {
              token,
              name: value(data, "name"),
              password: value(data, "password"),
            },
            undefined,
          ]);
      selectTenant(r.tenantId);
      navigate("/punch");
    }
  });
  const title = mode === "setup" ? t("会社を登録する") : mode === "invite" ? t("招待を受け取る") : t("おかえりなさい");
  return (
    <main className="auth-layout">
      <section className="auth-story">
        <a className="brand" href="/">
          kumibase<span>{t("勤怠と労務")}</span>
        </a>
        <h2>
          {t("日々の記録を、")}
          <br />
          {t("会社の基盤に。")}
        </h2>
        <p>{t("勤怠と人事労務を、一つの場所で。")}</p>
        <footer>{t("毎日の記録を、確かな管理へ。")}</footer>
      </section>
      <section className="auth-main">
        <div className="auth-card">
          <LanguageSelector />
          <p className="eyebrow">{mode === "setup" ? t("はじめの設定") : "KUMIBASE"}</p>
          <h1>{title}</h1>
          <p className="muted">
            {mode === "setup"
              ? t("会社と最初の管理者を登録します。")
              : mode === "invite"
                ? t("招待された会社で、仕事を始めましょう。")
                : t("メールアドレスでログインしてください。")}
          </p>
          <form onSubmit={form.onSubmit} aria-busy={form.busy}>
            {mode === "setup" && (
              <>
                <Field
                  label={t("セットアップトークン")}
                  help={t("サーバー起動時に表示されたトークンを入力してください。")}
                >
                  <input
                    name="setupToken"
                    required
                    minLength={LIMITS.setupToken.min}
                    maxLength={LIMITS.setupToken.max}
                    autoComplete="off"
                  />
                </Field>
                <Field label={t("会社名")}>
                  <input name="tenantName" required maxLength={LIMITS.tenantName.max} />
                </Field>
              </>
            )}
            {mode !== "invite" && (
              <Field label={mode === "setup" ? t("管理者のメールアドレス") : t("メールアドレス")}>
                <input name="email" type="email" required maxLength={LIMITS.email.max} autoComplete="username" />
              </Field>
            )}
            {mode === "invite" && !existing && (
              <Field label={t("氏名")}>
                <input name="name" required maxLength={LIMITS.personName.max} autoComplete="name" />
              </Field>
            )}
            {(mode === "login" || (mode === "invite" && !existing)) && (
              <Field label={t("パスワード")} help={mode === "invite" ? t("12文字以上で設定してください。") : undefined}>
                <input
                  name="password"
                  type="password"
                  required
                  minLength={mode === "invite" ? LIMITS.password.min : undefined}
                  maxLength={LIMITS.password.max}
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                />
              </Field>
            )}
            <Submit busy={form.busy}>
              {mode === "setup"
                ? t("会社を登録して次へ")
                : mode === "invite"
                  ? existing
                    ? t("ログイン中のアカウントで受諾")
                    : t("アカウントを作成して参加")
                  : t("ログイン")}
            </Submit>
            <FormStatus form={form} />
          </form>
          {mode === "invite" && (
            <>
              <button
                className="text-button"
                type="button"
                onClick={() => {
                  setExisting((v) => !v);
                  form.clear();
                }}
              >
                {existing ? t("新しいアカウントを作成する") : t("ログイン済みのアカウントで参加する")}
              </button>
              <p className="muted">
                {t("登録済みの方は ")}
                <Link href="/login">{t("ログイン")}</Link>
                {t(" してから招待のリンクを開いてください。")}
              </p>
            </>
          )}
        </div>
        <p className="auth-footer">{t("あなたの会社の、あなたのデータ。")}</p>
      </section>
    </main>
  );
}
