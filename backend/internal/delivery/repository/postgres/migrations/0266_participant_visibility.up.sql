-- What participants see of the solves and results, decided by the organizer at any moment of a running event.
-- An event whose scoreboard is hidden from participants keeps showing no solves (hidden); every other event keeps
-- today's behavior (names, the full results, own points shown, the last answer of the team shown). New events default
-- to names. team_detail is what a team sees of its own work: minimal (solved or not, attempts left), normal (plus the
-- last answer, the attempts used and who solved it) or full (plus the history of its answers).
ALTER TABLE event_configs
    ADD COLUMN solves_visibility text NOT NULL DEFAULT 'names'
        CONSTRAINT event_configs_solves_visibility_check
        CHECK (solves_visibility IN ('names', 'count', 'hidden')),
    ADD COLUMN show_own_points boolean NOT NULL DEFAULT true,
    ADD COLUMN results_detail text NOT NULL DEFAULT 'full'
        CONSTRAINT event_configs_results_detail_check
        CHECK (results_detail IN ('full', 'totals')),
    ADD COLUMN team_detail text NOT NULL DEFAULT 'normal'
        CONSTRAINT event_configs_team_detail_check
        CHECK (team_detail IN ('minimal', 'normal', 'full'));

UPDATE event_configs SET solves_visibility = 'hidden' WHERE scoreboard_visibility = 0;
