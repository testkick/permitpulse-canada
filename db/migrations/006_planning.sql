-- Planning / development applications (site plan, rezoning, subdivision, condo, OCP) tracked before a
-- building permit exists. Stored as permits with category 'planning' so they sit in the same timeline.
ALTER TYPE permit_category ADD VALUE IF NOT EXISTS 'planning';
