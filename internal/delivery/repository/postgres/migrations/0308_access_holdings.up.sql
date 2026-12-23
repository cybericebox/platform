-- Who holds which role right now, for the queries that list people by what they may do (notification recipients,
-- organizer lists, retention): a person's own grants and those of their groups. An expired grant and an archived
-- group give nothing. event_id is null for a grant on everything.

CREATE VIEW access_holdings AS
SELECT g.subject_id AS user_id, NULL::uuid AS event_id, g.role_key, g.granted_at
FROM access_grants g
WHERE g.subject_type = 'user'
  AND (g.expires_at IS NULL OR g.expires_at > now())
UNION ALL
SELECT m.user_id, NULL::uuid, g.role_key, greatest(g.granted_at, m.added_at)
FROM access_grants g
         JOIN access_groups ag ON ag.id = g.subject_id AND ag.archived_at IS NULL
         JOIN access_group_members m ON m.group_id = ag.id
WHERE g.subject_type = 'group'
  AND (g.expires_at IS NULL OR g.expires_at > now())
UNION ALL
SELECT g.subject_id, g.event_id, g.role_key, g.granted_at
FROM event_access_grants g
WHERE g.subject_type = 'user'
  AND (g.expires_at IS NULL OR g.expires_at > now())
UNION ALL
SELECT m.user_id, g.event_id, g.role_key, greatest(g.granted_at, m.added_at)
FROM event_access_grants g
         JOIN access_groups ag ON ag.id = g.subject_id AND ag.archived_at IS NULL
         JOIN access_group_members m ON m.group_id = ag.id
WHERE g.subject_type = 'group'
  AND (g.expires_at IS NULL OR g.expires_at > now());

-- Whether a role holds a right; the built-in role of full access holds every one.
CREATE FUNCTION access_role_has(p_role text, p_right text) RETURNS boolean
    LANGUAGE sql
    STABLE
AS
$$
SELECT EXISTS (SELECT 1
               FROM access_roles r
               WHERE r.key = p_role
                 AND (r.builtin OR EXISTS (SELECT 1
                                           FROM access_role_rights rr
                                           WHERE rr.role_key = r.key
                                             AND rr.right_key = p_right)))
$$;

-- Deciding on requests for more resources spends the capacity of the cluster: it is no part of the administrator role.
DELETE
FROM access_role_rights
WHERE role_key = 'admin'
  AND right_key = 'module.elevation.decide';
