"""The client area: the people at a client who use it, how they sign in, and what they see there.

A client contact is someone at a client whom PQP lets into the client area: their name, email and job title,
added by a member of the client's workspace, and deactivated, never deleted, when they should no longer see it.
They sign in from a personal link, valid for 30 days, revocable, and stored only as the SHA-256 of its token, so
the link is shown once, when it is made; a new link replaces the contact's earlier one. In the demo they are also
in the person switcher, as PQP's own people are.

A contact sees only their own client: each engagement's progress, the hours used against the hours agreed for
each statement-of-work task, the deliverables to come, the updates PQP has published and the status reports PQP
has sent. Never money, the team's subtasks, notes or time entries, or who booked which hours.
"""

import hashlib
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import psycopg

from app import drafting
from app.audit import append_event
from app.engagements import EngagementRefused, _receipt

LINK_DAYS = 30
NAME_MAX = 120
TITLE_MAX = 120
PERSONA_PREFIX = "client:"


@dataclass
class Contact:
    id: int
    tenant_id: str
    client_id: str
    name: str
    email: str | None
    job_title: str | None

    @property
    def actor(self) -> str:
        return f"client_contact:{self.id}"


CONTACT_SQL = "SELECT id, tenant_id, client_id, name, email, job_title FROM client_contacts WHERE deactivated_at IS NULL"
SIGN_IN_FIRST = "Sign in to the client area from the link PQP sent you."


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _link_state(expires_at: datetime, revoked_at: datetime | None, now: datetime) -> str:
    return "revoked" if revoked_at else "expired" if expires_at <= now else "open"


# --- who is looking ---------------------------------------------------------------------------------------------

def contact_by_persona(conn: psycopg.Connection, persona: str) -> Contact:
    """A contact chosen in the demo's person switcher ("client:<id>")."""
    number = persona[len(PERSONA_PREFIX):] if persona.startswith(PERSONA_PREFIX) else ""
    row = conn.execute(CONTACT_SQL + " AND id = %s", (int(number),)).fetchone() if number.isdigit() else None
    if row is None:
        raise EngagementRefused(401, SIGN_IN_FIRST)
    return Contact(*row)


def contact_by_token(conn: psycopg.Connection, token: str) -> Contact:
    """A contact signed in from their link: it must still be open and the contact still active."""
    row = conn.execute(
        """SELECT c.id, c.tenant_id, c.client_id, c.name, c.email, c.job_title, l.expires_at, l.revoked_at
             FROM client_portal_links l JOIN client_contacts c ON c.id = l.contact_id
            WHERE l.token_sha256 = %s AND c.deactivated_at IS NULL""", (_token_hash(token),)).fetchone()
    if row is None or _link_state(row[6], row[7], datetime.now(UTC)) != "open":
        raise EngagementRefused(401, "Your sign-in link no longer works. Ask your PQP consultant for a new one.")
    return Contact(*row[:6])


def viewer(conn: psycopg.Connection, persona: str | None, token: str | None) -> Contact:
    """The contact a client-area request is for: from their link when there is one, else the demo's switcher."""
    if token:
        return contact_by_token(conn, token)
    if persona:
        return contact_by_persona(conn, persona)
    raise EngagementRefused(401, SIGN_IN_FIRST)


def link_state(conn: psycopg.Connection, token: str) -> dict:
    """Whether a sign-in link opens the client area, before the browser keeps it as the session. Records the
    opening. Caller commits."""
    row = conn.execute(
        """SELECT l.id, l.expires_at, l.revoked_at, c.id, c.name, c.deactivated_at
             FROM client_portal_links l LEFT JOIN client_contacts c ON c.id = l.contact_id
            WHERE l.token_sha256 = %s""", (_token_hash(token),)).fetchone()
    if row is None:
        return {"state": "invalid"}
    lid, expires_at, revoked_at, contact_id, name, deactivated_at = row
    # a link made before links belonged to a contact, or for someone since deactivated, no longer signs anyone in
    state = "revoked" if contact_id is None or deactivated_at else _link_state(expires_at, revoked_at, datetime.now(UTC))
    if state != "open":
        return {"state": state}
    conn.execute("UPDATE client_portal_links SET last_opened_at = now() WHERE id = %s", (lid,))
    return {"state": "open", "contact_id": contact_id, "contact_name": name, "expires_at": expires_at.isoformat()}


