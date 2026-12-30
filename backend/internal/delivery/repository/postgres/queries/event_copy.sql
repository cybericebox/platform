-- Copy of an event into a new one (docs/specs/ADMIN.md §2): settings, theme, pages, never people or results.
-- A picture of an event is addressed under the event (/api/events/{id}/...): the copy's addresses are rewritten to the
-- new event, which holds its own reference to the same files.

-- name: CopyEventSettings :exec
UPDATE events dst
SET scoring_mode             = src.scoring_mode,
    dynamic_algorithm        = src.dynamic_algorithm,
    dynamic_min_percent      = src.dynamic_min_percent,
    dynamic_floor_at_percent = src.dynamic_floor_at_percent,
    force_event_scoring      = src.force_event_scoring,
    first_solve_bonus_1      = src.first_solve_bonus_1,
    first_solve_bonus_2      = src.first_solve_bonus_2,
    first_solve_bonus_3      = src.first_solve_bonus_3,
    points_by_difficulty     = src.points_by_difficulty,
    landing_document         = replace(src.landing_document::text, '/api/events/' || src.id::text || '/', '/api/events/' || dst.id::text || '/')::jsonb,
    landing_draft            = replace(src.landing_draft::text, '/api/events/' || src.id::text || '/', '/api/events/' || dst.id::text || '/')::jsonb
FROM events src
WHERE dst.id = sqlc.arg(new_event_id)
  AND src.id = sqlc.arg(source_event_id);

-- name: CopyEventFreezeTime :exec
UPDATE event_configs dst
SET results_freeze_start_mode = src.results_freeze_start_mode,
    results_freeze_at         = src.results_freeze_at + make_interval(secs => sqlc.arg(shift_seconds))
FROM event_configs src
WHERE dst.event_id = sqlc.arg(new_event_id)
  AND src.event_id = sqlc.arg(source_event_id)
  AND src.results_freeze_start_mode = 'at_time';

-- name: CopyEventConfig :exec
UPDATE event_configs dst
SET participation                   = src.participation,
    registration                    = src.registration,
    scoreboard_visibility           = src.scoreboard_visibility,
    participants_visibility         = src.participants_visibility,
    preview_description             = src.preview_description,
    preview_picture                 = replace(src.preview_picture::text, '/api/events/' || src.event_id::text || '/', '/api/events/' || sqlc.arg(new_event_id)::uuid::text || '/'),
    max_team_size                   = src.max_team_size,
    min_team_size                   = src.min_team_size,
    max_teams                       = src.max_teams,
    brand_color                     = src.brand_color,
    accent_color                    = src.accent_color,
    accent_light                    = src.accent_light,
    accent_dark                     = src.accent_dark,
    accent_live                     = src.accent_live,
    theme_version                   = src.theme_version,
    allow_pseudonyms                = src.allow_pseudonyms,
    stand_teardown_delay_minutes    = src.stand_teardown_delay_minutes,
    show_difficulty                 = src.show_difficulty,
    show_tags                       = src.show_tags,
    board_view                      = src.board_view,
    results_freeze_enabled          = src.results_freeze_enabled,
    results_freeze_minutes          = src.results_freeze_minutes,
    results_live_freeze             = src.results_live_freeze,
    results_chart_enabled           = src.results_chart_enabled,
    results_chart_teams             = src.results_chart_teams,
    results_rows_limit              = src.results_rows_limit,
    hint_charge_mode                = src.hint_charge_mode,
    show_start_countdown            = src.show_start_countdown,
    show_part_names_before_open     = src.show_part_names_before_open,
    show_finish_countdown           = src.show_finish_countdown,
    finish_countdown_minutes        = src.finish_countdown_minutes,
    capacity_expected_dynamic_tasks = src.capacity_expected_dynamic_tasks,
    capacity_avg_task_cpu_millicores = src.capacity_avg_task_cpu_millicores,
    capacity_avg_task_memory_bytes  = src.capacity_avg_task_memory_bytes,
    task_reveal_mode                = src.task_reveal_mode,
    max_flag_attempts               = src.max_flag_attempts,
    finish_countdown_mode           = src.finish_countdown_mode,
    lab_policy                      = src.lab_policy,
    footer_signature                = replace(src.footer_signature::text, '/api/events/' || src.event_id::text || '/', '/api/events/' || sqlc.arg(new_event_id)::uuid::text || '/')::jsonb,
    results_freeze_end_mode         = src.results_freeze_end_mode,
    results_freeze_banner_text      = src.results_freeze_banner_text,
    results_freeze_banner_level     = src.results_freeze_banner_level,
    solves_visibility               = src.solves_visibility,
    show_own_points                 = src.show_own_points,
    results_detail                  = src.results_detail,
    team_detail                = src.team_detail,
    venue                      = src.venue
