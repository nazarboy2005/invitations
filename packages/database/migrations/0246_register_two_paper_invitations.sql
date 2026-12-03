-- Original paper designs remain hidden until renderer and integration QA pass.
INSERT INTO templates(id,name,price_minor,currency,published,format,visitor_features)
VALUES
  ('mayin-novda','Mayin novda',500000,'UZS',false,'image','{"rsvp":"none","wishes":false,"receipts":false,"giftIntentions":false}'::jsonb),
  ('gulbarg','Gulbarg',500000,'UZS',false,'image','{"rsvp":"none","wishes":false,"receipts":false,"giftIntentions":false}'::jsonb)
ON CONFLICT(id) DO NOTHING;
INSERT INTO template_category_assignments(template_id,category_id)
VALUES ('mayin-novda','wedding'),('gulbarg','wedding') ON CONFLICT DO NOTHING;
INSERT INTO template_supported_event_types(template_id,event_type)
VALUES ('mayin-novda','wedding'),('mayin-novda','fotiha'),
       ('gulbarg','wedding'),('gulbarg','fotiha') ON CONFLICT DO NOTHING;
