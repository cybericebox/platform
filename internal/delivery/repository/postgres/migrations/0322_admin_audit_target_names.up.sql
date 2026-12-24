-- The names of the objects an entry acted on, as they were at that moment: a deleted object keeps its name in the
-- journal. No name of a person is stored; those are read from users when the journal is shown.
ALTER TABLE admin_audit_log
    ADD COLUMN target_names jsonb NOT NULL DEFAULT '[]',
    -- The kinds of the objects of the entry, for the filter and its counts.
    ADD COLUMN target_kinds text[] NOT NULL DEFAULT '{}';

UPDATE admin_audit_log a
SET target_kinds = ARRAY(SELECT DISTINCT CASE
                                             WHEN t.key IN ('userID', 'participant') THEN 'user'
                                             WHEN t.key IN ('labID', 'deployID') THEN 'test-lab'
                                             WHEN t.key = 'id' AND a.route LIKE '%/events/:id%' THEN 'event'
                                             WHEN t.key = 'id' AND a.route LIKE '%/exercises/:id%' THEN 'exercise'
                                             WHEN t.key = 'id' AND a.route LIKE '%/groups/:id%' THEN 'group'
                                             ELSE regexp_replace(t.key, 'ID$', '') END
                         FROM (SELECT split_part(token, ':', 1) AS key
                               FROM unnest(string_to_array(a.target, ' ')) AS token
                               WHERE strpos(token, ':') > 0) t
                         WHERE t.key NOT IN ('bulk', 'source'))
WHERE a.target <> '';

-- The exact filters of the journal, in the order of the list.
CREATE INDEX admin_audit_log_permission_idx ON admin_audit_log (permission, created_at DESC, id DESC);
CREATE INDEX admin_audit_log_route_idx ON admin_audit_log (route, created_at DESC, id DESC);
CREATE INDEX admin_audit_log_target_kinds_idx ON admin_audit_log USING gin (target_kinds);