FROM event_configs src
WHERE dst.event_id = sqlc.arg(new_event_id)
  AND src.event_id = sqlc.arg(source_event_id);

-- name: CopyEventPages :exec
INSERT INTO event_pages (id, event_id, slug, title, document, visibility, navigation, navigation_order, created_at, updated_at, draft, published_at)
SELECT gen_random_uuid(), sqlc.arg(new_event_id), src.slug, src.title,
       replace(src.document::text, '/api/events/' || src.event_id::text || '/', '/api/events/' || sqlc.arg(new_event_id)::uuid::text || '/')::jsonb,
       src.visibility, src.navigation, src.navigation_order, sqlc.arg(now), sqlc.arg(now),
       replace(src.draft::text, '/api/events/' || src.event_id::text || '/', '/api/events/' || sqlc.arg(new_event_id)::uuid::text || '/')::jsonb,
       src.published_at
FROM event_pages src
WHERE src.event_id = sqlc.arg(source_event_id);

-- name: CopyEventForms :exec
-- The forms of the source with their questions: the registration form and the others, each as its newest version. No
-- answers and no assignments (who is asked and when) come along.
WITH copied AS (
    SELECT src.id AS source_id, gen_random_uuid() AS new_id, src.title, src.purpose, src.enabled, src.required
    FROM event_forms src
    WHERE src.event_id = sqlc.arg(source_event_id)
), forms AS (
    INSERT INTO event_forms (id, event_id, title, purpose, enabled, required, created_at, updated_at)
    SELECT new_id, sqlc.arg(new_event_id), title, purpose, enabled, required, sqlc.arg(now), sqlc.arg(now)
    FROM copied
)
INSERT INTO event_form_versions (id, form_id, event_id, version, enabled, required, document, created_at, require_existing, block_submissions)
SELECT gen_random_uuid(), copied.new_id, sqlc.arg(new_event_id), 1, latest.enabled, latest.required, latest.document, sqlc.arg(now),
       latest.require_existing, latest.block_submissions
FROM copied
JOIN LATERAL (SELECT *
              FROM event_form_versions v
              WHERE v.form_id = copied.source_id
              ORDER BY v.version DESC, v.id DESC
              LIMIT 1) latest ON true;

-- name: CopyEventTeamFields :exec
INSERT INTO event_team_field_configs (event_id, version, enabled, required, document, updated_at, require_existing, block_submissions)
SELECT sqlc.arg(new_event_id), 1, src.enabled, src.required, src.document, sqlc.arg(now), src.require_existing, src.block_submissions
FROM event_team_field_configs src
WHERE src.event_id = sqlc.arg(source_event_id);

-- name: CopyEventPageGates :exec
-- What a page asks to agree with goes to the copied page of the same address; nobody has agreed with the copy yet.
INSERT INTO event_page_gates (page_id, event_id, blocks, version, updated_by, updated_at, agree_text, agree_align, agreed_text)
SELECT copy.id, copy.event_id,
       replace(gate.blocks::text, '/api/events/' || gate.event_id::text || '/', '/api/events/' || copy.event_id::text || '/')::jsonb, 1, sqlc.arg(updated_by), sqlc.arg(now), gate.agree_text, gate.agree_align, gate.agreed_text
FROM event_page_gates gate
JOIN event_pages source ON source.id = gate.page_id
JOIN event_pages copy ON copy.event_id = sqlc.arg(new_event_id) AND copy.slug = source.slug
WHERE gate.event_id = sqlc.arg(source_event_id);
