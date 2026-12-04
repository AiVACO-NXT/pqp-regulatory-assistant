-- Who last changed an engagement's or a task's status, when, and (for an engagement) why.
--
-- The full history stays in the audit trail (engagement_status_changed, engagement_task_status_changed);
-- these columns only let the pages say "Put on hold by Amy Black on 4 Dec 2026: waiting for the client's data".

ALTER TABLE engagements
    ADD COLUMN status_reason     text,
    ADD COLUMN status_changed_by text REFERENCES users (id),
    ADD COLUMN status_changed_at timestamptz;

ALTER TABLE engagement_tasks
    ADD COLUMN status_changed_by text REFERENCES users (id),
    ADD COLUMN status_changed_at timestamptz;
