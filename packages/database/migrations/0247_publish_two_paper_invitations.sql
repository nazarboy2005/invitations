-- Render/locales/QR/overflow, mobile/desktop Studio, and production build passed.
-- Publish only the two complete original stationery packages.
UPDATE templates t SET published=true
WHERE t.id IN ('mayin-novda','gulbarg')
  AND t.format='image' AND t.price_minor=500000 AND t.currency='UZS'
  AND t.visitor_features='{"rsvp":"none","wishes":false,"receipts":false,"giftIntentions":false}'::jsonb
  AND EXISTS(SELECT 1 FROM template_category_assignments c WHERE c.template_id=t.id AND c.category_id='wedding')
  AND EXISTS(SELECT 1 FROM template_supported_event_types s WHERE s.template_id=t.id AND s.event_type='wedding')
  AND EXISTS(SELECT 1 FROM template_supported_event_types s WHERE s.template_id=t.id AND s.event_type='fotiha');
