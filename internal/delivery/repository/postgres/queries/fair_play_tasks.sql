-- name: ListFairPlayTasks :many
-- The names of the tasks of an event, for the page of the jury: a case names a task by its id, and the page shows its name.
SELECT c.id, COALESCE(c.snapshot ->> 'name', '')::text AS name
FROM event_challenges c
         JOIN event_exercises e ON e.id = c.event_exercise_id
WHERE e.event_id = $1
ORDER BY e.id, c.order_index
LIMIT 2000;
