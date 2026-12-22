-- The notice "the results are published" is sent by an organizer with a button, once per event: when and by whom.
ALTER TABLE event_mail_settings
    ADD COLUMN results_notice_sent_at timestamptz,
    ADD COLUMN results_notice_sent_by uuid REFERENCES users (id) ON DELETE SET NULL;

-- Before this, opening the results sent the notice. The events whose signal is still in the outbox count as sent; finished
-- signals are purged after their retention, so an older opening cannot be told from one that sent nothing.
INSERT INTO event_mail_settings (event_id, results_notice_sent_at)
SELECT e.id, min(s.occurred_at)
FROM signal_outbox s
         JOIN events e ON e.id::text = s.payload ->> 'scope_event_id'
WHERE s.signal_type = 'participant.event.results_published'
GROUP BY e.id
ON CONFLICT (event_id) DO UPDATE SET results_notice_sent_at = EXCLUDED.results_notice_sent_at;
