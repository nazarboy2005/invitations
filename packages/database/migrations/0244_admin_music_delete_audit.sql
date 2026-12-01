-- Allow the audit action required by permanent music deletion.
DO $$
DECLARE definition text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO definition FROM pg_constraint
    WHERE conrelid='admin_audit_log'::regclass AND conname='admin_audit_log_action_check';
  IF definition IS NULL THEN
    RAISE EXCEPTION 'admin_audit_log_action_check constraint is missing';
  END IF;
  IF definition NOT LIKE '%music.delete%' THEN
    ALTER TABLE admin_audit_log DROP CONSTRAINT admin_audit_log_action_check;
    EXECUTE 'ALTER TABLE admin_audit_log ADD CONSTRAINT admin_audit_log_action_check '
      || regexp_replace(definition, '\)$', ' OR action = ''music.delete'')');
  END IF;
END $$;