# --- the demo's person switcher ---------------------------------------------------------------------------------

def personas(conn: psycopg.Connection) -> list[dict]:
    """Active contacts, in the shape of PQP's personas, for the demo's person switcher."""
    rows = conn.execute(
        """SELECT c.id, c.name, c.job_title, c.client_id, c.tenant_id FROM client_contacts c
             JOIN tenants t ON t.id = c.tenant_id JOIN users u ON u.id = c.created_by
            WHERE c.deactivated_at IS NULL AND t.active AND NOT u.is_test ORDER BY c.client_id, c.name""").fetchall()
    names: dict[tuple[str, str], str] = {}
    out = []
    for cid, name, title, client_id, tenant_id in rows:
        key = (tenant_id, client_id)
        if key not in names:
            names[key] = client_name(conn, tenant_id, client_id)
        out.append({"id": f"{PERSONA_PREFIX}{cid}", "name": name, "title": title or "Client contact", "role": "client",
                    "can_sign": False, "teams": [], "organisation": names[key], "clients": [names[key]],
                    "client": client_id})
    return out


def client_name(conn: psycopg.Connection, tenant_id: str, client_id: str) -> str:
    """The client's name as its latest statement of work recorded it."""
    row = conn.execute("""SELECT client_name FROM engagements WHERE tenant_id = %s AND client_id = %s
                           ORDER BY created_at DESC, id DESC LIMIT 1""", (tenant_id, client_id)).fetchone()
    return row[0] if row else drafting.client_name(client_id)


# --- contacts, as PQP manages them --------------------------------------------------------------------------------

def contacts(conn: psycopg.Connection, tenant_id: str, client_id: str) -> list[dict]:
    """The client's contacts, active ones first, each with their latest sign-in link (never its token)."""
    now = datetime.now(UTC)
    latest = {cid: {"id": lid, "state": _link_state(ex, ra, now), "created_at": ca.isoformat(), "created_by_name": cb,
                    "expires_at": ex.isoformat(), "last_opened_at": lo.isoformat() if lo else None}
              for cid, lid, ca, cb, ex, ra, lo in conn.execute(
                  """SELECT DISTINCT ON (l.contact_id) l.contact_id, l.id, l.created_at, u.name, l.expires_at,
                            l.revoked_at, l.last_opened_at
                       FROM client_portal_links l JOIN users u ON u.id = l.created_by
                      WHERE l.tenant_id = %s AND l.client_id = %s AND l.contact_id IS NOT NULL
                      ORDER BY l.contact_id, l.created_at DESC, l.id DESC""", (tenant_id, client_id))}
    return [{"id": cid, "name": name, "email": email, "job_title": title, "created_by_name": cb,
             "created_at": ca.isoformat(), "active": da is None, "deactivated_at": da.isoformat() if da else None,
             "deactivated_by_name": db, "last_seen_at": seen.isoformat() if seen else None, "link": latest.get(cid)}
            for cid, name, email, title, cb, ca, da, db, seen in conn.execute(
                """SELECT c.id, c.name, c.email, c.job_title, u.name, c.created_at, c.deactivated_at, d.name,
                          c.last_seen_at
                     FROM client_contacts c JOIN users u ON u.id = c.created_by
                     LEFT JOIN users d ON d.id = c.deactivated_by
                    WHERE c.tenant_id = %s AND c.client_id = %s
                    ORDER BY c.deactivated_at IS NOT NULL, c.name""", (tenant_id, client_id))]


def _runner(conn: psycopg.Connection, persona_id: str, client_id: str) -> drafting.Persona:
    from app.engagement_work import _workspace_runner
    return _workspace_runner(conn, persona_id, client_id)


def _clean(text: str | None, limit: int) -> str | None:
    return " ".join((text or "").split())[:limit] or None


