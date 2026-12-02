-- CHECK は行単位、追記・履歴の順序など行をまたぐ条件はトリガーで守る。
CREATE FUNCTION kumibase_employment_terms_no_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint employment_terms_append_only' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER employment_terms_no_update BEFORE UPDATE ON employment_terms FOR EACH ROW EXECUTE FUNCTION kumibase_employment_terms_no_update();
--> statement-breakpoint
CREATE FUNCTION kumibase_employment_terms_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint employment_terms_append_only' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER employment_terms_no_delete BEFORE DELETE ON employment_terms FOR EACH ROW EXECUTE FUNCTION kumibase_employment_terms_no_delete();
--> statement-breakpoint
CREATE FUNCTION kumibase_attendance_assignments_no_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint attendance_assignments_append_only' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER attendance_assignments_no_update BEFORE UPDATE ON attendance_assignments FOR EACH ROW EXECUTE FUNCTION kumibase_attendance_assignments_no_update();
--> statement-breakpoint
CREATE FUNCTION kumibase_attendance_assignments_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint attendance_assignments_append_only' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER attendance_assignments_no_delete BEFORE DELETE ON attendance_assignments FOR EACH ROW EXECUTE FUNCTION kumibase_attendance_assignments_no_delete();
--> statement-breakpoint
CREATE FUNCTION kumibase_work_system_versions_no_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint work_system_versions_append_only' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER work_system_versions_no_update BEFORE UPDATE ON work_system_versions FOR EACH ROW EXECUTE FUNCTION kumibase_work_system_versions_no_update();
--> statement-breakpoint
CREATE FUNCTION kumibase_work_system_versions_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint work_system_versions_append_only' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER work_system_versions_no_delete BEFORE DELETE ON work_system_versions FOR EACH ROW EXECUTE FUNCTION kumibase_work_system_versions_no_delete();
--> statement-breakpoint
CREATE FUNCTION kumibase_work_rules_no_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint work_rules_append_only' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER work_rules_no_update BEFORE UPDATE ON work_rules FOR EACH ROW EXECUTE FUNCTION kumibase_work_rules_no_update();
--> statement-breakpoint
CREATE FUNCTION kumibase_work_rules_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint work_rules_append_only' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER work_rules_no_delete BEFORE DELETE ON work_rules FOR EACH ROW EXECUTE FUNCTION kumibase_work_rules_no_delete();
--> statement-breakpoint
CREATE FUNCTION kumibase_holiday_calendars_no_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint holiday_calendars_append_only' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER holiday_calendars_no_update BEFORE UPDATE ON holiday_calendars FOR EACH ROW EXECUTE FUNCTION kumibase_holiday_calendars_no_update();
--> statement-breakpoint
CREATE FUNCTION kumibase_holiday_calendars_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint holiday_calendars_append_only' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER holiday_calendars_no_delete BEFORE DELETE ON holiday_calendars FOR EACH ROW EXECUTE FUNCTION kumibase_holiday_calendars_no_delete();
--> statement-breakpoint
CREATE FUNCTION kumibase_request_corrections_no_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint request_corrections_append_only' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER request_corrections_no_update BEFORE UPDATE ON request_corrections FOR EACH ROW EXECUTE FUNCTION kumibase_request_corrections_no_update();
--> statement-breakpoint
CREATE FUNCTION kumibase_request_corrections_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint request_corrections_append_only' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER request_corrections_no_delete BEFORE DELETE ON request_corrections FOR EACH ROW EXECUTE FUNCTION kumibase_request_corrections_no_delete();
--> statement-breakpoint
CREATE FUNCTION kumibase_request_decisions_no_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint request_decisions_append_only' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER request_decisions_no_update BEFORE UPDATE ON request_decisions FOR EACH ROW EXECUTE FUNCTION kumibase_request_decisions_no_update();
--> statement-breakpoint
CREATE FUNCTION kumibase_request_decisions_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint request_decisions_append_only' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER request_decisions_no_delete BEFORE DELETE ON request_decisions FOR EACH ROW EXECUTE FUNCTION kumibase_request_decisions_no_delete();
--> statement-breakpoint
CREATE FUNCTION kumibase_leave_grants_no_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint leave_grants_append_only' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER leave_grants_no_update BEFORE UPDATE ON leave_grants FOR EACH ROW EXECUTE FUNCTION kumibase_leave_grants_no_update();
--> statement-breakpoint
CREATE FUNCTION kumibase_leave_grants_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint leave_grants_append_only' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER leave_grants_no_delete BEFORE DELETE ON leave_grants FOR EACH ROW EXECUTE FUNCTION kumibase_leave_grants_no_delete();
--> statement-breakpoint
CREATE FUNCTION kumibase_closing_events_no_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint closing_events_append_only' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER closing_events_no_update BEFORE UPDATE ON closing_events FOR EACH ROW EXECUTE FUNCTION kumibase_closing_events_no_update();
--> statement-breakpoint
CREATE FUNCTION kumibase_closing_events_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint closing_events_append_only' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER closing_events_no_delete BEFORE DELETE ON closing_events FOR EACH ROW EXECUTE FUNCTION kumibase_closing_events_no_delete();
--> statement-breakpoint
CREATE FUNCTION kumibase_closing_results_no_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint closing_results_append_only' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER closing_results_no_update BEFORE UPDATE ON closing_results FOR EACH ROW EXECUTE FUNCTION kumibase_closing_results_no_update();
--> statement-breakpoint
CREATE FUNCTION kumibase_closing_results_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint closing_results_append_only' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER closing_results_no_delete BEFORE DELETE ON closing_results FOR EACH ROW EXECUTE FUNCTION kumibase_closing_results_no_delete();
--> statement-breakpoint
CREATE FUNCTION kumibase_employment_terms_ordered() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (EXISTS (SELECT 1 FROM employment_terms WHERE tenant_id = NEW.tenant_id AND employee_id = NEW.employee_id AND effective_from >= NEW.effective_from) OR (SELECT count(*) FROM employment_terms WHERE tenant_id = NEW.tenant_id AND employee_id = NEW.employee_id) >= 1000) THEN RAISE EXCEPTION 'check constraint employment_terms_history_order' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER employment_terms_ordered BEFORE INSERT ON employment_terms FOR EACH ROW EXECUTE FUNCTION kumibase_employment_terms_ordered();
--> statement-breakpoint
CREATE FUNCTION kumibase_attendance_assignments_ordered() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (EXISTS (SELECT 1 FROM attendance_assignments WHERE tenant_id = NEW.tenant_id AND employee_id = NEW.employee_id AND effective_from >= NEW.effective_from) OR (SELECT count(*) FROM attendance_assignments WHERE tenant_id = NEW.tenant_id AND employee_id = NEW.employee_id) >= 1000) THEN RAISE EXCEPTION 'check constraint attendance_assignments_history_order' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER attendance_assignments_ordered BEFORE INSERT ON attendance_assignments FOR EACH ROW EXECUTE FUNCTION kumibase_attendance_assignments_ordered();
--> statement-breakpoint
CREATE FUNCTION kumibase_work_system_versions_ordered() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (EXISTS (SELECT 1 FROM work_system_versions WHERE tenant_id = NEW.tenant_id AND work_system_id = NEW.work_system_id AND effective_from >= NEW.effective_from) OR (SELECT count(*) FROM work_system_versions WHERE tenant_id = NEW.tenant_id AND work_system_id = NEW.work_system_id) >= 1000) THEN RAISE EXCEPTION 'check constraint work_system_versions_history_order' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER work_system_versions_ordered BEFORE INSERT ON work_system_versions FOR EACH ROW EXECUTE FUNCTION kumibase_work_system_versions_ordered();
--> statement-breakpoint
CREATE FUNCTION kumibase_work_rules_ordered() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (EXISTS (SELECT 1 FROM work_rules WHERE tenant_id = NEW.tenant_id AND workplace_id = NEW.workplace_id AND effective_from >= NEW.effective_from) OR (SELECT count(*) FROM work_rules WHERE tenant_id = NEW.tenant_id AND workplace_id = NEW.workplace_id) >= 1000) THEN RAISE EXCEPTION 'check constraint work_rules_history_order' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER work_rules_ordered BEFORE INSERT ON work_rules FOR EACH ROW EXECUTE FUNCTION kumibase_work_rules_ordered();
--> statement-breakpoint
CREATE FUNCTION kumibase_holiday_calendars_ordered() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (EXISTS (SELECT 1 FROM holiday_calendars WHERE tenant_id = NEW.tenant_id AND workplace_id = NEW.workplace_id AND effective_from >= NEW.effective_from) OR (SELECT count(*) FROM holiday_calendars WHERE tenant_id = NEW.tenant_id AND workplace_id = NEW.workplace_id) >= 1000) THEN RAISE EXCEPTION 'check constraint holiday_calendars_history_order' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER holiday_calendars_ordered BEFORE INSERT ON holiday_calendars FOR EACH ROW EXECUTE FUNCTION kumibase_holiday_calendars_ordered();
--> statement-breakpoint
CREATE FUNCTION kumibase_employment_terms_hire() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (NOT EXISTS (SELECT 1 FROM employment_terms WHERE tenant_id = NEW.tenant_id AND employee_id = NEW.employee_id) AND NOT EXISTS (SELECT 1 FROM employees WHERE tenant_id = NEW.tenant_id AND id = NEW.employee_id AND hire_date = NEW.effective_from)) THEN RAISE EXCEPTION 'check constraint employment_terms_start_at_hire' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER employment_terms_hire BEFORE INSERT ON employment_terms FOR EACH ROW EXECUTE FUNCTION kumibase_employment_terms_hire();
--> statement-breakpoint
CREATE FUNCTION kumibase_work_rules_period_start() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (CAST(substr(NEW.effective_from,9,2) AS INTEGER) <> CASE WHEN COALESCE((SELECT closing_day FROM work_rules WHERE tenant_id = NEW.tenant_id AND workplace_id = NEW.workplace_id ORDER BY effective_from DESC LIMIT 1), NEW.closing_day) = 0 THEN 1 ELSE COALESCE((SELECT closing_day FROM work_rules WHERE tenant_id = NEW.tenant_id AND workplace_id = NEW.workplace_id ORDER BY effective_from DESC LIMIT 1), NEW.closing_day) + 1 END) THEN RAISE EXCEPTION 'check constraint work_rules_period_start' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER work_rules_period_start BEFORE INSERT ON work_rules FOR EACH ROW EXECUTE FUNCTION kumibase_work_rules_period_start();
--> statement-breakpoint
CREATE FUNCTION kumibase_closing_events_ordered() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (NEW.seq <> (SELECT count(*) + 1 FROM closing_events WHERE tenant_id = NEW.tenant_id AND closing_period_id = NEW.closing_period_id)) THEN RAISE EXCEPTION 'check constraint closing_events_sequence' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER closing_events_ordered BEFORE INSERT ON closing_events FOR EACH ROW EXECUTE FUNCTION kumibase_closing_events_ordered();
--> statement-breakpoint
CREATE FUNCTION kumibase_request_decisions_valid() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (NOT EXISTS (SELECT 1 FROM requests WHERE tenant_id = NEW.tenant_id AND id = NEW.request_id AND requested_by <> NEW.decided_by AND required_steps >= NEW.step) OR NEW.step <> (SELECT count(*) + 1 FROM request_decisions WHERE tenant_id = NEW.tenant_id AND request_id = NEW.request_id) OR EXISTS (SELECT 1 FROM request_decisions WHERE tenant_id = NEW.tenant_id AND request_id = NEW.request_id AND decision = 'reject')) THEN RAISE EXCEPTION 'check constraint request_decisions_valid' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER request_decisions_valid BEFORE INSERT ON request_decisions FOR EACH ROW EXECUTE FUNCTION kumibase_request_decisions_valid();
--> statement-breakpoint
CREATE FUNCTION kumibase_request_corrections_valid() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (NOT EXISTS (SELECT 1 FROM requests WHERE tenant_id = NEW.tenant_id AND id = NEW.request_id AND type = 'punch_correction') OR NEW.seq <> (SELECT count(*) + 1 FROM request_corrections WHERE tenant_id = NEW.tenant_id AND request_id = NEW.request_id)) THEN RAISE EXCEPTION 'check constraint request_corrections_valid' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER request_corrections_valid BEFORE INSERT ON request_corrections FOR EACH ROW EXECUTE FUNCTION kumibase_request_corrections_valid();
--> statement-breakpoint
CREATE FUNCTION kumibase_punch_events_approved() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (NEW.source = 'correction' AND NOT EXISTS (SELECT 1 FROM requests WHERE tenant_id = NEW.tenant_id AND id = NEW.request_id AND employee_id = NEW.employee_id AND type = 'punch_correction' AND status = 'approved')) THEN RAISE EXCEPTION 'check constraint punch_events_approved_request' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER punch_events_approved BEFORE INSERT ON punch_events FOR EACH ROW EXECUTE FUNCTION kumibase_punch_events_approved();
--> statement-breakpoint
CREATE FUNCTION kumibase_punch_events_target() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (NEW.supersedes_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM punch_events WHERE tenant_id = NEW.tenant_id AND id = NEW.supersedes_id AND employee_id = NEW.employee_id AND voided = 0)) THEN RAISE EXCEPTION 'check constraint punch_events_target' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER punch_events_target BEFORE INSERT ON punch_events FOR EACH ROW EXECUTE FUNCTION kumibase_punch_events_target();
--> statement-breakpoint
CREATE FUNCTION kumibase_leave_usages_approved() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (NEW.origin = 'request' AND NOT EXISTS (SELECT 1 FROM requests WHERE tenant_id = NEW.tenant_id AND id = NEW.request_id AND employee_id = NEW.employee_id AND type = 'leave' AND status = 'approved' AND date = NEW.date AND leave_unit = NEW.unit AND leave_hours IS NOT DISTINCT FROM NEW.hours)) THEN RAISE EXCEPTION 'check constraint leave_usages_approved_request' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER leave_usages_approved BEFORE INSERT ON leave_usages FOR EACH ROW EXECUTE FUNCTION kumibase_leave_usages_approved();
--> statement-breakpoint
CREATE FUNCTION kumibase_personnel_anonymized() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (OLD.anonymized_at IS NOT NULL) THEN RAISE EXCEPTION 'check constraint personnel_anonymized' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER personnel_anonymized BEFORE UPDATE ON employee_personnel FOR EACH ROW EXECUTE FUNCTION kumibase_personnel_anonymized();
--> statement-breakpoint
CREATE FUNCTION kumibase_agreements36_filed() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (OLD.filed_on IS NOT NULL) THEN RAISE EXCEPTION 'check constraint agreements36_filed' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER agreements36_filed BEFORE UPDATE ON agreements36 FOR EACH ROW EXECUTE FUNCTION kumibase_agreements36_filed();
--> statement-breakpoint
CREATE FUNCTION kumibase_requests_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (OLD.status <> 'pending' OR NEW."id" IS DISTINCT FROM OLD."id" OR NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."employee_id" IS DISTINCT FROM OLD."employee_id" OR NEW."requested_by" IS DISTINCT FROM OLD."requested_by" OR NEW."type" IS DISTINCT FROM OLD."type" OR NEW."date" IS DISTINCT FROM OLD."date" OR NEW."leave_unit" IS DISTINCT FROM OLD."leave_unit" OR NEW."leave_hours" IS DISTINCT FROM OLD."leave_hours" OR NEW."reason" IS DISTINCT FROM OLD."reason" OR NEW."required_steps" IS DISTINCT FROM OLD."required_steps" OR NEW."created_at" IS DISTINCT FROM OLD."created_at") THEN RAISE EXCEPTION 'check constraint requests_immutable' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER requests_immutable BEFORE UPDATE ON requests FOR EACH ROW EXECUTE FUNCTION kumibase_requests_immutable();
--> statement-breakpoint
CREATE FUNCTION kumibase_shift_assignments_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (OLD.superseded_by IS NOT NULL OR NEW.superseded_by IS NULL OR NEW."id" IS DISTINCT FROM OLD."id" OR NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."employee_id" IS DISTINCT FROM OLD."employee_id" OR NEW."date" IS DISTINCT FROM OLD."date" OR NEW."start" IS DISTINCT FROM OLD."start" OR NEW."end" IS DISTINCT FROM OLD."end" OR NEW."break_seconds" IS DISTINCT FROM OLD."break_seconds" OR NEW."created_at" IS DISTINCT FROM OLD."created_at") THEN RAISE EXCEPTION 'check constraint shift_assignments_immutable' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER shift_assignments_immutable BEFORE UPDATE ON shift_assignments FOR EACH ROW EXECUTE FUNCTION kumibase_shift_assignments_immutable();
--> statement-breakpoint
CREATE FUNCTION kumibase_leave_usages_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (OLD.cancelled_at IS NOT NULL OR NEW.cancelled_at IS NULL OR NEW."id" IS DISTINCT FROM OLD."id" OR NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."employee_id" IS DISTINCT FROM OLD."employee_id" OR NEW."date" IS DISTINCT FROM OLD."date" OR NEW."unit" IS DISTINCT FROM OLD."unit" OR NEW."hours" IS DISTINCT FROM OLD."hours" OR NEW."origin" IS DISTINCT FROM OLD."origin" OR NEW."request_id" IS DISTINCT FROM OLD."request_id" OR NEW."created_at" IS DISTINCT FROM OLD."created_at") THEN RAISE EXCEPTION 'check constraint leave_usages_immutable' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER leave_usages_immutable BEFORE UPDATE ON leave_usages FOR EACH ROW EXECUTE FUNCTION kumibase_leave_usages_immutable();
--> statement-breakpoint
CREATE FUNCTION kumibase_agreement36_findings_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (OLD.notified_at IS NOT NULL OR NEW.notified_at IS NULL OR NEW."id" IS DISTINCT FROM OLD."id" OR NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."agreement_id" IS DISTINCT FROM OLD."agreement_id" OR NEW."employee_id" IS DISTINCT FROM OLD."employee_id" OR NEW."period_start" IS DISTINCT FROM OLD."period_start" OR NEW."code" IS DISTINCT FROM OLD."code" OR NEW."severity" IS DISTINCT FROM OLD."severity" OR NEW."detected_at" IS DISTINCT FROM OLD."detected_at") THEN RAISE EXCEPTION 'check constraint agreement36_findings_immutable' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER agreement36_findings_immutable BEFORE UPDATE ON agreement36_findings FOR EACH ROW EXECUTE FUNCTION kumibase_agreement36_findings_immutable();
--> statement-breakpoint
CREATE FUNCTION kumibase_punch_events_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (NEW."id" IS DISTINCT FROM OLD."id" OR NEW."tenant_id" IS DISTINCT FROM OLD."tenant_id" OR NEW."employee_id" IS DISTINCT FROM OLD."employee_id" OR NEW."kind" IS DISTINCT FROM OLD."kind" OR NEW."occurred_at" IS DISTINCT FROM OLD."occurred_at" OR NEW."recorded_at" IS DISTINCT FROM OLD."recorded_at" OR NEW."source" IS DISTINCT FROM OLD."source" OR NEW."supersedes_id" IS DISTINCT FROM OLD."supersedes_id" OR NEW."voided" IS DISTINCT FROM OLD."voided" OR NEW."request_id" IS DISTINCT FROM OLD."request_id" OR (NEW.ip IS NOT NULL AND NEW.ip IS DISTINCT FROM OLD.ip) OR (NEW.user_agent IS NOT NULL AND NEW.user_agent IS DISTINCT FROM OLD.user_agent) OR (NEW.lat IS NOT NULL AND NEW.lat IS DISTINCT FROM OLD.lat) OR (NEW.lng IS NOT NULL AND NEW.lng IS DISTINCT FROM OLD.lng)) THEN RAISE EXCEPTION 'check constraint punch_events_append_only' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER punch_events_immutable BEFORE UPDATE ON punch_events FOR EACH ROW EXECUTE FUNCTION kumibase_punch_events_immutable();
--> statement-breakpoint
CREATE FUNCTION kumibase_punch_events_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint punch_events_no_delete' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER punch_events_no_delete BEFORE DELETE ON punch_events FOR EACH ROW EXECUTE FUNCTION kumibase_punch_events_no_delete();
--> statement-breakpoint
CREATE FUNCTION kumibase_shift_assignments_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint shift_assignments_no_delete' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER shift_assignments_no_delete BEFORE DELETE ON shift_assignments FOR EACH ROW EXECUTE FUNCTION kumibase_shift_assignments_no_delete();
--> statement-breakpoint
CREATE FUNCTION kumibase_leave_usages_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint leave_usages_no_delete' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER leave_usages_no_delete BEFORE DELETE ON leave_usages FOR EACH ROW EXECUTE FUNCTION kumibase_leave_usages_no_delete();
--> statement-breakpoint
CREATE FUNCTION kumibase_agreement36_findings_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint agreement36_findings_no_delete' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER agreement36_findings_no_delete BEFORE DELETE ON agreement36_findings FOR EACH ROW EXECUTE FUNCTION kumibase_agreement36_findings_no_delete();
--> statement-breakpoint
CREATE FUNCTION kumibase_agreements36_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint agreements36_no_delete' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER agreements36_no_delete BEFORE DELETE ON agreements36 FOR EACH ROW EXECUTE FUNCTION kumibase_agreements36_no_delete();
--> statement-breakpoint
CREATE FUNCTION kumibase_employee_personnel_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint employee_personnel_no_delete' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER employee_personnel_no_delete BEFORE DELETE ON employee_personnel FOR EACH ROW EXECUTE FUNCTION kumibase_employee_personnel_no_delete();
--> statement-breakpoint
CREATE FUNCTION kumibase_employment_histories_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint employment_histories_no_delete' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER employment_histories_no_delete BEFORE DELETE ON employment_histories FOR EACH ROW EXECUTE FUNCTION kumibase_employment_histories_no_delete();
--> statement-breakpoint
CREATE FUNCTION kumibase_attendance_assignment_histories_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint attendance_assignment_histories_no_delete' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER attendance_assignment_histories_no_delete BEFORE DELETE ON attendance_assignment_histories FOR EACH ROW EXECUTE FUNCTION kumibase_attendance_assignment_histories_no_delete();
--> statement-breakpoint
CREATE FUNCTION kumibase_work_rule_histories_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint work_rule_histories_no_delete' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER work_rule_histories_no_delete BEFORE DELETE ON work_rule_histories FOR EACH ROW EXECUTE FUNCTION kumibase_work_rule_histories_no_delete();
--> statement-breakpoint
CREATE FUNCTION kumibase_holiday_calendar_histories_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint holiday_calendar_histories_no_delete' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER holiday_calendar_histories_no_delete BEFORE DELETE ON holiday_calendar_histories FOR EACH ROW EXECUTE FUNCTION kumibase_holiday_calendar_histories_no_delete();
--> statement-breakpoint
CREATE FUNCTION kumibase_work_systems_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint work_systems_no_delete' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER work_systems_no_delete BEFORE DELETE ON work_systems FOR EACH ROW EXECUTE FUNCTION kumibase_work_systems_no_delete();
--> statement-breakpoint
CREATE FUNCTION kumibase_closing_periods_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (TRUE) THEN RAISE EXCEPTION 'check constraint closing_periods_no_delete' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER closing_periods_no_delete BEFORE DELETE ON closing_periods FOR EACH ROW EXECUTE FUNCTION kumibase_closing_periods_no_delete();
--> statement-breakpoint
-- 新しいテナントの表も RLS を有効・強制にする(ADR-0004)。
ALTER TABLE workplaces ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE workplaces FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON workplaces USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE departments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE departments FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON departments USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE employee_personnel ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE employee_personnel FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON employee_personnel USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE employment_histories ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE employment_histories FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON employment_histories USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE employment_terms ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE employment_terms FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON employment_terms USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE attendance_assignment_histories ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE attendance_assignment_histories FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON attendance_assignment_histories USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE attendance_assignments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE attendance_assignments FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON attendance_assignments USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE work_systems ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE work_systems FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON work_systems USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE work_system_versions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE work_system_versions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON work_system_versions USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE work_rule_histories ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE work_rule_histories FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON work_rule_histories USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE work_rules ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE work_rules FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON work_rules USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE holiday_calendar_histories ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE holiday_calendar_histories FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON holiday_calendar_histories USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE holiday_calendars ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE holiday_calendars FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON holiday_calendars USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE calendar_overrides ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE calendar_overrides FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON calendar_overrides USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE shift_assignments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE shift_assignments FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON shift_assignments USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE requests ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE requests FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON requests USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE request_corrections ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE request_corrections FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON request_corrections USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE request_decisions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE request_decisions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON request_decisions USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE punch_events ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE punch_events FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON punch_events USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE leave_grants ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE leave_grants FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON leave_grants USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE leave_usages ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE leave_usages FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON leave_usages USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE closing_periods ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE closing_periods FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON closing_periods USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE closing_events ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE closing_events FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON closing_events USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE closing_results ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE closing_results FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON closing_results USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE agreements36 ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE agreements36 FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON agreements36 USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
ALTER TABLE agreement36_findings ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE agreement36_findings FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON agreement36_findings USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));

