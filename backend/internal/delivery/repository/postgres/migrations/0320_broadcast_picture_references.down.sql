DELETE
FROM file_references
WHERE ref_type IN ('notification_broadcast_template', 'notification_broadcast');
