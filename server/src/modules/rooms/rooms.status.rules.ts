import type { Role, RoomStatus } from '@prisma/client';

// THE hotel rules for room status, in one place.
// Each line reads: "a room that is FROM can become TO, and these roles may do it".
// Anything not listed here is not allowed at all.
//
//   AVAILABLE ──check-in──► OCCUPIED ──check-out──► DIRTY ──cleaned──► AVAILABLE
//        │                                            │
//        └────────── problem found ──► MAINTENANCE ◄──┘      (repaired: back via DIRTY / AVAILABLE)
//
// This is a plain object (no database), so the booking code can reuse it later
// for check-in / check-out and we never end up with two sets of rules.

type Roles = readonly Role[];

const FRONT_DESK: Roles = ['ADMIN', 'RECEPTIONIST'];
const ANY_STAFF: Roles = ['ADMIN', 'RECEPTIONIST', 'HOUSEKEEPING'];

export const STATUS_TRANSITIONS: Record<RoomStatus, Partial<Record<RoomStatus, Roles>>> = {
  AVAILABLE: {
    OCCUPIED: FRONT_DESK, // check-in
    DIRTY: ANY_STAFF, // needs cleaning again (e.g. someone used the room)
    MAINTENANCE: ANY_STAFF, // anyone who spots a problem can report it
  },
  OCCUPIED: {
    DIRTY: FRONT_DESK, // check-out. A guest's room is never switched off or "freed" without checking out.
  },
  DIRTY: {
    AVAILABLE: ANY_STAFF, // housekeeping finished cleaning
    MAINTENANCE: ANY_STAFF,
  },
  MAINTENANCE: {
    AVAILABLE: FRONT_DESK, // only front desk / admin put a room back into service
    DIRTY: FRONT_DESK, // repaired, but needs cleaning first
  },
};

// Returns the roles allowed to make this change, or undefined if the change is not allowed at all.
export function rolesAllowedFor(from: RoomStatus, to: RoomStatus): Roles | undefined {
  return STATUS_TRANSITIONS[from][to];
}

export function nextStatuses(from: RoomStatus): string[] {
  return Object.keys(STATUS_TRANSITIONS[from]);
}
