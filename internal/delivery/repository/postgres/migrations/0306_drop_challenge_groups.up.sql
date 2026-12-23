-- The separate groups of the board go away: a module is the only section, its tasks stand in the order of its author.
ALTER TABLE event_challenges
    DROP COLUMN group_id,
    DROP COLUMN board_order;

DROP TABLE event_challenge_groups;
