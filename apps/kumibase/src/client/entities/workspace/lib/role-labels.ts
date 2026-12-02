import { t } from "../../../shared/i18n/index.ts";
export const roleLabels = (): Record<string, string> => ({
  admin: t("管理者"),
  hr: t("労務担当"),
  advisor: t("外部の専門家"),
  member: t("従業員"),
});
