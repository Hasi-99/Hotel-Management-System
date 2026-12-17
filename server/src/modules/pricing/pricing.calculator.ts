import { AppError } from '../../utils/AppError';
import { addDays, dateOnlyToDate } from '../../utils/dates';

// PURE price maths: no database, no clock, no environment. Everything it needs is passed in,
// so it is easy to test exhaustively (see pricing.calculator.test.ts).
//
// Price of ONE NIGHT = base price  x  weekend multiplier  x  season multiplier
//   - weekend multiplier applies to Friday and Saturday NIGHTS (the night that starts that day)
//   - season multiplier comes from the season covering that night (see pickSeason)
//   - rounded ONCE per night, half-up, to whole cents
// The check-out day is NOT charged: a stay from the 10th to the 12th is 2 nights (10th, 11th).

export const MAX_NIGHTS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface SeasonRule {
  name: string;
  multiplier: number; // e.g. 1.5
  roomTypeId: string | null; // null = applies to every room type
  startDate: string; // "YYYY-MM-DD", inclusive
  endDate: string; // "YYYY-MM-DD", inclusive
}

export interface NightlyPrice {
  date: string;
  dayType: 'WEEKDAY' | 'WEEKEND';
  weekendMultiplier: number; // 1 on weekdays
  season: { name: string; multiplier: number } | null;
  priceCents: number;
}

export interface StayPrice {
  nights: number;
  nightly: NightlyPrice[];
  subtotalCents: number;
}

export function nightsBetween(checkIn: string, checkOut: string): number {
  return Math.round((dateOnlyToDate(checkOut).getTime() - dateOnlyToDate(checkIn).getTime()) / DAY_MS);
}

// Checks the dates of a stay and returns the number of nights.
// `today` is "today at the hotel" (passed in so this stays testable).
export function validateStay(checkIn: string, checkOut: string, today: string): number {
  const nights = nightsBetween(checkIn, checkOut);
  if (nights < 1) throw AppError.badRequest('Check-out must be after check-in');
  if (checkIn < today) throw AppError.badRequest('Check-in date cannot be in the past');
  if (nights > MAX_NIGHTS) throw AppError.badRequest(`A stay can be at most ${MAX_NIGHTS} nights`);
  return nights;
}

export function isWeekendNight(date: string): boolean {
  const day = dateOnlyToDate(date).getUTCDay(); // 0 = Sunday ... 5 = Friday, 6 = Saturday
  return day === 5 || day === 6;
}

// Which season (if any) prices this night?
//  - A season for THIS room type beats a season for all room types, even if it is cheaper.
//  - If several seasons of the same kind overlap, the highest multiplier wins (they do not stack).
export function pickSeason(date: string, roomTypeId: string, seasons: SeasonRule[]): SeasonRule | null {
  const matching = seasons.filter(
    (s) => s.startDate <= date && date <= s.endDate && (s.roomTypeId === null || s.roomTypeId === roomTypeId),
  );
  if (matching.length === 0) return null;

  const specific = matching.filter((s) => s.roomTypeId !== null);
  const pool = specific.length > 0 ? specific : matching;
  return pool.reduce((best, s) => (s.multiplier > best.multiplier ? s : best));
}

// Multipliers have at most 2 decimals, so we work in hundredths (1.15 -> 115) to avoid float errors.
const toHundredths = (multiplier: number) => Math.round(multiplier * 100);

function nightPriceCents(baseCents: number, weekendHundredths: number, seasonHundredths: number): number {
  const raw = BigInt(baseCents) * BigInt(weekendHundredths) * BigInt(seasonHundredths);
  return Number((raw + 5000n) / 10000n); // divide by 100 x 100, rounding half-up
}

export interface StayPriceInput {
  basePriceCents: number;
  weekendMultiplier: number;
  roomTypeId: string;
  checkIn: string;
  checkOut: string;
  seasons: SeasonRule[];
}

export function calculateStayPrice(input: StayPriceInput): StayPrice {
  const nights = nightsBetween(input.checkIn, input.checkOut);
  const nightly: NightlyPrice[] = [];
  let subtotalCents = 0;

  for (let i = 0; i < nights; i++) {
    const date = addDays(input.checkIn, i);
    const weekend = isWeekendNight(date);
    const weekendMultiplier = weekend ? input.weekendMultiplier : 1;
    const season = pickSeason(date, input.roomTypeId, input.seasons);

    const priceCents = nightPriceCents(
      input.basePriceCents,
      toHundredths(weekendMultiplier),
      toHundredths(season?.multiplier ?? 1),
    );

    nightly.push({
      date,
      dayType: weekend ? 'WEEKEND' : 'WEEKDAY',
      weekendMultiplier,
      season: season ? { name: season.name, multiplier: season.multiplier } : null,
      priceCents,
    });
    subtotalCents += priceCents;
  }

  return { nights, nightly, subtotalCents };
}
