-- Engagements: the work an approved statement of work commits PQP to, tracked from approval to delivery.
--
-- An engagement is started from one approved statement of work and copies its plan at that moment: each
-- line of the estimate becomes a task with its allocated hours, each phase's project management becomes a
-- task too (so the hours add up to the statement of work's total), and each role the estimate uses becomes
-- a place on the team for a named PQP person. Money is never copied: rates, prices and margins stay in the
-- signed statement of work, and nothing here is ever shown with a fee.
--
-- Every change is also recorded in the audit trail (engagement_started, engagement_team_assigned,
-- engagement_status_changed, engagement_task_status_changed).

CREATE TABLE engagements (
    id          bigserial PRIMARY KEY,
    tenant_id   text NOT NULL REFERENCES tenants (id),
    client_id   text NOT NULL,
    client_name text NOT NULL,                  -- the client's short name as the statement of work recorded it
    sow_seq     bigint NOT NULL UNIQUE,         -- the approved statement of work (its audit entry)
    sow_number  text NOT NULL,
    sow_version int NOT NULL,
    title       text NOT NULL,
    start_date  date,
    status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'on_hold', 'completed')),
    created_by  text NOT NULL REFERENCES users (id),
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE engagement_tasks (
    id               bigserial PRIMARY KEY,
    engagement_id    bigint NOT NULL REFERENCES engagements (id) ON DELETE CASCADE,
    position         int NOT NULL,              -- order in the plan
    phase_id         text NOT NULL,
    phase            text NOT NULL,
    phase_start_week int NOT NULL DEFAULT 0,    -- weeks after the engagement's start
    phase_weeks      int NOT NULL DEFAULT 1,
    line_id          text,                      -- the estimate line it came from; null for project management
    name             text NOT NULL,
    deliverable      text,
    allocated_hours  numeric(8, 2) NOT NULL DEFAULT 0 CHECK (allocated_hours >= 0),
    status           text NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started', 'in_progress', 'done')),
    UNIQUE (engagement_id, position)
);

CREATE TABLE engagement_team (
    engagement_id   bigint NOT NULL REFERENCES engagements (id) ON DELETE CASCADE,
    role_code       text NOT NULL,              -- a role of the rate card, e.g. C3
    role_name       text NOT NULL,
    allocated_hours numeric(8, 2) NOT NULL DEFAULT 0,
    user_id         text REFERENCES users (id), -- the PQP person doing it; null until assigned
    PRIMARY KEY (engagement_id, role_code)
);

CREATE INDEX engagements_tenant_idx ON engagements (tenant_id, status);
