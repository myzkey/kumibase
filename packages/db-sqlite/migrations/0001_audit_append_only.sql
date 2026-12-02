-- 監査イベントは追記のみ(ADR-0006)。許す更新は「未封印の行に、封印の列を一度だけ埋める」ことだけ
CREATE TRIGGER audit_events_seal_only BEFORE UPDATE ON audit_events
  WHEN OLD.hash IS NOT NULL OR NEW.hash IS NULL OR NEW.id IS NOT OLD.id OR NEW.tenant_id IS NOT OLD.tenant_id
    OR NEW.occurred_at IS NOT OLD.occurred_at OR NEW.actor_user_id IS NOT OLD.actor_user_id
    OR NEW.action IS NOT OLD.action OR NEW.subject IS NOT OLD.subject OR NEW.data IS NOT OLD.data
  BEGIN SELECT RAISE(ABORT, 'audit_events is append-only'); END;
--> statement-breakpoint
CREATE TRIGGER audit_events_no_delete BEFORE DELETE ON audit_events
  BEGIN SELECT RAISE(ABORT, 'audit_events is append-only'); END;