def add_contact(conn: psycopg.Connection, persona_id: str, client_id: str, name: str, email: str | None,
                job_title: str | None) -> dict:
    """Let someone at the client into the client area. Caller commits."""
    p = _runner(conn, persona_id, client_id)
    name = _clean(name, NAME_MAX)
    if not name:
        raise EngagementRefused(422, "Give the contact's name.")
    email = (email or "").strip() or None
    if email and not drafting.EMAIL.match(email):
        raise EngagementRefused(422, "That email address does not look right.")
    title = _clean(job_title, TITLE_MAX)
    if email and conn.execute("""SELECT 1 FROM client_contacts WHERE tenant_id = %s AND client_id = %s
                                  AND lower(email) = lower(%s) AND deactivated_at IS NULL""",
                              (p.tenant_id, client_id, email)).fetchone():
        raise EngagementRefused(409, "Someone at this client already has this email address.")
    cid = conn.execute("""INSERT INTO client_contacts (tenant_id, client_id, name, email, job_title, created_by)
                          VALUES (%s, %s, %s, %s, %s, %s) RETURNING id""",
                       (p.tenant_id, client_id, name, email, title, p.id)).fetchone()[0]
    recorded = append_event(conn, f"user:{p.id}", "client_contact_added", {
        "client": client_id, "contact_id": cid, "name": name, "email": email, "job_title": title})
    return {"id": cid, "receipt": _receipt(recorded)}


def _contact_row(conn: psycopg.Connection, p: drafting.Persona, client_id: str, contact_id: int) -> tuple:
    row = conn.execute("""SELECT name, email, deactivated_at FROM client_contacts
                           WHERE id = %s AND tenant_id = %s AND client_id = %s FOR UPDATE""",
                       (contact_id, p.tenant_id, client_id)).fetchone()
    if row is None:
        raise EngagementRefused(404, "This client has no such contact.")
    return row


def _revoke_open_links(conn: psycopg.Connection, p: drafting.Persona, contact_id: int) -> list[int]:
    return [lid for (lid,) in conn.execute(
        """UPDATE client_portal_links SET revoked_by = %s, revoked_at = now()
            WHERE contact_id = %s AND revoked_at IS NULL AND expires_at > now() RETURNING id""", (p.id, contact_id))]


def deactivate_contact(conn: psycopg.Connection, persona_id: str, client_id: str, contact_id: int) -> dict:
    """Take a contact out of the client area: their link stops working; what they did stays theirs. Caller commits."""
    p = _runner(conn, persona_id, client_id)
    name, _, deactivated_at = _contact_row(conn, p, client_id, contact_id)
    if deactivated_at:
        raise EngagementRefused(409, "This contact is already deactivated.")
    revoked = _revoke_open_links(conn, p, contact_id)
    conn.execute("UPDATE client_contacts SET deactivated_by = %s, deactivated_at = now() WHERE id = %s", (p.id, contact_id))
    recorded = append_event(conn, f"user:{p.id}", "client_contact_deactivated", {
        "client": client_id, "contact_id": contact_id, "name": name, "links_revoked": revoked})
    return {"id": contact_id, "deactivated": True, "receipt": _receipt(recorded)}


def create_link(conn: psycopg.Connection, persona_id: str, client_id: str, contact_id: int) -> dict:
    """A 30-day sign-in link for one contact; it replaces their earlier link. The token is returned only here.
    Caller commits."""
    p = _runner(conn, persona_id, client_id)
    name, email, deactivated_at = _contact_row(conn, p, client_id, contact_id)
    if deactivated_at:
        raise EngagementRefused(409, "This contact is deactivated. Add them again to let them back in.")
    replaced = _revoke_open_links(conn, p, contact_id)
    token = secrets.token_urlsafe(32)
    expires = datetime.now(UTC) + timedelta(days=LINK_DAYS)
    lid = conn.execute(
        """INSERT INTO client_portal_links (tenant_id, client_id, contact_name, contact_email, token_sha256, created_by,
                                            expires_at, contact_id)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s) RETURNING id""",
        (p.tenant_id, client_id, name, email, _token_hash(token), p.id, expires, contact_id)).fetchone()[0]
    recorded = append_event(conn, f"user:{p.id}", "client_portal_link_created", {
        "client": client_id, "link_id": lid, "contact_id": contact_id, "contact": name, "email": email,
        "expires_at": expires.isoformat(), "replaces": replaced})
    return {"id": lid, "token": token, "expires_at": expires.isoformat(), "receipt": _receipt(recorded)}


