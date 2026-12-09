-- Engagements as client workspaces: one workspace per client holding all its engagements, the people assigned
-- to it, subtasks under the statement of work's tasks, the team's internal notes, the updates PQP publishes to
-- the client, and the personal links client contacts open to see their workspace.
--
-- engagement_tasks.roles        the rate card roles whose effort the estimate line carries (the project
--                               management role for a phase's project management), so a task's people are
--                               whoever the engagement's team names for those roles.
-- engagement_workspace_members  people added to a client's workspace by hand. Everyone named on one of the
--                               client's engagement teams, and whoever started one, is a member as well.
-- engagement_subtasks           work under one task, each with its own person, due date and status. Hours
--                               booked to a subtask count towards its task: the estimate stays the budget.
-- engagement_notes              the team's notes on a task or subtask. Internal: never shown to the client.
-- engagement_client_updates     what PQP tells the client about an engagement. Withdrawn ones stay on record.
-- client_portal_links           a client contact's link to their workspace, for 30 days, revocable. Only the
--                               SHA-256 of the link's token is kept.

ALTER TABLE engagement_tasks ADD COLUMN roles text[] NOT NULL DEFAULT '{}';

-- Engagements started before this: the roles from the approved statement of work's estimate.
UPDATE engagement_tasks t
   SET roles = ARRAY(SELECT jsonb_object_keys(coalesce(line -> 'effort_total', line -> 'effort')))
  FROM engagements e
  JOIN audit_log a ON a.seq = e.sow_seq
 CROSS JOIN LATERAL jsonb_array_elements(a.payload -> 'estimate' -> 'buckets') b
 CROSS JOIN LATERAL jsonb_array_elements(b -> 'lines') line
 WHERE t.engagement_id = e.id AND t.line_id IS NOT NULL
   AND b ->> 'id' = t.phase_id AND line ->> 'id' = t.line_id
   AND jsonb_typeof(coalesce(line -> 'effort_total', line -> 'effort')) = 'object';

UPDATE engagement_tasks t
   SET roles = ARRAY[a.payload -> 'estimate' ->> 'pm_role']
  FROM engagements e
  JOIN audit_log a ON a.seq = e.sow_seq
 WHERE t.engagement_id = e.id AND t.line_id IS NULL AND a.payload -> 'estimate' ->> 'pm_role' IS NOT NULL;

CREATE TABLE engagement_workspace_members (
    tenant_id text NOT NULL REFERENCES tenants (id),
    client_id text NOT NULL,
    user_id   text NOT NULL REFERENCES users (id),
    added_by  text NOT NULL REFERENCES users (id),
    added_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, client_id, user_id)
);

CREATE TABLE engagement_subtasks (
    id                bigserial PRIMARY KEY,
    engagement_id     bigint NOT NULL REFERENCES engagements (id) ON DELETE CASCADE,
    task_id           bigint NOT NULL REFERENCES engagement_tasks (id) ON DELETE CASCADE,
    title             text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
    assignee          text REFERENCES users (id),
    due_date          date,
    status            text NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started', 'in_progress', 'done')),
    created_by        text NOT NULL REFERENCES users (id),
    created_at        timestamptz NOT NULL DEFAULT now(),
    changed_by        text REFERENCES users (id),
    changed_at        timestamptz,
    removed_by        text REFERENCES users (id),
    removed_at        timestamptz,
    CHECK ((removed_at IS NULL) = (removed_by IS NULL))
);

CREATE INDEX engagement_subtasks_task_idx ON engagement_subtasks (task_id) WHERE removed_at IS NULL;
CREATE INDEX engagement_subtasks_assignee_idx ON engagement_subtasks (assignee) WHERE removed_at IS NULL;

ALTER TABLE engagement_time ADD COLUMN subtask_id bigint REFERENCES engagement_subtasks (id);

CREATE TABLE engagement_notes (
    id            bigserial PRIMARY KEY,
    engagement_id bigint NOT NULL REFERENCES engagements (id) ON DELETE CASCADE,
    task_id       bigint NOT NULL REFERENCES engagement_tasks (id) ON DELETE CASCADE,
    subtask_id    bigint REFERENCES engagement_subtasks (id),
    author        text NOT NULL REFERENCES users (id),
    body          text NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
    created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX engagement_notes_task_idx ON engagement_notes (task_id, created_at DESC);

CREATE TABLE engagement_client_updates (
    id            bigserial PRIMARY KEY,
    engagement_id bigint NOT NULL REFERENCES engagements (id) ON DELETE CASCADE,
    body          text NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
    author        text NOT NULL REFERENCES users (id),
    created_at    timestamptz NOT NULL DEFAULT now(),
    withdrawn_by  text REFERENCES users (id),
    withdrawn_at  timestamptz,
    CHECK ((withdrawn_at IS NULL) = (withdrawn_by IS NULL))
);

CREATE INDEX engagement_client_updates_idx ON engagement_client_updates (engagement_id, created_at DESC);

CREATE TABLE client_portal_links (
    id             bigserial PRIMARY KEY,
    tenant_id      text NOT NULL REFERENCES tenants (id),
    client_id      text NOT NULL,
    contact_name   text NOT NULL CHECK (length(contact_name) BETWEEN 1 AND 120),
    contact_email  text,
    token_sha256   text NOT NULL UNIQUE CHECK (token_sha256 ~ '^[0-9a-f]{64}$'),
    created_by     text NOT NULL REFERENCES users (id),
    created_at     timestamptz NOT NULL DEFAULT now(),
    expires_at     timestamptz NOT NULL,
    revoked_by     text REFERENCES users (id),
    revoked_at     timestamptz,
    last_opened_at timestamptz,
    CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);

CREATE INDEX client_portal_links_client_idx ON client_portal_links (tenant_id, client_id);
