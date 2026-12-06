import { useCallback, useEffect, useState } from "react";

import { roleLabels } from "../../entities/workspace/index.ts";
import type { Workspace } from "../../entities/workspace/index.ts";
import { LanguageSelector } from "../../features/change-language/index.ts";
import { AccountPage } from "../../pages/account/index.ts";
import { AttendancePage } from "../../pages/attendance/index.ts";
import { AuditPage } from "../../pages/audit/index.ts";
import { AuthPage } from "../../pages/auth/index.ts";
import { ClosingPage } from "../../pages/closing/index.ts";
import { EmployeesPage } from "../../pages/employees/index.ts";
import { IntegrationsPage } from "../../pages/integrations/index.ts";
import { InvitationsPage } from "../../pages/invitations/index.ts";
import { LaborPage } from "../../pages/labor/index.ts";
import { LeavePage } from "../../pages/leave/index.ts";
import { MembersPage } from "../../pages/members/index.ts";
import { PunchPage } from "../../pages/punch/index.ts";
import { RequestsPage } from "../../pages/requests/index.ts";
import { SettingsPage } from "../../pages/settings/index.ts";
import * as endpoints from "../../shared/api/index.ts";
import { authApi, api, selectTenant, selectedTenant } from "../../shared/api/index.ts";
import type { Me, Membership, RequestApi } from "../../shared/api/index.ts";
import { useGet } from "../../shared/api/index.ts";
import { useLocalizedValidation } from "../../shared/i18n/index.ts";
import { t, useTranslation } from "../../shared/i18n/index.ts";
import { Link, navigate, usePath } from "../../shared/lib/navigation/index.ts";
import { Empty, LoadState, Notice } from "../../shared/ui/index.ts";
import { AccountMenu } from "../../widgets/account-menu/index.ts";

