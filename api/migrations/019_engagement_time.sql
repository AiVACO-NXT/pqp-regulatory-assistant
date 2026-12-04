-- Time spent on an engagement: logged in the app, or imported from a timesheet.
--
-- Each entry is one person's hours on one task on one day. Entries are never deleted or edited: a mistake is
-- voided with a reason (and logged again correctly), so the record of what was claimed stays complete. Every
-- entry, void and import is also recorded in the audit trail (engagement_time_logged, engagement_time_voided,
-- engagement_timesheet_imported).

CREATE TABLE engagement_timesheet_imports (
    id            bigserial PRIMARY KEY,
    engagement_id bigint NOT NULL REFERENCES engagements (id) ON DELETE CASCADE,
    filename      text NOT NULL,
    sha256        text NOT NULL,                -- of the file as uploaded: the same file is not imported twice
    entries       int NOT NULL,
    hours         numeric(8, 2) NOT NULL,
    created_by    text NOT NULL REFERENCES users (id),
    created_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (engagement_id, sha256)
);

CREATE TABLE engagement_time (
    id            bigserial PRIMARY KEY,
    engagement_id bigint NOT NULL REFERENCES engagements (id) ON DELETE CASCADE,
    task_id       bigint NOT NULL REFERENCES engagement_tasks (id) ON DELETE CASCADE,
    user_id       text NOT NULL REFERENCES users (id),   -- who did the work
    work_date     date NOT NULL,
    hours         numeric(5, 2) NOT NULL CHECK (hours > 0 AND hours <= 24),
    note          text,
    import_id     bigint REFERENCES engagement_timesheet_imports (id) ON DELETE CASCADE,  -- null: logged in the app
    created_by    text NOT NULL REFERENCES users (id),   -- who logged or imported it
    created_at    timestamptz NOT NULL DEFAULT now(),
    voided_at     timestamptz,
    voided_by     text REFERENCES users (id),
    void_reason   text,
    CHECK ((voided_at IS NULL) = (void_reason IS NULL))
);

CREATE INDEX engagement_time_engagement_idx ON engagement_time (engagement_id, work_date DESC) WHERE voided_at IS NULL;
CREATE INDEX engagement_time_task_idx ON engagement_time (task_id) WHERE voided_at IS NULL;
