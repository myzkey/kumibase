/** Public English explanations. Keep the same codes as problem-messages.ts; never expose exception text. */
export const problemMessagesEn: Record<string, string> = {
  approval_route_unavailable:
    "There are not enough eligible approvers other than the applicant and employee. Ask an administrator to invite and authorize another reviewer before submitting.",
  self_approval: "You cannot approve your own request or attendance. Ask another reviewer.",
  absence_leave_overlap:
    "Full-day absence and annual paid leave overlap on the same date. Check the records before submitting.",
  future_setting_version_not_found: "No setting version exists for that start date. Check the latest history.",
  initial_setting_cancel_not_supported:
    "The initial setting version cannot be cancelled. Use a correction before it takes effect.",
  work_system_not_period_start:
    "Work-system changes and corrections must start on the workplace's first day of a payroll period.",
  work_system_contract_change_requires_new_assignment:
    "If scheduled hours or weekdays change, create a new work system and switch using a future attendance assignment.",
  supported_scope_confirmation_required:
    "This workplace's supported scope is unconfirmed. An HR manager must review the industry, employees and other employment in Settings.",
  unsupported_company_scope:
    "Some conditions are outside the supported scope. Self-service punching and automatic closing cannot be enabled for this workplace.",
  electronic_delivery_evidence_required:
    "Provide evidence of the employee's request for electronic delivery and a printable document format.",
  employee_self_required: "The employee must confirm receipt using an account linked to their employee record.",
  labor_record_in_future: "Record the actual completed delivery or receipt date.",
  advanced_leave_grant_support_pending:
    "Only hire-date-based grants can be configured. Common-date and advanced grants require additional obligation-period assessment.",
  special_clause_review_required:
    "Check the special clause's temporary circumstances, procedure, health measures and timing relative to the first excess. Missing evidence or a later procedure cannot be treated as a valid activation.",
  invalid_special_clause_association:
    "Match the special-clause employee and Article 36 month start to the closing period.",
  automatic_break_deduction_not_supported:
    "Automatic deduction of unrecorded breaks is unavailable. Record actual breaks.",
  calendar_legal_holiday_not_supported:
    "The initial supported scope requires the same statutory holiday weekday each week.",
  special_measure_eligibility_required:
    "The 44-hour weekly special measure is unavailable because eligibility checks are not supported.",
  attendance_timezone_not_supported: "Attendance currently supports workplaces using Japan time.",
  work_system_operational_support_pending:
    "Operational requirements for this work system are still under review. Select fixed working hours.",
  attendance_requires_review:
    "Check missing clock-outs, missing records and overlapping leave. Another reviewer may confirm actual missed breaks with a recorded reason.",
  self_exception_review: "Ask another HR reviewer to confirm exceptions in your own attendance.",
  pending_requests_in_period: "This period has pending requests. Complete the approval decisions before closing.",
  dependent_period_closed: "A later period affected by the correction is closed. Reopen the dependent period first.",
  period_not_finished: "A period that has not finished cannot be closed.",
  period_not_closed: "No confirmed closing version exists. Close the period first.",
  closing_has_no_employees: "No employees are eligible for closing in this workplace and period.",
  closing_manifest_required: "This legacy confirmed result lacks reproducible inputs. Check the migration procedure.",
  overtime_agreement_required: "Register a filed Article 36 agreement covering overtime and statutory holiday work.",
  overtime_before_agreement_filed:
    "Overtime or statutory holiday work predates the Article 36 filing. Individual review is required.",
  agreement_exceeds_law: "The Article 36 agreement exceeds a statutory limit. Check the filed agreement.",
  agreement_filing_in_future: "A future filing date cannot be registered. Register after filing is completed.",
  agreement_period_overlap: "Agreement periods overlap for this workplace.",
  agreement_period_requires_split:
    "The Article 36 month and payroll period start on different days, so automatic closing cannot assess this case.",
  agreement_conditions_required:
    "Configure the Article 36 daily limits, holiday work and covered employees. An evidence reference alone is insufficient for closing.",
  agreement_conditions_review_required:
    "Daily limits, employee coverage or holiday work conditions are breached. Another reviewer must confirm the facts and corrective response.",
  agreement_conditions_closed_period:
    "This agreement covers a closed period. Reopen affected periods before changing the conditions.",
  agreement_special_daily_requires_clause: "A special daily limit requires a filed agreement with a special clause.",
  invalid_agreement_conditions:
    "Check employee coverage, daily limits, holiday days and hours, and the order and overlap of allowed intervals.",
  agreement_daily_figures_requires_review:
    "Daily overtime or calendar-day holiday work cannot be confirmed. Review cross-period work and record consistency individually.",
  agreement_not_filed: "Register conditions for a filed agreement.",
  labor_history_confirmation_required:
    "For recently hired employees, provide evidence confirming no work with previous or concurrent employers. Combined other-employer hours are outside this automatic closing's scope.",
  overtime_history_incomplete: "Previous working-hour history required to assess the limits is incomplete.",
  overtime_history_requires_review: "Previous work periods have unresolved review items.",
  overtime_limit_review_required:
    "An Article 36 limit is breached. A different reviewer must record confirmation of the violation facts.",
  hourly_leave_agreement_required:
    "Register the hourly annual paid leave agreement in the attendance assignment effective on that date.",
  hourly_leave_agreement_history_missing: "Agreement history for previous hourly annual paid leave is missing.",
  hourly_year_change_requires_review:
    "The hourly leave year's starting date changes. Individual history review is required.",
  leave_schedule_history_incomplete: "Previous scheduled-hours history needed to calculate leave is incomplete.",
  leave_grant_below_entitlement: "The grant is below the required statutory entitlement.",
  leave_requires_scheduled_workday: "Annual paid leave can only be taken on a scheduled working day.",
  overlapping_leave_usage: "Annual paid leave usages overlap on the same date.",
  overlapping_absence: "Leave or absence records overlap on the same date. Check the records.",
  hourly_leave_hours_mismatch:
    "Hours equivalent to one day of hourly annual paid leave must round scheduled daily hours up to the next whole hour.",
  hourly_leave_unit_requires_review:
    "Check the agreed hourly leave increment and register it in the attendance assignment.",
  hourly_leave_unit_mismatch: "Request hourly annual paid leave in the increments specified by the agreement.",
  hourly_leave_unit_exceeds_schedule:
    "The hourly leave increment cannot exceed actual scheduled working hours per day.",
  hourly_unit_unconfirmed:
    "The hourly leave increment is unconfirmed. Check the applicable agreement and history before calculation.",
  partial_absence_schedule_requires_review:
    "Hourly absence requires a confirmed schedule and cannot be processed automatically for this work system.",
  absence_requires_scheduled_workday:
    "Hourly absence cannot be registered on a non-working day. Check the date and company calendar.",
  hourly_leave_average_requires_review:
    "Hourly leave for varying daily schedules requires average-hour eligibility review and is currently outside the supported scope.",
  agreement_detail_review_required:
    "Compare actual work with the agreement's daily overtime limit, holiday workdays and hours, then provide an evidence reference.",
  invalid_absence_period: "Specify an absence of no more than 366 days within the employment period.",
  worker_register_incomplete:
    "Required statutory employee-register fields are missing. Check personal information and employment terms.",
  weekly_contract_schedule_mismatch: "Contractual weekly hours do not match the work schedule.",
  weekly_workdays_schedule_mismatch: "Scheduled working days per week do not match the work schedule.",
  leave_qualification_hours_required: "Enter contractual weekly hours to assess proportionate leave eligibility.",
  legal_holiday_transfer_requires_workflow:
    "Individual statutory holiday transfers are unavailable because the required transfer workflow is not supported.",
  mail_not_configured: "Email sending is not configured. Contact an administrator.",
  invalid_request: "Check the format of the information you entered.",
  invalid_json: "Check the JSON format.",
  forbidden_origin: "Requests from this origin are not allowed.",
  internal_error: "Could not complete the operation. Please try again later.",
  route_not_found: "The requested API was not found.",
  authentication_error: "Authentication could not be completed. Check your details.",
  rate_limited: "Too many requests. Please try again later.",
  invalid_setup_token: "The setup token is incorrect.",
  setup_completed: "Initial setup is already complete.",
  invalid_invitation: "The invitation link is invalid or has expired.",
  account_exists: "An account already exists. Sign in before accepting the invitation.",
  weak_password: "Use a password with at least 12 characters.",
  password_too_long: "Passwords must contain no more than 128 characters.",
  invalid_email: "Check your email address.",
  INVALID_EMAIL_OR_PASSWORD: "The email address or password is incorrect.",
  http_401: "The email address or password is incorrect.",
  invalid_employee_code: "Employee codes must be 1–32 letters, digits, periods, underscores or hyphens.",
  invalid_date: "Check the date.",
  invalid_name_kana: "Enter the reading in full-width katakana.",
  name_required: "Enter a name.",
  stale_version: "Another operation updated this item. Reload the latest information before saving.",
  conflict: "This conflicts with existing data or a concurrent operation. Check the latest information.",
  forbidden: "You do not have permission to perform this action.",
  unauthenticated: "Please sign in again.",
  payload_too_large: "The request is too large.",
  self_employment_change: "Ask another staff member to configure your own employment terms.",
  employee_link_required: "This account is not linked to an employee.",
  attendance_not_configured: "Configure employment terms and the attendance assignment.",
  employment_not_configured: "Configure employment terms first.",
  employment_not_effective:
    "No employment terms apply on that date. Check the employee's employment terms and effective date in the employee register.",
  workplace_not_configured:
    "The workplace referenced by the employment terms is missing. Check the workplace and employment terms.",
  work_system_not_configured: "The assigned work system is missing. Check the work system and attendance assignment.",
  calendar_not_effective:
    "No work rules or holiday calendar apply on that date. Check the workplace settings and effective dates.",
  work_rule_not_configured: "Configure the workplace's work rules first.",
  calendar_not_configured: "Configure the workplace's work rules and holiday calendar.",
  attendance_not_effective: "No attendance settings apply on that date.",
  work_rule_not_effective: "No work rules apply on that date.",
  work_system_not_effective: "No work system applies on that date.",
  outside_employment: "Punches cannot be recorded before employment begins or after it ends.",
  employee_not_active_in_period: "This payroll period falls outside the employment period.",
  period_closed: "This payroll period is closed. Ask HR about corrections.",
  punch_requires_correction_request:
    "The direct punch window has passed. Check the punch history and request any correction through HR.",
  punch_in_future: "Check the punch timestamp.",
  idempotency_key_reused: "This does not match the previous punch request. Check the punch history.",
  personnel_encryption_unavailable:
    "Saving and viewing personal information is disabled. Ask the server administrator to configure it.",
  personnel_record_anonymized: "An anonymized register cannot be changed.",
  revision_must_be_future: "The change must take effect tomorrow or later.",
  work_rule_not_period_start: "Work rules must start on the first day of a payroll period.",
  assignment_not_period_start: "Attendance assignment changes must start on the first day of a payroll period.",
  assignment_not_settlement_start: "Flex changes must start on the first day of a settlement period.",
  employment_must_start_at_hire: "Initial employment terms must start on the hire date.",
  assignment_must_start_at_hire: "The initial attendance assignment must start on the hire date.",
  leave_grant_class_mismatch: "Match the proportionate grant category to the scheduled working days per week.",
  invalid_leave_grant_month_day: "Check the leave reference date. February 29 is not supported.",
  shift_period_already_started:
    "A shift in a variable period that has already begun cannot be changed. Select the next period.",
  shift_requires_monthly_variable: "Shifts can be configured for a one-month variable work system.",
  shift_already_superseded: "This shift has been replaced. Check the latest shift.",
  workplace_change_requires_split: "Calculations spanning workplaces are unsupported. Check the period and settings.",
  work_rule_change_requires_split: "Aggregation rules change during this payroll period. Check the settings.",
  work_system_change_requires_split: "The work system changes during this payroll period. Check the settings.",
  timezone_transition_not_supported:
    "Payroll periods spanning time-zone offset changes, such as daylight saving, are unsupported.",
  holiday_data_unavailable: "Public-holiday data for this year is unavailable. Ask an administrator to update it.",
  employment_workplace_change_not_supported: "Changing the workplace after setup is not yet supported.",
  work_system_kind_change_not_supported: "Changing the type of an existing work system is not supported.",
  work_rule_boundary_change_not_supported:
    "The closing day, week-start day and automatic-break setting cannot be changed after initial setup.",
  leave_day_schedule_required:
    "Scheduled daily hours needed to calculate full-day leave are missing. Check the settings.",
  invalid_time_zone: "Check the time zone.",
  department_not_found: "Department not found. Reload the latest list.",
  employee_not_found: "Employee not found.",
  workplace_not_found: "Workplace not found.",
  work_system_not_found: "Work system not found.",
  unsupported_calculation_period: "This period is outside the supported calculation range.",
  invalid_punch_range: "Select no more than 40 days for the punch list.",
  invalid_schedule_start: "Check the start time.",
  invalid_schedule_end: "The end time must be after the start and within 24 hours.",
  invalid_schedule_break: "Break duration must be shorter than the total shift span.",
  too_many_holiday_weekdays: "There can be no more than six scheduled days off per week.",
};
