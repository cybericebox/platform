-- A page or a form that holds back the tasks closes them with everything in them: the narrower gates (answers only,
-- machines only) become the full one.
UPDATE event_page_gates
SET blocks = '["challenge.view"]'::jsonb || (blocks - 'challenge.view' - 'challenge.submit' - 'lab.access')
WHERE blocks ?| ARRAY ['challenge.submit', 'lab.access'];

UPDATE event_form_assignments
SET gates = '["challenge.view"]'::jsonb || (gates - 'challenge.view' - 'challenge.submit' - 'lab.access')
WHERE gates ?| ARRAY ['challenge.submit', 'lab.access'];

UPDATE event_form_deliveries
SET gates = '["challenge.view"]'::jsonb || (gates - 'challenge.view' - 'challenge.submit' - 'lab.access')
WHERE gates ?| ARRAY ['challenge.submit', 'lab.access'];
