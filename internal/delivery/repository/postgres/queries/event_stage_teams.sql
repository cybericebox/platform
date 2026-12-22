-- name: ListEventStageTeams :many
-- The chosen teams of a part, with their names, the moderators' own team left out.
-- The name is the public one: in an individual event the pseudonym or the name of the person, never the technical name of the solo team.
SELECT t.id AS team_id, event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)::text AS name, st.added_at, st.added_by, st.reason_code, st.note
FROM event_stage_teams st
JOIN event_teams t ON t.id = st.team_id
WHERE st.stage_id = sqlc.arg(stage_id)
  AND st.event_id = sqlc.arg(event_id)
ORDER BY lower(event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)), t.id;

-- name: DeleteEventStageTeams :exec
DELETE FROM event_stage_teams WHERE stage_id = sqlc.arg(stage_id) AND event_id = sqlc.arg(event_id);

-- name: AddEventStageTeams :execrows
-- Only teams of the event, never the moderators' own team; the rows written are counted, so the caller sees teams it asked for
-- that were not accepted.
INSERT INTO event_stage_teams (stage_id, event_id, team_id, added_by, added_at, reason_code, note)
SELECT sqlc.arg(stage_id), sqlc.arg(event_id), t.id, sqlc.narg(added_by), sqlc.arg(added_at), sqlc.arg(reason_code)::text, sqlc.arg(note)::text
FROM event_teams t
WHERE t.event_id = sqlc.arg(event_id)
  AND NOT t.moderators
  AND t.id = ANY(sqlc.arg(team_ids)::uuid[])
ON CONFLICT (stage_id, team_id) DO NOTHING;

-- name: ListEventTeamsInStage :many
-- Every team of the event that the part includes now (all teams of a part for everybody, the chosen ones otherwise).
SELECT t.id AS team_id, event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)::text AS name
FROM event_teams t
WHERE t.event_id = sqlc.arg(event_id)
  AND NOT t.moderators
  AND event_stage_includes(sqlc.arg(stage_id), t.id)
ORDER BY lower(event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)), t.id;

-- name: ListTeamsThatTookPartInStage :many
-- The teams that sent at least one answer to a task of the part (the moderators' own team left out).
SELECT t.id AS team_id, event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)::text AS name
FROM event_teams t
WHERE t.event_id = sqlc.arg(event_id)
  AND NOT t.moderators
  AND EXISTS (SELECT 1
              FROM challenge_attempts a
              JOIN team_challenges tc ON tc.id = a.team_challenge_id
              JOIN event_challenges ec ON ec.id = tc.event_challenge_id
              JOIN event_exercises ee ON ee.id = ec.event_exercise_id
              WHERE a.event_team_id = t.id
                AND ee.stage_id = sqlc.arg(stage_id))
ORDER BY lower(event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)), t.id;

-- name: ListEventStagesExcludingTeam :many
-- The parts of the event the team is not in (a part with chosen teams that does not list it).
SELECT s.id
FROM event_stages s
WHERE s.event_id = sqlc.arg(event_id)
  AND NOT event_stage_includes(s.id, sqlc.arg(team_id));

-- name: SetEventStageParticipantsMode :execrows
UPDATE event_stages
SET participants_mode = sqlc.arg(participants_mode),
    updated_at        = sqlc.arg(updated_at)
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id);
