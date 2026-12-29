-- The stamps behind the signals of the participants. A stamp is an opaque mark that moves when the answer of a read may
-- have moved. Each is built only from what its reader may see: a signal must tell nothing by its timing.

-- name: GetEventBoardStamp :one
-- The tasks every participant's board lists: published ones of parts that have opened. A hidden task or one of an
-- upcoming part moves nothing.
SELECT md5(COALESCE(string_agg(concat_ws('|', c.id, c.points, c.order_index, c.hints_enabled, c.max_flag_attempts,
                                         md5(c.snapshot::text), md5(c.hints::text), md5(c.hint_costs::text),
                                         x.id, x.revision, x.sort_order, x.exercise_version_id, x.stage_id),
                               ',' ORDER BY c.id), ''))::text AS stamp
FROM event_exercises x
         JOIN event_challenges c ON c.event_exercise_id = x.id AND c.published
         LEFT JOIN event_stages s ON s.id = x.stage_id
WHERE x.event_id = sqlc.arg(event_id)
  AND x.status <> 2
  AND event_part_phase(s.opens_at, s.closes_at, s.start_mode, s.started_at, sqlc.arg(at)::timestamptz) <> 0;

-- name: GetEventVisibleSolvesStamp :one
-- The solves the solve counts and the table are made of: visible teams only, and only those before the freeze cut-off,
-- so a frozen reader's stamp stands still.
SELECT concat_ws(':', count(*), max(solved.solved_at))::text AS stamp
FROM team_challenge_solves solved
         JOIN team_challenges tc ON tc.id = solved.team_challenge_id
         JOIN event_teams team ON team.id = tc.event_team_id
WHERE tc.event_id = sqlc.arg(event_id)
  AND event_team_visible(team.hidden, team.moderators, team.event_id, team.individual, team.admitted_manually,
                         team.admission_locked, team.member_count)
  AND (sqlc.narg(cutoff)::timestamptz IS NULL OR solved.solved_at < sqlc.narg(cutoff)::timestamptz);

-- name: ListEventTeamStamps :many
-- One read for the teams of everybody who listens: what each team's own pages show (its roster, its assigned published
-- tasks and their solves, its attempts, opened hints and labs). Nothing of another team is in a team's stamp.
WITH tasks AS (SELECT c.event_team_id                                                                       AS team_id,
                      md5(string_agg(concat_ws(':', c.id, c.readiness, c.content_updated_at, solved.solved_at),
                                     ',' ORDER BY c.id))                                                    AS stamp
               FROM team_challenges c
                        JOIN event_challenges board ON board.id = c.event_challenge_id AND board.published
                        LEFT JOIN team_challenge_solves solved ON solved.team_challenge_id = c.id
               WHERE c.event_id = sqlc.arg(event_id)
                 AND c.event_team_id = ANY (sqlc.arg(team_ids)::uuid[])
               GROUP BY c.event_team_id),
     hints AS (SELECT u.event_team_id AS team_id, concat_ws(':', count(*), max(u.unlocked_at)) AS stamp
               FROM team_challenge_hint_unlocks u
               WHERE u.event_id = sqlc.arg(event_id)
               GROUP BY u.event_team_id),
     labs AS (SELECT l.event_team_id AS team_id,
                     md5(string_agg(concat_ws(':', l.id, l.readiness, l.generation, l.deployed_at, l.failed_at,
                                              l.wait_reason), ',' ORDER BY l.id)) AS stamp
              FROM lab_bindings l
                       JOIN event_challenges board ON board.id = l.event_challenge_id AND board.published
              WHERE l.event_team_id = ANY (sqlc.arg(team_ids)::uuid[])
              GROUP BY l.event_team_id),
     members AS (SELECT p.team_id,
                        md5(string_agg(concat_ws(':', p.user_id, p.status, p.team_role, p.pseudonym,
                                                 -- the forms still waiting for them: one may hold the board back
                                                 (SELECT string_agg(d.form_version_id::text, '+' ORDER BY d.form_version_id)
                                                  FROM event_form_deliveries d
                                                           JOIN event_form_versions v ON v.id = d.form_version_id
                                                  WHERE d.user_id = p.user_id
                                                    AND d.completed_at IS NULL
                                                    AND v.event_id = p.event_id)), ','
                                       ORDER BY p.user_id)) AS stamp
                 FROM event_participants p
                 WHERE p.event_id = sqlc.arg(event_id)
                   AND p.team_id IS NOT NULL
                 GROUP BY p.team_id)
SELECT t.id::uuid AS team_id,
       md5(concat_ws('|', t.name, t.captain_id, t.member_count, t.formed_at, t.suspended_at, t.excluded_at,
                     t.hidden, t.admission_locked, t.join_code, k.stamp, h.stamp, l.stamp, m.stamp,
                     (SELECT max(a.received_at)
                      FROM challenge_attempts a
                      WHERE a.event_id = sqlc.arg(event_id)
                        AND a.event_team_id = t.id)))::text AS stamp
FROM event_teams t
         LEFT JOIN tasks k ON k.team_id = t.id
         LEFT JOIN hints h ON h.team_id = t.id
         LEFT JOIN labs l ON l.team_id = t.id
         LEFT JOIN members m ON m.team_id = t.id
WHERE t.event_id = sqlc.arg(event_id)
  AND t.id = ANY (sqlc.arg(team_ids)::uuid[]);