def revoke_link(conn: psycopg.Connection, persona_id: str, client_id: str, link_id: int) -> dict:
    """Stop a sign-in link from working. Caller commits."""
    p = _runner(conn, persona_id, client_id)
    row = conn.execute("""SELECT revoked_at, contact_name, contact_id FROM client_portal_links
                           WHERE id = %s AND tenant_id = %s AND client_id = %s FOR UPDATE""",
                       (link_id, p.tenant_id, client_id)).fetchone()
    if row is None:
        raise EngagementRefused(404, "This client has no such link.")
    if row[0] is not None:
        raise EngagementRefused(409, "This link is already revoked.")
    conn.execute("UPDATE client_portal_links SET revoked_by = %s, revoked_at = now() WHERE id = %s", (p.id, link_id))
    recorded = append_event(conn, f"user:{p.id}", "client_portal_link_revoked",
                            {"client": client_id, "link_id": link_id, "contact": row[1], "contact_id": row[2]})
    return {"id": link_id, "revoked": True, "receipt": _receipt(recorded)}


# --- what the contact sees --------------------------------------------------------------------------------------

ENGAGEMENTS_SQL = """
SELECT e.id, e.title, e.status, e.sample,
       (SELECT coalesce(sum(t.allocated_hours), 0) FROM engagement_tasks t WHERE t.engagement_id = e.id),
       (SELECT coalesce(sum(t.allocated_hours), 0) FROM engagement_tasks t WHERE t.engagement_id = e.id AND t.status = 'done'),
       (SELECT coalesce(sum(x.hours), 0) FROM engagement_time x WHERE x.engagement_id = e.id AND x.voided_at IS NULL),
       (SELECT count(*) FROM engagement_tasks t WHERE t.engagement_id = e.id),
       (SELECT count(*) FROM engagement_tasks t WHERE t.engagement_id = e.id AND t.status = 'done'),
       (SELECT count(*) FROM engagement_tasks t WHERE t.engagement_id = e.id AND t.status = 'in_progress')
  FROM engagements e JOIN users u ON u.id = e.created_by
 WHERE e.tenant_id = %s AND e.client_id = %s AND NOT u.is_test
 ORDER BY e.status = 'completed', e.created_at DESC, e.id DESC
"""


def _contact(c: Contact) -> dict:
    return {"id": c.id, "name": c.name, "email": c.email, "job_title": c.job_title}


def me(conn: psycopg.Connection, c: Contact) -> dict:
    """Who is signed in, their client, its engagements (for the navigation) and how many reports are new to them."""
    from app import reports
    listed = [{"id": i, "title": t, "status": s, "sample": sample, "allocated_hours": float(a), "done_hours": float(d),
               "used_hours": float(u), "tasks": n, "tasks_done": nd, "tasks_in_progress": ni}
              for i, t, s, sample, a, d, u, n, nd, ni in conn.execute(ENGAGEMENTS_SQL, (c.tenant_id, c.client_id))]
    return {"contact": _contact(c), "client": c.client_id, "client_name": client_name(conn, c.tenant_id, c.client_id),
            "engagements": listed, "unread_reports": reports.unread(conn, c)}


def home(conn: psycopg.Connection, c: Contact) -> dict:
    """The client's overview: every engagement as the client sees it, and the reports sent lately. Records that the
    contact was here. Caller commits."""
    from app import client_portal, reports
    conn.execute("UPDATE client_contacts SET last_seen_at = now() WHERE id = %s", (c.id,))
    view = client_portal.client_view(conn, c.tenant_id, c.client_id)
    return view | {"contact": _contact(c), "reports": reports.for_contact(conn, c),
                   "unread_reports": reports.unread(conn, c)}


def engagement(conn: psycopg.Connection, c: Contact, engagement_id: int) -> dict | None:
    """One engagement as the client sees it, with its status reports."""
    from app import client_portal, reports
    row = conn.execute(
        """SELECT e.id, e.title, e.sow_number, e.start_date, e.status, e.sample FROM engagements e
             JOIN users u ON u.id = e.created_by
            WHERE e.id = %s AND e.tenant_id = %s AND e.client_id = %s AND NOT u.is_test""",
        (engagement_id, c.tenant_id, c.client_id)).fetchone()
    if row is None:
        return None
    return client_portal.engagement_view(conn, row) | {
        "client_name": client_name(conn, c.tenant_id, c.client_id),
        "reports": reports.for_contact(conn, c, engagement_id)}
