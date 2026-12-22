-- name: DeleteTeamChallengePartials :execrows
DELETE FROM team_challenge_partials
WHERE team_challenge_id = sqlc.arg(team_challenge_id);

-- name: InsertTeamChallengePartials :execrows
-- The attempts that earned a share and stand: not right, not decided by hand (a rejected one earns nothing).
INSERT INTO team_challenge_partials (team_challenge_id, credit, reached_at)
SELECT standing.team_challenge_id, standing.credit, standing.received_at
FROM (SELECT judged.team_challenge_id, sent.credit, judged.received_at,
             COALESCE(max(sent.credit) OVER (ORDER BY judged.received_at, judged.id
                                             ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS before
      FROM effective_challenge_attempts judged
               JOIN challenge_attempts sent ON sent.id = judged.id
      WHERE judged.team_challenge_id = sqlc.arg(team_challenge_id)
        AND NOT judged.effective_correct
        AND judged.decision = 0
        AND sent.credit BETWEEN 1 AND 999) standing
WHERE standing.credit > standing.before;

-- name: ListTeamPartialPoints :many
-- What the team holds on questions it has not solved: partial credit, live.
SELECT score.team_challenge_id::uuid AS team_challenge_id, score.event_challenge_id::uuid AS event_challenge_id,
       score.points::integer AS points
FROM event_teams team
         CROSS JOIN LATERAL event_solved_scores_at(team.event_id, NULL, NULL) score
WHERE team.id = sqlc.arg(event_team_id)
  AND score.event_team_id = team.id
  AND NOT score.solve
  AND score.points > 0;
