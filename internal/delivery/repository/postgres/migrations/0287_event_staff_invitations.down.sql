DELETE FROM access_grant_log WHERE action IN ('update', 'invite', 'invite.withdraw') OR subject_type = 'invitation';

ALTER TABLE access_grant_log
    DROP CONSTRAINT access_grant_log_action_check,
    ADD CONSTRAINT access_grant_log_action_check CHECK (action IN ('grant', 'revoke', 'group.create', 'group.update',
                                                                   'group.archive', 'member.add', 'member.remove')),
    DROP CONSTRAINT access_grant_log_subject_type_check,
    ADD CONSTRAINT access_grant_log_subject_type_check CHECK (subject_type IN ('user', 'group'));

DROP TABLE event_lab_client_drops;
DROP TABLE event_staff_letter_attempts;
DROP TABLE event_staff_invitations;
