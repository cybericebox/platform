-- The platform-wide set of modules for the participant preview is gone; every event keeps its own list.
DELETE FROM app_settings WHERE key = 'participant_preview_exercises';
