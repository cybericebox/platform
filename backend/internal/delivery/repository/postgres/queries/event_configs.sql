-- name: CreateEventConfig :one
-- Timestamps come from the domain factory. participation is null at creation.
INSERT INTO event_configs (event_id, participation, registration, scoreboard_visibility,
                           participants_visibility, preview_description,
                           preview_picture, created_at, updated_at, updated_by,
                           max_team_size, min_team_size, max_teams,
                           brand_color, accent_color, accent_light, accent_dark,
                           accent_live, theme_version, allow_pseudonyms,
                           stand_teardown_delay_minutes,
                           show_difficulty,
                           results_freeze_enabled, results_freeze_minutes, results_opened_at,
                           results_live_freeze, results_chart_enabled, results_chart_teams,
                           results_rows_limit, hint_charge_mode,
                           show_start_countdown, show_finish_countdown, finish_countdown_minutes,
                           task_reveal_mode, max_flag_attempts, finish_countdown_mode, lab_policy, footer_signature,
                           results_freeze_end_mode, results_freeze_banner_text, results_freeze_banner_level,
                           solves_visibility, show_own_points, results_detail, team_detail, show_tags,
                           results_freeze_start_mode, results_freeze_at)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
        $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24,
        $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36, sqlc.narg(lab_policy), sqlc.narg(footer_signature),
        sqlc.arg(results_freeze_end_mode), sqlc.arg(results_freeze_banner_text), sqlc.arg(results_freeze_banner_level),
        sqlc.arg(solves_visibility), sqlc.arg(show_own_points), sqlc.arg(results_detail), sqlc.arg(team_detail), sqlc.arg(show_tags),
        sqlc.arg(results_freeze_start_mode), sqlc.arg(results_freeze_at)) RETURNING *;

-- name: GetEventConfig :one
SELECT *
FROM event_configs
WHERE event_id = $1;

-- name: UpdateEventConfig :execrows
-- Whole-aggregate write; excludes event_id/created_at (immutable). Optimistic
-- lock on updated_at (a fresh config from CreateEventConfig has updated_at set
-- to created_at, so the lock has a non-null baseline from the first write).
UPDATE event_configs
SET participation            = $2,
    registration             = $3,
    scoreboard_visibility    = $4,
    participants_visibility  = $5,
    preview_description      = $6,
    preview_picture          = $7,
    updated_at               = $8,
    updated_by               = $9,
    max_team_size            = $10,
    min_team_size            = $11,
    max_teams                = $12,
    brand_color             = $13,
    accent_color            = $14,
    accent_light            = $15,
    accent_dark             = $16,
    accent_live             = $17,
    theme_version           = $18,
    allow_pseudonyms        = $19,
    stand_teardown_delay_minutes = $20,
    show_difficulty              = $21,
    results_freeze_enabled       = $22,
    results_freeze_minutes       = $23,
    results_opened_at            = $24,
    results_live_freeze          = $25,
    results_chart_enabled        = $26,
    results_chart_teams          = $27,
    results_rows_limit           = $28,
    hint_charge_mode             = $29,
    show_start_countdown         = $30,
    show_finish_countdown        = $31,
    finish_countdown_minutes     = $32,
    task_reveal_mode             = $33,
    max_flag_attempts            = $34,
    finish_countdown_mode        = $35,
    lab_policy                  = sqlc.narg(lab_policy),
    footer_signature            = sqlc.narg(footer_signature),
    results_freeze_end_mode      = sqlc.arg(results_freeze_end_mode),
    results_freeze_start_mode    = sqlc.arg(results_freeze_start_mode),
    results_freeze_at            = sqlc.arg(results_freeze_at),
    results_freeze_banner_text   = sqlc.arg(results_freeze_banner_text),
    results_freeze_banner_level  = sqlc.arg(results_freeze_banner_level),
    solves_visibility            = sqlc.arg(solves_visibility),
    show_own_points              = sqlc.arg(show_own_points),
    results_detail               = sqlc.arg(results_detail),
    show_tags                    = sqlc.arg(show_tags),
    team_detail             = sqlc.arg(team_detail),
    board_view                   = sqlc.arg(board_view),
    show_part_names_before_open  = sqlc.arg(show_part_names_before_open),
    venue                        = sqlc.arg(venue),
    -- an online event has no sign-in by entry code: the switch goes off with the change
    sign_in_code_enabled         = sign_in_code_enabled AND sqlc.arg(venue) <> 'online'
WHERE event_id = $1
  AND updated_at IS NOT DISTINCT FROM sqlc.arg(expected_updated_at);

-- name: GetEventCapacityEstimate :one
-- The organizer's estimate of tasks that are not final yet. A narrow pair of queries: the
-- whole-aggregate write above never touches these columns.
SELECT capacity_expected_dynamic_tasks, capacity_avg_task_cpu_millicores, capacity_avg_task_memory_bytes
FROM event_configs
WHERE event_id = sqlc.arg(event_id);

-- name: SetEventCapacityEstimate :execrows
UPDATE event_configs
SET capacity_expected_dynamic_tasks  = sqlc.arg(expected_dynamic_tasks),
    capacity_avg_task_cpu_millicores = sqlc.arg(avg_task_cpu_millicores),
    capacity_avg_task_memory_bytes   = sqlc.arg(avg_task_memory_bytes)
WHERE event_id = sqlc.arg(event_id);

-- name: GetResultsNotice :one
SELECT results_notice_sent_at, results_notice_sent_by FROM event_configs WHERE event_id = sqlc.arg(event_id);

-- name: MarkResultsNoticeSent :execrows
-- Once per event: nothing is written when the notice was sent already, also by a request that runs at the same time. The
-- version of the settings (updated_at) does not move.
UPDATE event_configs
SET results_notice_sent_at = sqlc.arg(sent_at),
    results_notice_sent_by = sqlc.narg(sent_by)
WHERE event_id = sqlc.arg(event_id)
  AND results_notice_sent_at IS NULL;
