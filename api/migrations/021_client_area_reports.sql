-- The client area and status reports.
--
-- A client contact is someone at a client whom PQP lets into the client area: added by a member of the client's
-- workspace, deactivated (never deleted) when they should no longer see it, so what they acknowledged stays
-- attributable to them. They sign in from a personal link; a link now belongs to one contact.
--
-- A status report tells a client about one engagement over a period. It starts as a draft built from the
-- engagement's own records; sending freezes it (content) exactly as the client receives it, numbers it within the
-- engagement and delivers it to the contacts chosen. Each recipient's first opening and acknowledgement are kept.

CREATE TABLE client_contacts (
    id              bigserial PRIMARY KEY,
    tenant_id       text NOT NULL REFERENCES tenants (id),
    client_id       text NOT NULL,
    name            text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
    email           text CHECK (email IS NULL OR char_length(email) <= 200),
    job_title       text CHECK (job_title IS NULL OR char_length(job_title) <= 120),
    created_by      text NOT NULL REFERENCES users (id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    deactivated_by  text REFERENCES users (id),
    deactivated_at  timestamptz,
    last_seen_at    timestamptz
);
CREATE INDEX client_contacts_client ON client_contacts (tenant_id, client_id);
CREATE UNIQUE INDEX client_contacts_one_email ON client_contacts (tenant_id, client_id, lower(email))
    WHERE email IS NOT NULL AND deactivated_at IS NULL;

ALTER TABLE client_portal_links ADD COLUMN contact_id bigint REFERENCES client_contacts (id);
CREATE INDEX client_portal_links_contact ON client_portal_links (contact_id);

CREATE TABLE engagement_reports (
    id               bigserial PRIMARY KEY,
    engagement_id    bigint NOT NULL REFERENCES engagements (id),
    number           integer,                -- given when sent: 1, 2, 3 within the engagement
    period_start     date NOT NULL,
    period_end       date NOT NULL,
    overall          text NOT NULL DEFAULT 'on_track' CHECK (overall IN ('on_track', 'at_risk', 'off_track')),
    summary          text NOT NULL DEFAULT '' CHECK (char_length(summary) <= 6000),
    next_steps       text NOT NULL DEFAULT '' CHECK (char_length(next_steps) <= 4000),
    risks            text NOT NULL DEFAULT '' CHECK (char_length(risks) <= 4000),
    client_actions   text NOT NULL DEFAULT '' CHECK (char_length(client_actions) <= 4000),
    content          jsonb,                  -- the report exactly as sent; null while it is a draft
    content_sha256   text,
    created_by       text NOT NULL REFERENCES users (id),
    created_at       timestamptz NOT NULL DEFAULT now(),
    changed_by       text REFERENCES users (id),
    changed_at       timestamptz,
    sent_by          text REFERENCES users (id),
    sent_at          timestamptz,
    withdrawn_by     text REFERENCES users (id),
    withdrawn_at     timestamptz,
    withdraw_reason  text CHECK (withdraw_reason IS NULL OR char_length(withdraw_reason) <= 500),
    CHECK (period_end >= period_start),
    CHECK ((sent_at IS NULL) = (content IS NULL) AND (sent_at IS NULL) = (number IS NULL)),
    CHECK (withdrawn_at IS NULL OR sent_at IS NOT NULL),
    UNIQUE (engagement_id, number)
);
CREATE INDEX engagement_reports_engagement ON engagement_reports (engagement_id);
-- one draft at a time per engagement: writing a report opens the draft already started
CREATE UNIQUE INDEX engagement_reports_one_draft ON engagement_reports (engagement_id) WHERE sent_at IS NULL;

CREATE TABLE engagement_report_recipients (
    report_id        bigint NOT NULL REFERENCES engagement_reports (id),
    contact_id       bigint NOT NULL REFERENCES client_contacts (id),
    first_opened_at  timestamptz,
    acknowledged_at  timestamptz,
    comment          text CHECK (comment IS NULL OR char_length(comment) <= 2000),
    PRIMARY KEY (report_id, contact_id)
);
CREATE INDEX engagement_report_recipients_contact ON engagement_report_recipients (contact_id);

-- A contact at each of the two fictional clients, so the client area can be tried from the person switcher.
INSERT INTO client_contacts (tenant_id, client_id, name, email, job_title, created_by) VALUES
    ('pqp', 'halcyra', 'Priya Natarajan', 'priya.natarajan@bluefield.example', 'Head of Quality', 'consultant-halcyra'),
    ('pqp', 'ferrowmoor', 'Martin Okafor', 'martin.okafor@kingsley.example', 'QA Director', 'consultant-ferrowmoor');