-- name: GetEventStaffStamps :one
-- What the organisers' lists are made of: the people and the teams, and the labs of the teams. Each list keeps its own
-- right; a stamp only says "read again".
SELECT md5(concat_ws('|',
                     (SELECT string_agg(concat_ws(':', p.user_id, p.status, p.team_id, p.team_role, p.decided_at,
                                                  p.fields_missing, p.confirmed_at), ',' ORDER BY p.user_id)
                      FROM event_participants p
                      WHERE p.event_id = sqlc.arg(event_id)),
                     (SELECT string_agg(concat_ws(':', t.id, t.updated_at, t.member_count), ',' ORDER BY t.id)
                      FROM event_teams t
                      WHERE t.event_id = sqlc.arg(event_id))))::text AS people,
       md5(COALESCE((SELECT string_agg(concat_ws(':', l.id, l.readiness, l.generation, l.deployed_at, l.failed_at,
                                                 l.wait_reason), ',' ORDER BY l.id)
                     FROM event_teams t
                              JOIN lab_bindings l ON l.event_team_id = t.id
                     WHERE t.event_id = sqlc.arg(event_id)), ''))::text AS stands,
       md5(COALESCE((SELECT string_agg(concat_ws(':', d.form_version_id, d.user_id, d.state, d.submitted_at,
                                                 d.completed_at, d.reminded_at), ','
                                       ORDER BY d.form_version_id, d.user_id)
                     FROM event_form_versions v
                              JOIN event_form_deliveries d ON d.form_version_id = v.id
                     WHERE v.event_id = sqlc.arg(event_id)), ''))::text AS deliveries,
       md5(COALESCE((SELECT string_agg(concat_ws(':', c.id, c.status, c.updated_at), ',' ORDER BY c.id)
                     FROM fair_play_cases c
                     WHERE c.event_id = sqlc.arg(event_id)), ''))::text AS cases,
       (SELECT concat_ws(':', count(*), max(j.at)) FROM event_journal j WHERE j.event_id = sqlc.arg(event_id))::text AS journal;

-- name: GetEventSetupStamp :one
-- What the preparation of an event is made of: its settings, modules and parts, pages, forms, mail, organisers and
-- reservation. A row written anew carries a new transaction number, so the stamp moves with any change.
SELECT md5(concat_ws('|',
    (SELECT string_agg(x.xmin::text, ',' ORDER BY x.xmin::text) FROM events x WHERE x.id = sqlc.arg(event_id)),
    (SELECT string_agg(x.xmin::text, ',' ORDER BY x.xmin::text) FROM event_configs x WHERE x.event_id = sqlc.arg(event_id)),
    (SELECT string_agg(x.xmin::text, ',' ORDER BY x.xmin::text) FROM event_exercises x WHERE x.event_id = sqlc.arg(event_id)),
    (SELECT string_agg(x.xmin::text, ',' ORDER BY x.xmin::text) FROM event_stages x WHERE x.event_id = sqlc.arg(event_id)),
    (SELECT string_agg(x.xmin::text, ',' ORDER BY x.xmin::text) FROM event_pages x WHERE x.event_id = sqlc.arg(event_id)),
    (SELECT string_agg(x.xmin::text, ',' ORDER BY x.xmin::text) FROM event_page_gates x WHERE x.event_id = sqlc.arg(event_id)),
    (SELECT string_agg(x.xmin::text, ',' ORDER BY x.xmin::text) FROM event_live_screens x WHERE x.event_id = sqlc.arg(event_id)),
    (SELECT string_agg(x.xmin::text, ',' ORDER BY x.xmin::text) FROM event_forms x WHERE x.event_id = sqlc.arg(event_id)),
    (SELECT string_agg(x.xmin::text, ',' ORDER BY x.xmin::text) FROM event_signal_notification_subscriptions x WHERE x.scope_event_id = sqlc.arg(event_id)),
    (SELECT string_agg(x.xmin::text, ',' ORDER BY x.xmin::text) FROM notification_email_templates x WHERE x.scope_event_id = sqlc.arg(event_id)),
    (SELECT string_agg(x.xmin::text, ',' ORDER BY x.xmin::text) FROM notification_in_app_templates x WHERE x.scope_event_id = sqlc.arg(event_id)),
    (SELECT string_agg(x.xmin::text, ',' ORDER BY x.xmin::text) FROM event_mail_settings x WHERE x.event_id = sqlc.arg(event_id)),
    (SELECT string_agg(x.xmin::text, ',' ORDER BY x.xmin::text) FROM event_access_grants x WHERE x.event_id = sqlc.arg(event_id)),
    (SELECT string_agg(x.xmin::text, ',' ORDER BY x.xmin::text) FROM event_staff_invitations x WHERE x.event_id = sqlc.arg(event_id)),
    (SELECT string_agg(x.xmin::text, ',' ORDER BY x.xmin::text) FROM resource_reservations x WHERE x.event_id = sqlc.arg(event_id))))::text AS stamp;

-- name: ListEventJoinStamps :many
-- Where each of those who wait at the door stands: their own row only.
SELECT p.user_id, concat_ws(':', p.status, p.team_id)::text AS stamp
FROM event_participants p
WHERE p.event_id = sqlc.arg(event_id)
  AND p.user_id = ANY (sqlc.arg(user_ids)::uuid[]);
