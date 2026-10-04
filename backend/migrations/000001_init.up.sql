-- Shared helpers used by every later migration.

-- citext gives case-insensitive text (used for emails and usernames).
CREATE EXTENSION IF NOT EXISTS citext;

-- set_updated_at keeps updated_at current. Each table adds:
--   CREATE TRIGGER trg_<table>_updated_at BEFORE UPDATE ON <table>
--   FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
