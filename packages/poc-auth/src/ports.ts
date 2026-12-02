/**
 * PoC: 認証の境界の外側(共通基盤)から見たポート。
 * Better Auth の型はここに出さない。認証ライブラリへの依存は auth.ts と app.ts の中に閉じる。
 */

/** メール送信(DI で差し替える。SMTP・Cloudflare Email・テスト用の記録など) */
export interface MailSender {
  send(message: { to: string; subject: string; text: string }): Promise<void>;
}

export type MembershipKind = "employee" | "external";

export type Membership = {
  tenantId: string;
  userId: string;
  kind: MembershipKind;
  employeeId: string | null;
  roles: string[];
};

export type Invitation = {
  id: string;
  tenantId: string;
  email: string;
  kind: MembershipKind | "bootstrap_admin";
  employeeId: string | null;
  roles: string[];
  expiresAt: number;
};

/** 共通基盤の保存(テナント・所属・招待・従業員) */
export interface PlatformStore {
  /** そのメールアドレスに、未受諾で期限内の招待があるか(ユーザー作成の可否の判定に使う) */
  hasPendingInvitation(email: string, now: number): Promise<boolean>;
  findPendingInvitationByTokenHash(tokenHash: string, now: number): Promise<Invitation | null>;
  /** 招待を受諾済みにし、所属を作る。二重の受諾は ConflictError */
  acceptInvitation(invitation: Invitation, userId: string, now: number): Promise<void>;
  createInvitation(input: Omit<Invitation, "id"> & { tokenHash: string }): Promise<string>;
  membershipsOf(userId: string): Promise<Membership[]>;
  /** 業務データの例: テナントの従業員 */
  employeesOf(tenantId: string): Promise<{ id: string; name: string }[]>;
}
