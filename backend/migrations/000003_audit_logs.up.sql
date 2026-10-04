-- Append-only audit trail written by platform/audit (CLAUDE.md rule 7).
CREATE TABLE audit_logs (
    id          uuid PRIMARY KEY,
    school_id   uuid REFERENCES schools (id),
    actor_id    uuid REFERENCES users (id),
    action      text        NOT NULL,          -- e.g. "update", "password.change"
    entity      text        NOT NULL,          -- e.g. "marks", "user"
    entity_id   uuid,
    before      jsonb,
    after       jsonb,
    ip          text        NOT NULL DEFAULT '',
    request_id  text        NOT NULL DEFAULT '',
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_logs_school_created ON audit_logs (school_id, created_at DESC);
CREATE INDEX idx_audit_logs_entity ON audit_logs (school_id, entity, entity_id);
CREATE INDEX idx_audit_logs_actor ON audit_logs (actor_id);

-- Audit rows must never change: block UPDATE and DELETE at the database level.
CREATE OR REPLACE FUNCTION audit_logs_immutable() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_logs_immutable BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION audit_logs_immutable();
