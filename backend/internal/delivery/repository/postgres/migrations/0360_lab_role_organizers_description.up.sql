-- The staff of an event is called organizers; moderator is only the name of one role.
UPDATE access_roles SET description = 'Stands and the team of the organizers'
WHERE key = 'event_lab_operator' AND description = 'Stands and the team of the moderators';
