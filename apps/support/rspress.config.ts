import { fileURLToPath } from "node:url";

import { defineConfig } from "@rspress/core";

const base = process.env.SUPPORT_BASE_PATH ?? "/";

export default defineConfig({
  root: "docs",
  outDir: "dist",
  lang: "ja",
  route: { localeRedirect: "never" },
  locales: [
    { lang: "ja", label: "日本語", title: "Kumibase サポート", description: "機能・操作方法・法令の一次資料" },
    {
      lang: "en",
      label: "English",
      title: "Kumibase Support",
      description: "Features, user guides and primary sources for Japanese labour law",
    },
  ],
  title: "Kumibase Support",
  description: "Kumibaseの機能、導入・操作方法、対応範囲と法令の一次資料をまとめた公式ドキュメント。",
  icon: "/icon.svg",
  logoText: "kumibase",
  base,
  // 配信パスを変えたビルドで、以前のsiteDataを再利用しない。
  builderConfig: { performance: { buildCache: { cacheDigest: [base] } } },
  globalStyles: fileURLToPath(new URL("./styles.css", import.meta.url)),
  markdown: { link: { checkDeadLinks: true, checkAnchors: true } },
  themeConfig: {
    lastUpdated: false,
    nav: [
      { text: "機能と使い方", link: "/guide/features", activeMatch: "/guide/" },
      { text: "法令と根拠", link: "/legal/", activeMatch: "/legal/" },
      { text: "導入・運用", link: "/operations/install", activeMatch: "/operations/" },
      { text: "開発者向け", link: "/developers/", activeMatch: "/developers/" },
    ],
    sidebar: {
      "/": [
        {
          text: "はじめに",
          items: [
            { text: "機能一覧", link: "/guide/features" },
            { text: "対応範囲と制限", link: "/guide/scope" },
            { text: "初期設定の手順", link: "/guide/setup" },
            { text: "表示言語の設定", link: "/guide/language" },
          ],
        },
        {
          text: "日々の操作",
          collapsible: true,
          items: [
            { text: "打刻と勤怠の確認", link: "/guide/punch" },
            { text: "訂正申請と承認", link: "/guide/requests" },
            { text: "年休・休暇・休業", link: "/guide/leave" },
            { text: "個別就業制限・産休条件", link: "/guide/work-protection" },
            { text: "締め・再締め・給与連携", link: "/guide/closing-payroll" },
            { text: "帳簿と労務文書", link: "/guide/records" },
            { text: "就業規則と未来の設定", link: "/guide/settings" },
            { text: "権限・招待・監査", link: "/guide/permissions" },
            { text: "よくある質問", link: "/guide/faq" },
          ],
        },
        {
          text: "法令と根拠資料",
          collapsible: true,
          items: [
            { text: "読み方と確認時点", link: "/legal/" },
            { text: "労働時間・休憩・休日", link: "/legal/working-time" },
            { text: "36協定・上限規制", link: "/legal/overtime" },
            { text: "年休と各種休業", link: "/legal/leave" },
            { text: "帳簿・保存・労働条件明示", link: "/legal/records" },
            { text: "一次資料の一覧", link: "/legal/sources" },
          ],
        },
        {
          text: "導入と保守",
          collapsible: true,
          items: [
            { text: "セルフホストで導入", link: "/operations/install" },
            { text: "環境変数・メール・公開URL", link: "/operations/configuration" },
            { text: "バックアップ・更新・移行", link: "/operations/backup" },
          ],
        },
        {
          text: "開発者向け",
          collapsible: true,
          items: [
            { text: "構成・API・検証", link: "/developers/" },
            { text: "ドキュメントの更新方法", link: "/developers/documentation" },
          ],
        },
      ],
    },
    locales: [
      { lang: "ja", label: "日本語", title: "Kumibase サポート" },
      {
        lang: "en",
        label: "English",
        title: "Kumibase Support",
        nav: [
          { text: "Features & guides", link: "/guide/features", activeMatch: "/guide/" },
          { text: "Law & sources", link: "/legal/", activeMatch: "/legal/" },
          { text: "Install & operate", link: "/operations/install", activeMatch: "/operations/" },
          { text: "Developers", link: "/developers/", activeMatch: "/developers/" },
        ],
        sidebar: {
          "/": [
            {
              text: "Get started",
              items: [
                { text: "Features", link: "/guide/features" },
                { text: "Scope & limitations", link: "/guide/scope" },
                { text: "Initial setup", link: "/guide/setup" },
                { text: "Language settings", link: "/guide/language" },
              ],
            },
            {
              text: "Daily work",
              collapsible: true,
              items: [
                { text: "Punching & attendance", link: "/guide/punch" },
                { text: "Corrections & approvals", link: "/guide/requests" },
                { text: "Leave & absences", link: "/guide/leave" },
                { text: "Work restrictions & maternity", link: "/guide/work-protection" },
                { text: "Closing & payroll handoff", link: "/guide/closing-payroll" },
                { text: "Registers & HR documents", link: "/guide/records" },
                { text: "Work rules & future settings", link: "/guide/settings" },
                { text: "Permissions, invitations & audit", link: "/guide/permissions" },
                { text: "FAQ", link: "/guide/faq" },
              ],
            },
            {
              text: "Law & primary sources",
              collapsible: true,
              items: [
                { text: "Using the legal guides", link: "/legal/" },
                { text: "Hours, breaks & holidays", link: "/legal/working-time" },
                { text: "Article 36 agreements & limits", link: "/legal/overtime" },
                { text: "Annual paid leave & absences", link: "/legal/leave" },
                { text: "Registers, retention & employment notices", link: "/legal/records" },
                { text: "Primary sources", link: "/legal/sources" },
              ],
            },
            {
              text: "Deployment & maintenance",
              collapsible: true,
              items: [
                { text: "Self-hosting", link: "/operations/install" },
                { text: "Configuration, email & public URL", link: "/operations/configuration" },
                { text: "Backup, upgrades & migration", link: "/operations/backup" },
              ],
            },
            {
              text: "Developers",
              collapsible: true,
              items: [
                { text: "Architecture, API & verification", link: "/developers/" },
                { text: "Maintaining documentation", link: "/developers/documentation" },
              ],
            },
          ],
        },
      },
    ],
    footer: { message: "Kumibase Support · 2026-12-01" },
  },
});
