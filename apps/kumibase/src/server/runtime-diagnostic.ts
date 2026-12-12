export type RuntimeDiagnostic = {
  event:
    | "http_exception"
    | "response_contract_mismatch"
    | "authentication_diagnostic"
    | "audit_sealing_failed"
    | "audit_verification_failed"
    | "audit_archive_failed"
    | "audit_alert_delivery_failed"
    | "audit_attention_required";
  level: "warn" | "error";
  correlationId?: string;
  error?: unknown;
};
export type RuntimeDiagnosticReporter = (diagnostic: RuntimeDiagnostic) => void;