export function App() {
  useTranslation();
  useLocalizedValidation();
  const path = usePath(),
    setup = useGet(api, endpoints.setupRequired, []),
    [completed, setCompleted] = useState(false);
  useEffect(() => {
    const login = () => navigate("/login");
    addEventListener("kumibase:unauthenticated", login);
    return () => removeEventListener("kumibase:unauthenticated", login);
  }, []);
  if (!setup.loaded)
    return (
      <main className="boot">
        <LanguageSelector />
        <div className="brand">
          kumibase<span>{t("勤怠と労務")}</span>
        </div>
        <LoadState {...setup} />
      </main>
    );
  if (setup.data?.required && !completed) return <AuthPage mode="setup" onSetup={() => setCompleted(true)} />;
  if (path.startsWith("/invite/"))
    return <AuthPage key={path} mode="invite" token={decodeURIComponent(path.slice(8))} />;
  if (path === "/login") return <AuthPage mode="login" />;
  return <Session path={path} />;
}
function Session({ path }: { path: string }) {
  useTranslation();
  const me = useGet(api, endpoints.me, [undefined]),
    [tenant, setTenant] = useState(selectedTenant),
    [logoutError, setLogoutError] = useState(false);
  const membership = me.data?.memberships.find((m) => m.tenantId === tenant) ?? me.data?.memberships[0];
  useEffect(() => {
    if (membership) selectTenant(membership.tenantId);
  }, [membership]);
  if (!me.data)
    return (
      <main className="boot">
        <LanguageSelector />
        <LoadState {...me} />
      </main>
    );
  if (!membership)
    return (
      <main className="boot">
        <LanguageSelector />
        <Empty title={t("参加している会社がありません")}>
          <p>{t("会社の管理者から招待のリンクを受け取ってください。")}</p>
        </Empty>
        {logoutError && <Notice tone="error">{t("ログアウトできませんでした。もう一度お試しください。")}</Notice>}
        <button
          onClick={() => {
            void authApi("signOut", {})
              .then(() => navigate("/login"))
              .catch(() => setLogoutError(true));
          }}
        >
          {t("ログアウト")}
        </button>
      </main>
    );
  return (
    <Company
      key={`${me.data.user.userId}:${membership.tenantId}`}
      me={me.data}
      membership={membership}
      path={path}
      changeTenant={(id) => {
        selectTenant(id);
        setTenant(id);
      }}
    />
  );
}
function Company({
  me,
  membership,
  path,
  changeTenant,
}: {
  me: Me;
  membership: Membership;
  path: string;
  changeTenant: (id: string) => void;
}) {
  useTranslation();
  const request: RequestApi = useCallback(
    (operation, input, options) => api(operation, input, { ...options, tenantId: membership.tenantId }),
    [membership.tenantId],
  );
  const employees = useGet(request, endpoints.employees, [undefined]),
    [logoutError, setLogoutError] = useState(false),
    canManage = membership.roles.some((r) => r === "admin" || r === "hr"),
    canViewAll = canManage || membership.roles.includes("advisor");
  const workspace: Workspace = {
    me,
    membership,
    employees: employees.data ?? [],
    request,
    reloadEmployees: employees.reload,
    canManage,
    canViewAll,
  };
  const [operationEmployee, setOperationEmployee] = useState(membership.employeeId ?? workspace.employees[0]?.id ?? "");
  if (!operationEmployee && employees.loaded && workspace.employees[0]) setOperationEmployee(workspace.employees[0].id);
  const nav = [
    ["/punch", t("打刻"), "◷"],
    ["/attendance", canViewAll ? t("勤怠一覧") : t("自分の勤怠"), "▤"],
    ["/employees", t("従業員台帳"), "▥"],
    ["/requests", t("申請・承認"), "✓"],
    ["/leave", t("休暇管理"), "☷"],
    ["/labor", t("労務文書と保存"), "▢"],
    ...(canManage
      ? [
          ["/settings", t("設定"), "⚙"],
          ["/closing", t("締め・出力"), "▣"],
          ["/audit", t("監査履歴"), "▧"],
          ...(membership.roles.includes("admin")
            ? [
                ["/members", t("利用者の権限"), "♙"],
                ["/integrations", t("外部連携"), "↗"],
              ]
            : []),
          ["/invitations", t("ユーザーの招待"), "＋"],
        ]
      : []),
  ];
  const current = path === "/" ? "/punch" : path;
  const [workspacePath, setWorkspacePath] = useState<string | null>(current === "/account" ? null : current);
  // Keep the current work screen mounted during an account-page visit so unfinished input survives returning.
  if (current !== "/account" && workspacePath !== current) setWorkspacePath(current);
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        {t("本文へ移動")}
      </a>
      <aside className="sidebar">
        <Link href="/punch" className="brand">
          kumibase<span>{t("勤怠と労務")}</span>
        </Link>
        <div className="company">
          <label htmlFor="company">{t("会社")}</label>
          <select id="company" value={membership.tenantId} onChange={(e) => changeTenant(e.currentTarget.value)}>
            {me.memberships.map((m) => (
              <option key={m.tenantId} value={m.tenantId}>
                {m.tenantName}
              </option>
            ))}
          </select>
          <p>{membership.roles.map((r) => roleLabels()[r] ?? r).join("・")}</p>
        </div>
        <nav aria-label={t("メインナビゲーション")}>
          {nav.map(([href, label, icon]) => (
            <Link key={href} href={href!} aria-current={current === href ? "page" : undefined}>
              <span aria-hidden="true">{icon}</span>
              {label}
            </Link>
          ))}
        </nav>
        <AccountMenu
          email={me.user.email}
          name={workspace.employees.find((employee) => employee.id === membership.employeeId)?.name}
          signOut={() => {
            void authApi("signOut", {})
              .then(() => navigate("/login"))
              .catch(() => setLogoutError(true));
          }}
        />
      </aside>
      <main id="main" className="main-content" tabIndex={-1}>
        {logoutError && <Notice tone="error">{t("ログアウトできませんでした。もう一度お試しください。")}</Notice>}
        <LoadState {...employees} />
        <div hidden={current === "/account"}>
          {workspacePath &&
            employees.loaded &&
            !employees.error &&
            (workspacePath === "/punch" ? (
              <PunchPage workspace={workspace} />
            ) : workspacePath === "/attendance" ? (
              <AttendancePage workspace={workspace} />
            ) : workspacePath === "/labor" ? (
              <LaborPage workspace={workspace} />
            ) : workspacePath === "/audit" && canManage ? (
              <AuditPage workspace={workspace} />
            ) : workspacePath === "/requests" ? (
              <RequestsPage
                workspace={workspace}
                employee={operationEmployee}
                onEmployeeChange={setOperationEmployee}
              />
            ) : workspacePath === "/leave" ? (
              <LeavePage workspace={workspace} employee={operationEmployee} onEmployeeChange={setOperationEmployee} />
            ) : workspacePath === "/closing" ? (
              <ClosingPage workspace={workspace} />
            ) : workspacePath === "/integrations" && current !== "/account" && membership.roles.includes("admin") ? (
              <IntegrationsPage workspace={workspace} />
            ) : workspacePath === "/members" ? (
              <MembersPage workspace={workspace} />
            ) : workspacePath === "/employees" ? (
              <EmployeesPage workspace={workspace} />
            ) : workspacePath === "/settings" && canManage ? (
              <SettingsPage workspace={workspace} />
            ) : workspacePath === "/invitations" && canManage ? (
              <InvitationsPage workspace={workspace} />
            ) : (
              <Empty title={t("ページが見つかりません")}>
                <Link href="/punch">{t("打刻画面へ戻る")}</Link>
              </Empty>
            ))}
        </div>
        {current === "/account" && <AccountPage workspace={workspace} returnTo={workspacePath ?? "/punch"} />}
        <footer className="workspace-footer">
          kumibase<span>{t("毎日の記録を、確かな管理へ。")}</span>
        </footer>
      </main>
    </div>
  );
}