--> statement-breakpoint
CREATE FUNCTION kumibase_departments_tree() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- テナント内の木の変更を直列化し、別の部署を動かす同時操作で循環が生じるのも防ぐ。
  PERFORM 1 FROM tenants WHERE id = NEW.tenant_id FOR UPDATE;
  IF (EXISTS (WITH RECURSIVE ancestors(id,parent_id,depth) AS (SELECT id,parent_id,1 FROM departments WHERE tenant_id = NEW.tenant_id AND id = NEW.parent_id UNION ALL SELECT d.id,d.parent_id,a.depth+1 FROM departments d JOIN ancestors a ON d.id = a.parent_id WHERE d.tenant_id = NEW.tenant_id AND a.depth <= 10) SELECT 1 FROM ancestors WHERE id = NEW.id) OR COALESCE((WITH RECURSIVE ancestors(id,parent_id,depth) AS (SELECT id,parent_id,1 FROM departments WHERE tenant_id = NEW.tenant_id AND id = NEW.parent_id UNION ALL SELECT d.id,d.parent_id,a.depth+1 FROM departments d JOIN ancestors a ON d.id = a.parent_id WHERE d.tenant_id = NEW.tenant_id AND a.depth <= 10) SELECT max(depth) FROM ancestors),0) + (WITH RECURSIVE descendants(id,depth) AS (SELECT NEW.id,1 UNION ALL SELECT d.id,s.depth+1 FROM departments d JOIN descendants s ON d.parent_id = s.id WHERE d.tenant_id = NEW.tenant_id AND s.depth <= 10) SELECT max(depth) FROM descendants) > 10 OR EXISTS (SELECT 1 FROM departments WHERE tenant_id = NEW.tenant_id AND id = NEW.parent_id AND closed_at IS NOT NULL) OR (NEW.closed_at IS NOT NULL AND EXISTS (SELECT 1 FROM departments WHERE tenant_id = NEW.tenant_id AND parent_id = NEW.id AND closed_at IS NULL))) THEN RAISE EXCEPTION 'check constraint departments_tree' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER departments_tree BEFORE INSERT OR UPDATE ON departments FOR EACH ROW EXECUTE FUNCTION kumibase_departments_tree();
--> statement-breakpoint
CREATE FUNCTION kumibase_departments_closed() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.closed_at IS NOT NULL THEN RAISE EXCEPTION 'check constraint departments_closed' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER departments_closed BEFORE UPDATE ON departments FOR EACH ROW EXECUTE FUNCTION kumibase_departments_closed();
--> statement-breakpoint
CREATE FUNCTION kumibase_punch_events_payload() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (NEW.source = 'correction' AND NOT EXISTS (SELECT 1 FROM request_corrections c WHERE c.tenant_id = NEW.tenant_id AND c.request_id = NEW.request_id AND c.target_id IS NOT DISTINCT FROM NEW.supersedes_id AND c.kind = NEW.kind AND ((NEW.voided = 1 AND c.at IS NULL) OR (NEW.voided = 0 AND c.at = NEW.occurred_at)))) THEN RAISE EXCEPTION 'check constraint punch_events_request_payload' USING ERRCODE = '23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER punch_events_payload BEFORE INSERT ON punch_events FOR EACH ROW EXECUTE FUNCTION kumibase_punch_events_payload();
