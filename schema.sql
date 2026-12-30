CREATE TABLE IF NOT EXISTS slots(id TEXT PRIMARY KEY, starts TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS bookings(
  id TEXT PRIMARY KEY, slot_id TEXT NOT NULL, starts TEXT NOT NULL, service TEXT NOT NULL,
  details TEXT NOT NULL, manage_hash TEXT UNIQUE NOT NULL, status TEXT NOT NULL,
  hold_expires INTEGER NOT NULL, payment_intent TEXT, created INTEGER NOT NULL);
-- The database itself refuses to book one time slot twice.
CREATE UNIQUE INDEX IF NOT EXISTS one_per_slot ON bookings(slot_id) WHERE status IN ('held','paid','done');
CREATE TABLE IF NOT EXISTS hits(k TEXT PRIMARY KEY, n INTEGER NOT NULL, reset INTEGER NOT NULL);
