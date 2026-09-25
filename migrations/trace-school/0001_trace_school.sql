-- Independent school-mode storage. Never apply this migration to the legacy
-- Sites database as a substitute for an explicitly verified data migration.
CREATE TABLE trace_school_documents (
  key TEXT PRIMARY KEY NOT NULL,
  revision INTEGER NOT NULL CHECK (revision >= 1 AND revision <= 9007199254740991),
  value TEXT NOT NULL CHECK (json_valid(value) AND length(CAST(value AS BLOB)) <= 1900000)
) WITHOUT ROWID;

-- The attempt identifies only the first successful execution. Later identical
-- retries cannot use it to write documents again. Guards are transient and are
-- removed in the same transaction; the durable ledger contains no record body.
CREATE TABLE trace_school_requests (
  id TEXT PRIMARY KEY NOT NULL,
  digest TEXT NOT NULL,
  attempt TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  guards TEXT CHECK (guards IS NULL OR json_valid(guards))
) WITHOUT ROWID;

-- Parentheses distinguish CASE END from the trigger END in D1's remote SQL
-- parser (cloudflare/workers-sdk#4727); SQLite guard semantics are unchanged.
CREATE TRIGGER trace_school_validate_request
BEFORE INSERT ON trace_school_requests
BEGIN
  SELECT (CASE WHEN EXISTS (
    SELECT 1 FROM trace_school_requests WHERE id = NEW.id AND digest <> NEW.digest
  ) THEN RAISE(ABORT, 'TRACE_D1_REQUEST_MISMATCH') END);
  -- The prior transaction already checked these guards. In particular, a lost
  -- response must not turn an identical retry into a stale-revision conflict.
  SELECT (CASE WHEN EXISTS (
    SELECT 1 FROM trace_school_requests WHERE id = NEW.id
  ) THEN RAISE(IGNORE) END);
  SELECT (CASE WHEN NEW.guards IS NULL OR json_type(NEW.guards) <> 'array'
    THEN RAISE(ABORT, 'TRACE_D1_INVALID_COMMIT') END);
  SELECT (CASE WHEN EXISTS (
    SELECT 1 FROM json_each(NEW.guards) AS expected
    LEFT JOIN trace_school_documents AS current
      ON current.key = json_extract(expected.value, '$.key')
    WHERE COALESCE(current.revision, 0) <> json_extract(expected.value, '$.revision')
  ) THEN RAISE(ABORT, 'TRACE_D1_REVISION_CONFLICT') END);
END;

CREATE TRIGGER trace_school_discard_request_guards
AFTER INSERT ON trace_school_requests
BEGIN
  UPDATE trace_school_requests SET guards = NULL WHERE id = NEW.id;
END;
