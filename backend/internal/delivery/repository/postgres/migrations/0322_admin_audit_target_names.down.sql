DROP INDEX admin_audit_log_permission_idx;
DROP INDEX admin_audit_log_route_idx;
ALTER TABLE admin_audit_log
    DROP COLUMN target_names,
    DROP COLUMN target_kinds;
