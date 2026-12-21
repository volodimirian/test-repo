/** Run on every new connection. `busy_timeout` makes a second server process wait for a write lock. */
export const PRAGMAS = `
PRAGMA busy_timeout = 5000;
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
`;

/** `COLLATE NOCASE` ignores case for ASCII letters only, so seed data uses ASCII names. */
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS cars (
  vin        TEXT PRIMARY KEY CHECK (length(vin) = 17),
  make       TEXT NOT NULL COLLATE NOCASE,
  model      TEXT NOT NULL COLLATE NOCASE,
  year       INTEGER NOT NULL CHECK (year BETWEEN 1980 AND 2100),
  price      INTEGER NOT NULL CHECK (price > 0),
  body_type  TEXT NOT NULL,
  fuel_type  TEXT NOT NULL,
  sold       INTEGER NOT NULL DEFAULT 0 CHECK (sold IN (0, 1))
) STRICT;

CREATE TABLE IF NOT EXISTS bookings (
  id              TEXT PRIMARY KEY,
  vin             TEXT NOT NULL REFERENCES cars (vin),
  slot_start      INTEGER NOT NULL,
  customer_name   TEXT NOT NULL,
  customer_email  TEXT,
  customer_phone  TEXT,
  created_at      INTEGER NOT NULL,
  CHECK (customer_email IS NOT NULL OR customer_phone IS NOT NULL)
) STRICT;

-- One row per occupied hour. hour_start is a full timestamp: date and hour, not only the hour.
-- A booking on 2027-01-05 at 12:00 stores 2027-01-05 12:00 and 2027-01-05 13:00,
-- so the car stays free at 12:00 on every other day.
-- The unique constraint is what makes overlapping bookings impossible.
CREATE TABLE IF NOT EXISTS booking_hours (
  booking_id  TEXT NOT NULL REFERENCES bookings (id),
  vin         TEXT NOT NULL REFERENCES cars (vin),
  hour_start  INTEGER NOT NULL,
  UNIQUE (vin, hour_start)
) STRICT;
`;
