/**
 * ドメインとアプリケーションのエラー。入口(HTTP など)で code を保ったまま応答に変換する。
 */
export class DomainError extends Error {
  constructor(
    readonly code: string,
    message?: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message ?? code);
  }
}

/** 値オブジェクト・集約の不変条件に反する入力 */
export class ValidationError extends DomainError {
  override name = "ValidationError";
}

/** 見つからない。権限の無いテナント・他テナントの ID も、存在を漏らさないようこれにする */
export class NotFoundError extends DomainError {
  override name = "NotFoundError";
}

/** 権限が無い */
export class ForbiddenError extends DomainError {
  override name = "ForbiddenError";
}

/** 前提条件が崩れた(楽観ロック・一意制約・二重の受諾など) */
export class ConflictError extends DomainError {
  override name = "ConflictError";
}

/** 認証されていない */
export class UnauthenticatedError extends DomainError {
  override name = "UnauthenticatedError";
}
