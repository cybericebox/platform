DELETE FROM platform_signal_notification_defaults
WHERE signal_type IN ('participant.fair_play.decision', 'participant.fair_play.answer', 'participant.requirement.reminder',
                      'participant.requirement.deadline_near', 'participant.requirement.overdue');
