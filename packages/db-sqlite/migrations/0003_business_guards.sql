-- CHECK は行単位、追記・履歴の順序など行をまたぐ条件はトリガーで守る。
CREATE TRIGGER employment_terms_no_update BEFORE UPDATE ON employment_terms FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: employment_terms_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER employment_terms_no_delete BEFORE DELETE ON employment_terms FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: employment_terms_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_assignments_no_update BEFORE UPDATE ON attendance_assignments FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: attendance_assignments_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_assignments_no_delete BEFORE DELETE ON attendance_assignments FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: attendance_assignments_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER work_system_versions_no_update BEFORE UPDATE ON work_system_versions FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: work_system_versions_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER work_system_versions_no_delete BEFORE DELETE ON work_system_versions FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: work_system_versions_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER work_rules_no_update BEFORE UPDATE ON work_rules FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: work_rules_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER work_rules_no_delete BEFORE DELETE ON work_rules FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: work_rules_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER holiday_calendars_no_update BEFORE UPDATE ON holiday_calendars FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: holiday_calendars_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER holiday_calendars_no_delete BEFORE DELETE ON holiday_calendars FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: holiday_calendars_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER request_corrections_no_update BEFORE UPDATE ON request_corrections FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: request_corrections_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER request_corrections_no_delete BEFORE DELETE ON request_corrections FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: request_corrections_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER request_decisions_no_update BEFORE UPDATE ON request_decisions FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: request_decisions_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER request_decisions_no_delete BEFORE DELETE ON request_decisions FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: request_decisions_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER leave_grants_no_update BEFORE UPDATE ON leave_grants FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: leave_grants_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER leave_grants_no_delete BEFORE DELETE ON leave_grants FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: leave_grants_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER closing_events_no_update BEFORE UPDATE ON closing_events FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: closing_events_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER closing_events_no_delete BEFORE DELETE ON closing_events FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: closing_events_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER closing_results_no_update BEFORE UPDATE ON closing_results FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: closing_results_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER closing_results_no_delete BEFORE DELETE ON closing_results FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: closing_results_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER employment_terms_ordered BEFORE INSERT ON employment_terms FOR EACH ROW WHEN EXISTS (SELECT 1 FROM employment_terms WHERE tenant_id = NEW.tenant_id AND employee_id = NEW.employee_id AND effective_from >= NEW.effective_from) OR (SELECT count(*) FROM employment_terms WHERE tenant_id = NEW.tenant_id AND employee_id = NEW.employee_id) >= 1000 BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: employment_terms_history_order'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_assignments_ordered BEFORE INSERT ON attendance_assignments FOR EACH ROW WHEN EXISTS (SELECT 1 FROM attendance_assignments WHERE tenant_id = NEW.tenant_id AND employee_id = NEW.employee_id AND effective_from >= NEW.effective_from) OR (SELECT count(*) FROM attendance_assignments WHERE tenant_id = NEW.tenant_id AND employee_id = NEW.employee_id) >= 1000 BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: attendance_assignments_history_order'); END;
--> statement-breakpoint
CREATE TRIGGER work_system_versions_ordered BEFORE INSERT ON work_system_versions FOR EACH ROW WHEN EXISTS (SELECT 1 FROM work_system_versions WHERE tenant_id = NEW.tenant_id AND work_system_id = NEW.work_system_id AND effective_from >= NEW.effective_from) OR (SELECT count(*) FROM work_system_versions WHERE tenant_id = NEW.tenant_id AND work_system_id = NEW.work_system_id) >= 1000 BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: work_system_versions_history_order'); END;
--> statement-breakpoint
CREATE TRIGGER work_rules_ordered BEFORE INSERT ON work_rules FOR EACH ROW WHEN EXISTS (SELECT 1 FROM work_rules WHERE tenant_id = NEW.tenant_id AND workplace_id = NEW.workplace_id AND effective_from >= NEW.effective_from) OR (SELECT count(*) FROM work_rules WHERE tenant_id = NEW.tenant_id AND workplace_id = NEW.workplace_id) >= 1000 BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: work_rules_history_order'); END;
--> statement-breakpoint
CREATE TRIGGER holiday_calendars_ordered BEFORE INSERT ON holiday_calendars FOR EACH ROW WHEN EXISTS (SELECT 1 FROM holiday_calendars WHERE tenant_id = NEW.tenant_id AND workplace_id = NEW.workplace_id AND effective_from >= NEW.effective_from) OR (SELECT count(*) FROM holiday_calendars WHERE tenant_id = NEW.tenant_id AND workplace_id = NEW.workplace_id) >= 1000 BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: holiday_calendars_history_order'); END;
--> statement-breakpoint
CREATE TRIGGER employment_terms_hire BEFORE INSERT ON employment_terms FOR EACH ROW WHEN NOT EXISTS (SELECT 1 FROM employment_terms WHERE tenant_id = NEW.tenant_id AND employee_id = NEW.employee_id) AND NOT EXISTS (SELECT 1 FROM employees WHERE tenant_id = NEW.tenant_id AND id = NEW.employee_id AND hire_date = NEW.effective_from) BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: employment_terms_start_at_hire'); END;
--> statement-breakpoint
CREATE TRIGGER work_rules_period_start BEFORE INSERT ON work_rules FOR EACH ROW WHEN CAST(substr(NEW.effective_from,9,2) AS INTEGER) <> CASE WHEN COALESCE((SELECT closing_day FROM work_rules WHERE tenant_id = NEW.tenant_id AND workplace_id = NEW.workplace_id ORDER BY effective_from DESC LIMIT 1), NEW.closing_day) = 0 THEN 1 ELSE COALESCE((SELECT closing_day FROM work_rules WHERE tenant_id = NEW.tenant_id AND workplace_id = NEW.workplace_id ORDER BY effective_from DESC LIMIT 1), NEW.closing_day) + 1 END BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: work_rules_period_start'); END;
--> statement-breakpoint
CREATE TRIGGER closing_events_ordered BEFORE INSERT ON closing_events FOR EACH ROW WHEN NEW.seq <> (SELECT count(*) + 1 FROM closing_events WHERE tenant_id = NEW.tenant_id AND closing_period_id = NEW.closing_period_id) BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: closing_events_sequence'); END;
--> statement-breakpoint
CREATE TRIGGER request_decisions_valid BEFORE INSERT ON request_decisions FOR EACH ROW WHEN NOT EXISTS (SELECT 1 FROM requests WHERE tenant_id = NEW.tenant_id AND id = NEW.request_id AND requested_by <> NEW.decided_by AND required_steps >= NEW.step) OR NEW.step <> (SELECT count(*) + 1 FROM request_decisions WHERE tenant_id = NEW.tenant_id AND request_id = NEW.request_id) OR EXISTS (SELECT 1 FROM request_decisions WHERE tenant_id = NEW.tenant_id AND request_id = NEW.request_id AND decision = 'reject') BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: request_decisions_valid'); END;
--> statement-breakpoint
CREATE TRIGGER request_corrections_valid BEFORE INSERT ON request_corrections FOR EACH ROW WHEN NOT EXISTS (SELECT 1 FROM requests WHERE tenant_id = NEW.tenant_id AND id = NEW.request_id AND type = 'punch_correction') OR NEW.seq <> (SELECT count(*) + 1 FROM request_corrections WHERE tenant_id = NEW.tenant_id AND request_id = NEW.request_id) BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: request_corrections_valid'); END;
--> statement-breakpoint
CREATE TRIGGER punch_events_approved BEFORE INSERT ON punch_events FOR EACH ROW WHEN NEW.source = 'correction' AND NOT EXISTS (SELECT 1 FROM requests WHERE tenant_id = NEW.tenant_id AND id = NEW.request_id AND employee_id = NEW.employee_id AND type = 'punch_correction' AND status = 'approved') BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: punch_events_approved_request'); END;
--> statement-breakpoint
CREATE TRIGGER punch_events_target BEFORE INSERT ON punch_events FOR EACH ROW WHEN NEW.supersedes_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM punch_events WHERE tenant_id = NEW.tenant_id AND id = NEW.supersedes_id AND employee_id = NEW.employee_id AND voided = 0) BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: punch_events_target'); END;
--> statement-breakpoint
CREATE TRIGGER leave_usages_approved BEFORE INSERT ON leave_usages FOR EACH ROW WHEN NEW.origin = 'request' AND NOT EXISTS (SELECT 1 FROM requests WHERE tenant_id = NEW.tenant_id AND id = NEW.request_id AND employee_id = NEW.employee_id AND type = 'leave' AND status = 'approved' AND date = NEW.date AND leave_unit = NEW.unit AND leave_hours IS NEW.hours) BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: leave_usages_approved_request'); END;
--> statement-breakpoint
CREATE TRIGGER personnel_anonymized BEFORE UPDATE ON employee_personnel FOR EACH ROW WHEN OLD.anonymized_at IS NOT NULL BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: personnel_anonymized'); END;
--> statement-breakpoint
CREATE TRIGGER agreements36_filed BEFORE UPDATE ON agreements36 FOR EACH ROW WHEN OLD.filed_on IS NOT NULL BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: agreements36_filed'); END;
--> statement-breakpoint
CREATE TRIGGER requests_immutable BEFORE UPDATE ON requests FOR EACH ROW WHEN OLD.status <> 'pending' OR NEW."id" IS NOT OLD."id" OR NEW."tenant_id" IS NOT OLD."tenant_id" OR NEW."employee_id" IS NOT OLD."employee_id" OR NEW."requested_by" IS NOT OLD."requested_by" OR NEW."type" IS NOT OLD."type" OR NEW."date" IS NOT OLD."date" OR NEW."leave_unit" IS NOT OLD."leave_unit" OR NEW."leave_hours" IS NOT OLD."leave_hours" OR NEW."reason" IS NOT OLD."reason" OR NEW."required_steps" IS NOT OLD."required_steps" OR NEW."created_at" IS NOT OLD."created_at" BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: requests_immutable'); END;
--> statement-breakpoint
CREATE TRIGGER shift_assignments_immutable BEFORE UPDATE ON shift_assignments FOR EACH ROW WHEN OLD.superseded_by IS NOT NULL OR NEW.superseded_by IS NULL OR NEW."id" IS NOT OLD."id" OR NEW."tenant_id" IS NOT OLD."tenant_id" OR NEW."employee_id" IS NOT OLD."employee_id" OR NEW."date" IS NOT OLD."date" OR NEW."start" IS NOT OLD."start" OR NEW."end" IS NOT OLD."end" OR NEW."break_seconds" IS NOT OLD."break_seconds" OR NEW."created_at" IS NOT OLD."created_at" BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: shift_assignments_immutable'); END;
--> statement-breakpoint
CREATE TRIGGER leave_usages_immutable BEFORE UPDATE ON leave_usages FOR EACH ROW WHEN OLD.cancelled_at IS NOT NULL OR NEW.cancelled_at IS NULL OR NEW."id" IS NOT OLD."id" OR NEW."tenant_id" IS NOT OLD."tenant_id" OR NEW."employee_id" IS NOT OLD."employee_id" OR NEW."date" IS NOT OLD."date" OR NEW."unit" IS NOT OLD."unit" OR NEW."hours" IS NOT OLD."hours" OR NEW."origin" IS NOT OLD."origin" OR NEW."request_id" IS NOT OLD."request_id" OR NEW."created_at" IS NOT OLD."created_at" BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: leave_usages_immutable'); END;
--> statement-breakpoint
CREATE TRIGGER agreement36_findings_immutable BEFORE UPDATE ON agreement36_findings FOR EACH ROW WHEN OLD.notified_at IS NOT NULL OR NEW.notified_at IS NULL OR NEW."id" IS NOT OLD."id" OR NEW."tenant_id" IS NOT OLD."tenant_id" OR NEW."agreement_id" IS NOT OLD."agreement_id" OR NEW."employee_id" IS NOT OLD."employee_id" OR NEW."period_start" IS NOT OLD."period_start" OR NEW."code" IS NOT OLD."code" OR NEW."severity" IS NOT OLD."severity" OR NEW."detected_at" IS NOT OLD."detected_at" BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: agreement36_findings_immutable'); END;
--> statement-breakpoint
CREATE TRIGGER punch_events_immutable BEFORE UPDATE ON punch_events FOR EACH ROW WHEN NEW."id" IS NOT OLD."id" OR NEW."tenant_id" IS NOT OLD."tenant_id" OR NEW."employee_id" IS NOT OLD."employee_id" OR NEW."kind" IS NOT OLD."kind" OR NEW."occurred_at" IS NOT OLD."occurred_at" OR NEW."recorded_at" IS NOT OLD."recorded_at" OR NEW."source" IS NOT OLD."source" OR NEW."supersedes_id" IS NOT OLD."supersedes_id" OR NEW."voided" IS NOT OLD."voided" OR NEW."request_id" IS NOT OLD."request_id" OR (NEW.ip IS NOT NULL AND NEW.ip IS NOT OLD.ip) OR (NEW.user_agent IS NOT NULL AND NEW.user_agent IS NOT OLD.user_agent) OR (NEW.lat IS NOT NULL AND NEW.lat IS NOT OLD.lat) OR (NEW.lng IS NOT NULL AND NEW.lng IS NOT OLD.lng) BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: punch_events_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER punch_events_no_delete BEFORE DELETE ON punch_events FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: punch_events_no_delete'); END;
--> statement-breakpoint
CREATE TRIGGER shift_assignments_no_delete BEFORE DELETE ON shift_assignments FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: shift_assignments_no_delete'); END;
--> statement-breakpoint
CREATE TRIGGER leave_usages_no_delete BEFORE DELETE ON leave_usages FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: leave_usages_no_delete'); END;
--> statement-breakpoint
CREATE TRIGGER agreement36_findings_no_delete BEFORE DELETE ON agreement36_findings FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: agreement36_findings_no_delete'); END;
--> statement-breakpoint
CREATE TRIGGER agreements36_no_delete BEFORE DELETE ON agreements36 FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: agreements36_no_delete'); END;
--> statement-breakpoint
CREATE TRIGGER employee_personnel_no_delete BEFORE DELETE ON employee_personnel FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: employee_personnel_no_delete'); END;
--> statement-breakpoint
CREATE TRIGGER employment_histories_no_delete BEFORE DELETE ON employment_histories FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: employment_histories_no_delete'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_assignment_histories_no_delete BEFORE DELETE ON attendance_assignment_histories FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: attendance_assignment_histories_no_delete'); END;
--> statement-breakpoint
CREATE TRIGGER work_rule_histories_no_delete BEFORE DELETE ON work_rule_histories FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: work_rule_histories_no_delete'); END;
--> statement-breakpoint
CREATE TRIGGER holiday_calendar_histories_no_delete BEFORE DELETE ON holiday_calendar_histories FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: holiday_calendar_histories_no_delete'); END;
--> statement-breakpoint
CREATE TRIGGER work_systems_no_delete BEFORE DELETE ON work_systems FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: work_systems_no_delete'); END;
--> statement-breakpoint
CREATE TRIGGER closing_periods_no_delete BEFORE DELETE ON closing_periods FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: closing_periods_no_delete'); END;

