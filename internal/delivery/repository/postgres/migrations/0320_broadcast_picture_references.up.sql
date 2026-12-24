-- Saved broadcast templates and sent broadcasts owned no reference to the pictures of their email body, so the media
-- cleanup could delete them. This gives the existing rows their references; new writes add them with the row.
INSERT INTO file_references (ref_type, ref_id, file_id)
SELECT 'notification_broadcast_template', t.id, f.id
FROM notification_broadcast_templates t
         CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(t.email_body) = 'array' THEN t.email_body ELSE '[]'::jsonb END) AS block
         JOIN files f ON f.id::text = lower(block ->> 'file_id')
WHERE block ->> 'type' = 'image'
ON CONFLICT DO NOTHING;

INSERT INTO file_references (ref_type, ref_id, file_id)
SELECT 'notification_broadcast', b.id, f.id
FROM notification_broadcasts b
         CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(b.email_body) = 'array' THEN b.email_body ELSE '[]'::jsonb END) AS block
         JOIN files f ON f.id::text = lower(block ->> 'file_id')
WHERE block ->> 'type' = 'image'
  AND 'email' = ANY (b.channels)
ON CONFLICT DO NOTHING;
