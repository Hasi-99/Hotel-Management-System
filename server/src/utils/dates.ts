import { env } from '../config/env';

// Two kinds of "date" are used in this app:
//
//  1. DATE-ONLY values like "2026-12-25": check-in, check-out, season start/end.
//     They are the same calendar day for everybody, so the API sends them as plain
//     "YYYY-MM-DD" strings and the database stores them in `@db.Date` columns.
//
//  2. INSTANTS (exact moments), like promo codes' validFrom / validUntil.
//     "Valid until 31 Dec" has to mean the end of 31 Dec AT THE HOTEL, so we convert
//     using the hotel's timezone (HOTEL_TIMEZONE).

const DAY_MS = 24 * 60 * 60 * 1000;

// "2026-12-25" -> a Date at 00:00 UTC. Right for Prisma `@db.Date` columns.
export function dateOnlyToDate(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

// A `@db.Date` value read back from the database -> "2026-12-25".
export function dateToDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(dateOnly: string, days: number): string {
  return dateToDateOnly(new Date(dateOnlyToDate(dateOnly).getTime() + days * DAY_MS));
}

// Which calendar day is it at the hotel for this exact moment? -> "YYYY-MM-DD"
export function dateInHotel(instant: Date, timeZone: string = env.HOTEL_TIMEZONE): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

export function todayInHotel(now: Date = new Date(), timeZone: string = env.HOTEL_TIMEZONE): string {
  return dateInHotel(now, timeZone);
}

// How many minutes the zone is ahead of UTC at this moment (Colombo = +330).
function zoneOffsetMinutes(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const part = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  const wallClockAsUtc = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second'));
  return Math.round((wallClockAsUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60_000);
}

// The exact moment a day STARTS at the hotel: "2026-12-01" -> 2026-11-30T18:30:00Z for Colombo.
export function startOfDayInHotel(dateOnly: string, timeZone: string = env.HOTEL_TIMEZONE): Date {
  const [y, m, d] = dateOnly.split('-').map(Number);
  const asIfUtc = Date.UTC(y, m - 1, d);
  // Two passes so the answer is also right on days where daylight saving changes the offset.
  let result = asIfUtc - zoneOffsetMinutes(new Date(asIfUtc), timeZone) * 60_000;
  result = asIfUtc - zoneOffsetMinutes(new Date(result), timeZone) * 60_000;
  return new Date(result);
}

// The last millisecond of that day at the hotel (so "valid until" includes the whole last day).
export function endOfDayInHotel(dateOnly: string, timeZone: string = env.HOTEL_TIMEZONE): Date {
  return new Date(startOfDayInHotel(addDays(dateOnly, 1), timeZone).getTime() - 1);
}
