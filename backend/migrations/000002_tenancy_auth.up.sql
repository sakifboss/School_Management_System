-- Phase 1: tenants, users, RBAC and auth tokens.
-- IDs are UUID v7 generated in Go (time-ordered, index-friendly).

CREATE TABLE schools (
    id          uuid PRIMARY KEY,
    name        text        NOT NULL,
    code        citext      NOT NULL,           -- short unique slug, later used for subdomains
    address     text        NOT NULL DEFAULT '',
    phone       text        NOT NULL DEFAULT '',
    email       citext,
    timezone    text        NOT NULL DEFAULT 'Asia/Dhaka',
    is_active   boolean     NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    deleted_at  timestamptz
);
CREATE UNIQUE INDEX uq_schools_code ON schools (code) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_schools_updated_at BEFORE UPDATE ON schools
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE users (
    id             uuid PRIMARY KEY,
    -- NULL only for platform-level users (super_admin).
    school_id      uuid REFERENCES schools (id),
    email          citext      NOT NULL,
    password_hash  text        NOT NULL,
    full_name      text        NOT NULL,
    phone          text        NOT NULL DEFAULT '',
    locale         text        NOT NULL DEFAULT 'bn' CHECK (locale IN ('bn', 'en')),
    is_active      boolean     NOT NULL DEFAULT true,
    last_login_at  timestamptz,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    deleted_at     timestamptz
);
-- Email is the login identifier, so it is unique across the whole platform.
CREATE UNIQUE INDEX uq_users_email ON users (email) WHERE deleted_at IS NULL;
CREATE INDEX idx_users_school ON users (school_id) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE permissions (
    id           uuid PRIMARY KEY,
    code         text        NOT NULL UNIQUE,   -- e.g. "attendance:write"
    description  text        NOT NULL DEFAULT '',
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_permissions_updated_at BEFORE UPDATE ON permissions
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE roles (
    id           uuid PRIMARY KEY,
    -- NULL = built-in system role shared by every school.
    -- Non-NULL = custom role owned by that school.
    school_id    uuid REFERENCES schools (id),
    name         text        NOT NULL,
    description  text        NOT NULL DEFAULT '',
    is_system    boolean     NOT NULL DEFAULT false,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    deleted_at   timestamptz,
    CHECK (is_system = (school_id IS NULL))
);
CREATE UNIQUE INDEX uq_roles_system_name ON roles (name) WHERE school_id IS NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_roles_school_name ON roles (school_id, name) WHERE school_id IS NOT NULL AND deleted_at IS NULL;
CREATE TRIGGER trg_roles_updated_at BEFORE UPDATE ON roles
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE role_permissions (
    role_id        uuid NOT NULL REFERENCES roles (id) ON DELETE CASCADE,
    permission_id  uuid NOT NULL REFERENCES permissions (id) ON DELETE CASCADE,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (role_id, permission_id)
);
CREATE INDEX idx_role_permissions_permission ON role_permissions (permission_id);

CREATE TABLE user_roles (
    user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role_id     uuid NOT NULL REFERENCES roles (id) ON DELETE CASCADE,
    school_id   uuid REFERENCES schools (id),   -- denormalized for tenant-scoped queries
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, role_id)
);
CREATE INDEX idx_user_roles_role ON user_roles (role_id);
CREATE INDEX idx_user_roles_school ON user_roles (school_id);

CREATE TABLE refresh_tokens (
    id           uuid PRIMARY KEY,
    user_id      uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    school_id    uuid REFERENCES schools (id),
    -- SHA-256 of the raw token; the raw value only ever lives in the cookie.
    token_hash   bytea       NOT NULL UNIQUE,
    -- All tokens produced by rotating one login share a family. Reusing an
    -- already-rotated token revokes the whole family (likely theft).
    family_id    uuid        NOT NULL,
    expires_at   timestamptz NOT NULL,
    revoked_at   timestamptz,
    replaced_by  uuid REFERENCES refresh_tokens (id),
    user_agent   text        NOT NULL DEFAULT '',
    ip           text        NOT NULL DEFAULT '',
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_refresh_tokens_user ON refresh_tokens (user_id);
CREATE INDEX idx_refresh_tokens_family ON refresh_tokens (family_id);
CREATE TRIGGER trg_refresh_tokens_updated_at BEFORE UPDATE ON refresh_tokens
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE password_reset_tokens (
    id          uuid PRIMARY KEY,
    user_id     uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    school_id   uuid REFERENCES schools (id),
    token_hash  bytea       NOT NULL UNIQUE,
    expires_at  timestamptz NOT NULL,
    used_at     timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_password_reset_tokens_user ON password_reset_tokens (user_id);
CREATE TRIGGER trg_password_reset_tokens_updated_at BEFORE UPDATE ON password_reset_tokens
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
