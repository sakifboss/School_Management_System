-- Teacher T1: uploaded files kept in Postgres, and a photo per staff member.
--
-- stored_files backs platform/storage.DB: the API's free host (Render) wipes
-- its disk on every deploy, so file bytes live in the database instead. The
-- key is the same slash path the disk store used
-- ("schools/<id>/staff/<id>/photo"), so it already carries the school.

CREATE TABLE stored_files (
    key         text PRIMARY KEY CHECK (key <> '' AND key NOT LIKE '%..%'),
    content     bytea       NOT NULL,
    size        bigint      NOT NULL CHECK (size >= 0),
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_stored_files_updated_at BEFORE UPDATE ON stored_files
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- photo_key: the staff photo's storage key; NULL = no photo.
ALTER TABLE staff ADD COLUMN photo_key text;
