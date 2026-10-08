-- Phase 7: fees. All money is BIGINT poisha (1 BDT = 100 poisha), never float.

CREATE TABLE fee_heads (
    id          uuid PRIMARY KEY,
    school_id   uuid        NOT NULL REFERENCES schools (id),
    name        text        NOT NULL,                -- "Tuition Fee"
    name_bn     text        NOT NULL DEFAULT '',     -- "বেতন"
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    deleted_at  timestamptz
);
CREATE UNIQUE INDEX uq_fee_heads_name ON fee_heads (school_id, name) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_fee_heads_updated_at BEFORE UPDATE ON fee_heads
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- What a class pays for a head in a year.
--   monthly: on every monthly invoice
--   yearly:  once per enrollment, on its first invoice of the year
CREATE TABLE fee_structures (
    id                uuid PRIMARY KEY,
    school_id         uuid        NOT NULL REFERENCES schools (id),
    academic_year_id  uuid        NOT NULL REFERENCES academic_years (id),
    class_id          uuid        NOT NULL REFERENCES classes (id),
    fee_head_id       uuid        NOT NULL REFERENCES fee_heads (id),
    amount_poisha     bigint      NOT NULL CHECK (amount_poisha > 0),
    frequency         text        NOT NULL CHECK (frequency IN ('monthly', 'yearly')),
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now(),
    deleted_at        timestamptz
);
CREATE UNIQUE INDEX uq_fee_structures ON fee_structures (academic_year_id, class_id, fee_head_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_fee_structures_lookup ON fee_structures (school_id, academic_year_id, class_id) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_fee_structures_updated_at BEFORE UPDATE ON fee_structures
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Per-school, per-kind, per-year counters for invoice and receipt numbers.
CREATE TABLE fee_counters (
    school_id   uuid        NOT NULL REFERENCES schools (id),
    kind        text        NOT NULL CHECK (kind IN ('invoice', 'receipt')),
    year        integer     NOT NULL,
    last_value  integer     NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (school_id, kind, year)
);
CREATE TRIGGER trg_fee_counters_updated_at BEFORE UPDATE ON fee_counters
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- One invoice per enrollment per billing month (the unique index makes the
-- monthly generation idempotent: running it twice creates nothing new).
CREATE TABLE invoices (
    id                uuid PRIMARY KEY,
    school_id         uuid        NOT NULL REFERENCES schools (id),
    invoice_no        text        NOT NULL,
    enrollment_id     uuid        NOT NULL REFERENCES enrollments (id),
    academic_year_id  uuid        NOT NULL REFERENCES academic_years (id),
    class_id          uuid        NOT NULL REFERENCES classes (id),
    section_id        uuid        NOT NULL REFERENCES sections (id),
    period            date        NOT NULL CHECK (EXTRACT(DAY FROM period) = 1),  -- first day of the billed month
    issue_date        date        NOT NULL,
    due_date          date        NOT NULL,
    total_poisha      bigint      NOT NULL CHECK (total_poisha >= 0),
    discount_poisha   bigint      NOT NULL DEFAULT 0 CHECK (discount_poisha >= 0),
    paid_poisha       bigint      NOT NULL DEFAULT 0 CHECK (paid_poisha >= 0),
    status            text        NOT NULL DEFAULT 'unpaid'
                      CHECK (status IN ('unpaid', 'partial', 'paid', 'waived', 'cancelled')),
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_invoices_not_overpaid CHECK (discount_poisha + paid_poisha <= total_poisha)
);
CREATE UNIQUE INDEX uq_invoices_no ON invoices (school_id, invoice_no);
CREATE UNIQUE INDEX uq_invoices_enrollment_period ON invoices (enrollment_id, period);
CREATE INDEX idx_invoices_lookup ON invoices (school_id, period, class_id, section_id);
CREATE INDEX idx_invoices_enrollment ON invoices (school_id, enrollment_id);
CREATE TRIGGER trg_invoices_updated_at BEFORE UPDATE ON invoices
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE invoice_items (
    id             uuid PRIMARY KEY,
    school_id      uuid        NOT NULL REFERENCES schools (id),
    invoice_id     uuid        NOT NULL REFERENCES invoices (id) ON DELETE CASCADE,
    fee_head_id    uuid        NOT NULL REFERENCES fee_heads (id),
    description    text        NOT NULL,
    amount_poisha  bigint      NOT NULL CHECK (amount_poisha > 0),
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_invoice_items_invoice ON invoice_items (invoice_id);
CREATE INDEX idx_invoice_items_head ON invoice_items (school_id, fee_head_id);
CREATE TRIGGER trg_invoice_items_updated_at BEFORE UPDATE ON invoice_items
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- One payment = one money receipt (receipt_no). Online methods arrive in Phase 12.
CREATE TABLE payments (
    id             uuid PRIMARY KEY,
    school_id      uuid        NOT NULL REFERENCES schools (id),
    receipt_no     text        NOT NULL,
    invoice_id     uuid        NOT NULL REFERENCES invoices (id),
    enrollment_id  uuid        NOT NULL REFERENCES enrollments (id),
    amount_poisha  bigint      NOT NULL CHECK (amount_poisha > 0),
    method         text        NOT NULL DEFAULT 'cash' CHECK (method IN ('cash', 'bank', 'bkash', 'nagad', 'sslcommerz')),
    reference      text        NOT NULL DEFAULT '',
    notes          text        NOT NULL DEFAULT '',
    paid_at        timestamptz NOT NULL DEFAULT now(),
    received_by    uuid,                                 -- user id
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_payments_receipt ON payments (school_id, receipt_no);
CREATE INDEX idx_payments_invoice ON payments (invoice_id);
CREATE INDEX idx_payments_paid_at ON payments (school_id, paid_at);
CREATE TRIGGER trg_payments_updated_at BEFORE UPDATE ON payments
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO permissions (id, code, description) VALUES
    ('01920000-0000-7000-9000-000000000601', 'fees:read',      'View fee setup, invoices, dues and collection reports'),
    ('01920000-0000-7000-9000-000000000602', 'fees:write',     'Manage fee heads and structures, generate invoices'),
    ('01920000-0000-7000-9000-000000000603', 'payments:write', 'Collect payments and issue receipts'),
    ('01920000-0000-7000-9000-000000000604', 'fees:waive',     'Give discounts/waivers and cancel invoices (audited)');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN ('fees:read', 'fees:write', 'payments:write', 'fees:waive')
WHERE r.school_id IS NULL AND r.name IN ('super_admin', 'school_admin');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN ('fees:read', 'fees:write', 'payments:write')
WHERE r.school_id IS NULL AND r.name = 'accountant';