--> statement-breakpoint
CREATE TRIGGER departments_tree_insert BEFORE INSERT ON departments FOR EACH ROW WHEN EXISTS (WITH RECURSIVE ancestors(id,parent_id,depth) AS (SELECT id,parent_id,1 FROM departments WHERE tenant_id = NEW.tenant_id AND id = NEW.parent_id UNION ALL SELECT d.id,d.parent_id,a.depth+1 FROM departments d JOIN ancestors a ON d.id = a.parent_id WHERE d.tenant_id = NEW.tenant_id AND a.depth <= 10) SELECT 1 FROM ancestors WHERE id = NEW.id) OR COALESCE((WITH RECURSIVE ancestors(id,parent_id,depth) AS (SELECT id,parent_id,1 FROM departments WHERE tenant_id = NEW.tenant_id AND id = NEW.parent_id UNION ALL SELECT d.id,d.parent_id,a.depth+1 FROM departments d JOIN ancestors a ON d.id = a.parent_id WHERE d.tenant_id = NEW.tenant_id AND a.depth <= 10) SELECT max(depth) FROM ancestors),0) + (WITH RECURSIVE descendants(id,depth) AS (SELECT NEW.id,1 UNION ALL SELECT d.id,s.depth+1 FROM departments d JOIN descendants s ON d.parent_id = s.id WHERE d.tenant_id = NEW.tenant_id AND s.depth <= 10) SELECT max(depth) FROM descendants) > 10 OR EXISTS (SELECT 1 FROM departments WHERE tenant_id = NEW.tenant_id AND id = NEW.parent_id AND closed_at IS NOT NULL) OR (NEW.closed_at IS NOT NULL AND EXISTS (SELECT 1 FROM departments WHERE tenant_id = NEW.tenant_id AND parent_id = NEW.id AND closed_at IS NULL)) BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: departments_tree'); END;

