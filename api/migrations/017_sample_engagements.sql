-- Sample engagements for demonstrations: marked as samples, not started from a signed statement of work,
-- so they have no statement of work to link to. They are made and removed by `python -m app.demo_engagements`
-- and never written to the audit trail, because nothing in them happened.

ALTER TABLE engagements ALTER COLUMN sow_seq DROP NOT NULL;
ALTER TABLE engagements ADD COLUMN sample boolean NOT NULL DEFAULT false;
ALTER TABLE engagements ADD CONSTRAINT engagements_sow_or_sample CHECK (sample OR sow_seq IS NOT NULL);
