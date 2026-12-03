-- Permanently remove only the two paper designs requested by the user.
-- Existing invitations/payments/grants are protected by their foreign keys:
-- abort instead of silently deleting or moving any authored or financial record.
DELETE FROM templates
WHERE id IN ('lola-maktubi', 'moviy-ravoq', 'moviy-ravoq-card');
-- Category assignments, supported event types and favorites cascade with the rows.
-- Keep immutable migration history and printed location-short-link mappings.
