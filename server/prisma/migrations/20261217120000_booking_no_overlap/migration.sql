-- Two active bookings must never hold the same room on overlapping nights.
--
-- The application already checks this before inserting (see availability.rules.ts), but a check
-- followed by an insert is not safe on its own: two guests booking the last room at the very same
-- moment could both pass the check. This constraint makes the DATABASE refuse the second booking,
-- whatever the application code does. It cannot be expressed in schema.prisma, so it lives here.
--
-- "[)" = check-in night included, check-out day excluded, so one guest leaving on the 12th and
-- another arriving on the 12th do NOT conflict (back-to-back stays are allowed).
-- Only PENDING / CONFIRMED / CHECKED_IN bookings count; cancelled, no-show and finished
-- stays do not hold a room (same list as BLOCKING_STATUSES in the code).

CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "Booking"
  ADD CONSTRAINT booking_no_overlap
  EXCLUDE USING gist (
    "roomId" WITH =,
    daterange("checkIn", "checkOut", '[)') WITH &&
  )
  WHERE ("status" IN ('PENDING', 'CONFIRMED', 'CHECKED_IN'));
