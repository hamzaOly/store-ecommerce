ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_details_personal_check" CHECK (
  NOT ("details" ?| ARRAY['email', 'location'])
  AND NOT jsonb_path_exists("details", '$.** ? (@.type() == "string" && (@ like_regex "[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}" || @ like_regex "\\+[0-9]{8,15}"))')
) NOT VALID;

ALTER TABLE "security_events" ADD CONSTRAINT "security_events_details_personal_check" CHECK (
  NOT ("details" ?| ARRAY['email', 'location'])
  AND NOT jsonb_path_exists("details", '$.** ? (@.type() == "string" && (@ like_regex "[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}" || @ like_regex "\\+[0-9]{8,15}"))')
) NOT VALID;
