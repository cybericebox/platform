-- name: ListEventRatingCells :many
-- The overall rating of the event as of the cutoff (NULL: now); see the function event_rating_cells. The nil id is a team
-- that takes part in no part; the epoch is "no solve".
SELECT cell.team_id::uuid AS team_id, COALESCE(cell.stage_id, '00000000-0000-0000-0000-000000000000'::uuid)::uuid AS stage_id,
       cell.weight::integer AS weight, cell.points::bigint AS points,
       COALESCE(cell.part_last_solve_at, 'epoch'::timestamptz)::timestamptz AS part_last_solve_at, cell.part_rating::float8 AS part_rating,
       cell.part_place::integer AS part_place, cell.overall_rating::float8 AS overall_rating,
       COALESCE(cell.overall_last_solve_at, 'epoch'::timestamptz)::timestamptz AS overall_last_solve_at, cell.overall_place::integer AS overall_place
FROM event_rating_cells(sqlc.arg(event_id)::uuid, sqlc.narg(cutoff)::timestamptz) cell;
