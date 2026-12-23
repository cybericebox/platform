-- The separate groups of the board go away: a module is the only section, its tasks stand in the order of its author.
ALTER TABLE event_challenges
    DROP COLUMN group_id,
    DROP COLUMN board_order;

DROP TABLE event_challenge_groups;

-- The test board of the organizers had its own group name; it groups nothing now.
ALTER TABLE event_preview_settings
    DROP COLUMN group_name;
