-- The notice "the results are published" is sent by an organizer with a button, once per event: when and by whom. It lives
-- with the results settings of the event; the writes of the settings leave these columns alone.
ALTER TABLE event_configs
    ADD COLUMN results_notice_sent_at timestamptz,
    ADD COLUMN results_notice_sent_by uuid REFERENCES users (id) ON DELETE SET NULL;

-- Before this, opening the results sent the notice. The events whose signal is still in the outbox count as sent; finished
-- signals are purged after their retention, so an older opening cannot be told from one that sent nothing.
UPDATE event_configs c
SET results_notice_sent_at = sent.at
FROM (SELECT payload ->> 'scope_event_id' AS event_id, min(occurred_at) AS at
      FROM signal_outbox
      WHERE signal_type = 'participant.event.results_published'
      GROUP BY 1) sent
WHERE c.event_id::text = sent.event_id;