--> statement-breakpoint
CREATE TRIGGER departments_tree_update BEFORE UPDATE ON departments FOR EACH ROW WHEN EXISTS (WITH RECURSIVE ancestors(id,parent_id,depth) AS (SELECT id,parent_id,1 FROM departments WHERE tenant_id = NEW.tenant_id AND id = NEW.parent_id UNION ALL SELECT d.id,d.parent_id,a.depth+1 FROM departments d JOIN ancestors a ON d.id = a.parent_id WHERE d.tenant_id = NEW.tenant_id AND a.depth <= 10) SELECT 1 FROM ancestors WHERE id = NEW.id) OR COALESCE((WITH RECURSIVE ancestors(id,parent_id,depth) AS (SELECT id,parent_id,1 FROM departments WHERE tenant_id = NEW.tenant_id AND id = NEW.parent_id UNION ALL SELECT d.id,d.parent_id,a.depth+1 FROM departments d JOIN ancestors a ON d.id = a.parent_id WHERE d.tenant_id = NEW.tenant_id AND a.depth <= 10) SELECT max(depth) FROM ancestors),0) + (WITH RECURSIVE descendants(id,depth) AS (SELECT NEW.id,1 UNION ALL SELECT d.id,s.depth+1 FROM departments d JOIN descendants s ON d.parent_id = s.id WHERE d.tenant_id = NEW.tenant_id AND s.depth <= 10) SELECT max(depth) FROM descendants) > 10 OR EXISTS (SELECT 1 FROM departments WHERE tenant_id = NEW.tenant_id AND id = NEW.parent_id AND closed_at IS NOT NULL) OR (NEW.closed_at IS NOT NULL AND EXISTS (SELECT 1 FROM departments WHERE tenant_id = NEW.tenant_id AND parent_id = NEW.id AND closed_at IS NULL)) BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: departments_tree'); END;
--> statement-breakpoint
CREATE TRIGGER departments_closed BEFORE UPDATE ON departments FOR EACH ROW WHEN OLD.closed_at IS NOT NULL BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: departments_closed'); END;
--> statement-breakpoint
CREATE TRIGGER punch_events_payload BEFORE INSERT ON punch_events FOR EACH ROW WHEN NEW.source = 'correction' AND NOT EXISTS (SELECT 1 FROM request_corrections c WHERE c.tenant_id = NEW.tenant_id AND c.request_id = NEW.request_id AND c.target_id IS NEW.supersedes_id AND c.kind = NEW.kind AND ((NEW.voided = 1 AND c.at IS NULL) OR (NEW.voided = 0 AND c.at = NEW.occurred_at))) BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: punch_events_request_payload'); END;
