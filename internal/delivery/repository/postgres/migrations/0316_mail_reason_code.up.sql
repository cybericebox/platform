-- The platform's code of why a letter was skipped, put off or not sent, stored beside the text where it is made.
ALTER TABLE notification_dispatch_targets
    ADD COLUMN reason_code          text NOT NULL DEFAULT '',
    ADD COLUMN fallback_reason_code text NOT NULL DEFAULT '';
