-- The use of the models, summed per day.

-- name: GetAssistantModelUsageMark :one
SELECT source, mark, read_at
FROM assistant_model_usage_mark
WHERE only_row;

-- name: MoveAssistantModelUsageMark :execrows
-- Moves the mark only from where it was read: a second reader of the same events changes nothing.
INSERT INTO assistant_model_usage_mark (only_row, source, mark, read_at)
VALUES (true, sqlc.arg(source), sqlc.arg(mark), sqlc.arg(read_at))
ON CONFLICT (only_row) DO UPDATE SET source = excluded.source, mark = excluded.mark, read_at = excluded.read_at
WHERE assistant_model_usage_mark.source = sqlc.arg(from_source)::text
  AND assistant_model_usage_mark.mark = sqlc.arg(from_mark)::text;

-- name: AddAssistantModelUsage :exec
INSERT INTO assistant_model_usage (day, endpoint, role_key, model, calls, failed_calls, calls_without_tokens, input_tokens,
                                   cached_input_tokens, output_tokens, cost, costed_calls, unpriced_input_tokens,
                                   unpriced_cached_input_tokens, unpriced_output_tokens)
VALUES (sqlc.arg(day), sqlc.arg(endpoint), sqlc.arg(role_key), sqlc.arg(model), sqlc.arg(calls), sqlc.arg(failed_calls),
        sqlc.arg(calls_without_tokens), sqlc.arg(input_tokens), sqlc.arg(cached_input_tokens), sqlc.arg(output_tokens),
        sqlc.arg(cost), sqlc.arg(costed_calls), sqlc.arg(unpriced_input_tokens), sqlc.arg(unpriced_cached_input_tokens),
        sqlc.arg(unpriced_output_tokens))
ON CONFLICT (day, endpoint, role_key, model) DO UPDATE SET
    calls                        = assistant_model_usage.calls + excluded.calls,
    failed_calls                 = assistant_model_usage.failed_calls + excluded.failed_calls,
    calls_without_tokens         = assistant_model_usage.calls_without_tokens + excluded.calls_without_tokens,
    input_tokens                 = assistant_model_usage.input_tokens + excluded.input_tokens,
    cached_input_tokens          = assistant_model_usage.cached_input_tokens + excluded.cached_input_tokens,
    output_tokens                = assistant_model_usage.output_tokens + excluded.output_tokens,
    cost                         = assistant_model_usage.cost + excluded.cost,
    costed_calls                 = assistant_model_usage.costed_calls + excluded.costed_calls,
    unpriced_input_tokens        = assistant_model_usage.unpriced_input_tokens + excluded.unpriced_input_tokens,
    unpriced_cached_input_tokens = assistant_model_usage.unpriced_cached_input_tokens + excluded.unpriced_cached_input_tokens,
    unpriced_output_tokens       = assistant_model_usage.unpriced_output_tokens + excluded.unpriced_output_tokens;

-- name: AddAssistantModelUsageGap :exec
INSERT INTO assistant_model_usage_gaps (day)
VALUES (sqlc.arg(day))
ON CONFLICT DO NOTHING;

-- name: SumAssistantModelUsage :many
-- The sums of [from_day, to_day) by address, role and model, the most used first.
SELECT endpoint, role_key, model,
       sum(calls)::bigint                  AS calls,
       sum(failed_calls)::bigint           AS failed_calls,
       sum(calls_without_tokens)::bigint   AS calls_without_tokens,
       sum(input_tokens)::bigint           AS input_tokens,
       sum(cached_input_tokens)::bigint    AS cached_input_tokens,
       sum(output_tokens)::bigint          AS output_tokens,
       sum(cost)::double precision         AS cost,
       sum(costed_calls)::bigint           AS costed_calls
FROM assistant_model_usage
WHERE day >= sqlc.arg(from_day)::date
  AND day < sqlc.arg(to_day)::date
GROUP BY endpoint, role_key, model
ORDER BY sum(input_tokens) + sum(output_tokens) DESC, endpoint, role_key, model;

-- name: CountAssistantModelUsageGaps :one
SELECT count(*)::bigint
FROM assistant_model_usage_gaps
WHERE day >= sqlc.arg(from_day)::date
  AND day < sqlc.arg(to_day)::date;
