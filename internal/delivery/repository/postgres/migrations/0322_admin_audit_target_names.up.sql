-- The names of the objects an entry acted on, as they were at that moment: a deleted object keeps its name in the
-- journal. No name of a person is stored; those are read from users when the journal is shown.
ALTER TABLE admin_audit_log
    ADD COLUMN target_names jsonb NOT NULL DEFAULT '[]',
    -- The kinds of the objects of the entry, for the filter and its counts.
    ADD COLUMN target_kinds text[] NOT NULL DEFAULT '{}';

UPDATE admin_audit_log a
SET target_kinds = ARRAY(SELECT DISTINCT CASE
    -- A bare "id" means what the route segment in front of it says.
    WHEN t.key IN ('id', 'templateID') THEN coalesce(
        CASE substring(a.route FROM '([^/]+)/:' || t.key || '(?:/|$)')
            WHEN 'events' THEN 'event'
            WHEN 'exercises' THEN 'exercise'
            WHEN 'groups' THEN 'group'
            WHEN 'email' THEN 'email-template'
            WHEN 'inapp' THEN 'inapp-template'
            WHEN 'in-app' THEN 'inapp-template'
            WHEN 'custom' THEN 'saved-template'
            WHEN 'block-presets' THEN 'block-preset'
            WHEN 'passkeys' THEN 'passkey'
            WHEN 'sessions' THEN 'session'
            END, t.key)
    WHEN t.key = 'groupID' AND a.route LIKE '%/admin/errors/%' THEN 'error-group'
    WHEN t.key IN ('userID', 'participant') THEN 'user'
    WHEN t.key IN ('labID', 'deployID') THEN 'test-lab'
    WHEN t.key = 'staffID' THEN 'grant'
    WHEN t.key = 'providerId' THEN 'mail-provider'
    WHEN t.key = 'resource_reservation' THEN 'reservation'
    WHEN t.key IN ('requestID', 'resource_change') THEN 'change-request'
    WHEN t.key IN ('alarmID', 'resource_alarm') THEN 'alarm'
    -- Any other parameter is its own name: "teamChallengeID" is "team-challenge".
    ELSE lower(regexp_replace(regexp_replace(t.key, '(ID|Id)$', ''), '([a-z0-9])([A-Z])', '\1-\2', 'g'))
    END
                         FROM (SELECT split_part(token, ':', 1) AS key
                               FROM unnest(string_to_array(a.target, ' ')) AS token
                               WHERE strpos(token, ':') > 0) t
                         WHERE t.key NOT IN ('bulk', 'source'))
WHERE a.target <> '';

-- The exact filters of the journal, in the order of the list.
CREATE INDEX admin_audit_log_permission_idx ON admin_audit_log (permission, created_at DESC, id DESC);
CREATE INDEX admin_audit_log_route_idx ON admin_audit_log (route, created_at DESC, id DESC);
CREATE INDEX admin_audit_log_target_kinds_idx ON admin_audit_log USING gin (target_kinds);
