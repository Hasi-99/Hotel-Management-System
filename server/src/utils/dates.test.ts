import { describe, expect, it } from 'vitest';
import { addDays, dateInHotel, dateOnlyToDate, dateToDateOnly, endOfDayInHotel, startOfDayInHotel } from './dates';

describe('date-only helpers', () => {
  it('round-trips', () => {
    expect(dateToDateOnly(dateOnlyToDate('2026-12-25'))).toBe('2026-12-25');
  });
  it('adds days across month, year and leap-day boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(addDays('2026-12-16', -1)).toBe('2026-12-15');
  });
});

describe('hotel-local days (Asia/Colombo, UTC+5:30)', () => {
  it('a day starts and ends at the right UTC moments', () => {
    expect(startOfDayInHotel('2026-12-01', 'Asia/Colombo').toISOString()).toBe('2026-11-30T18:30:00.000Z');
    expect(endOfDayInHotel('2026-12-31', 'Asia/Colombo').toISOString()).toBe('2026-12-31T18:29:59.999Z');
  });
  it('tells which hotel day an instant falls in', () => {
    expect(dateInHotel(new Date('2026-12-31T18:29:59Z'), 'Asia/Colombo')).toBe('2026-12-31');
    expect(dateInHotel(new Date('2026-12-31T18:30:00Z'), 'Asia/Colombo')).toBe('2027-01-01');
  });
});

describe('daylight saving (America/New_York)', () => {
  it('handles the 23-hour day when clocks go forward', () => {
    expect(startOfDayInHotel('2026-03-08', 'America/New_York').toISOString()).toBe('2026-03-08T05:00:00.000Z');
    expect(startOfDayInHotel('2026-03-09', 'America/New_York').toISOString()).toBe('2026-03-09T04:00:00.000Z');
    expect(endOfDayInHotel('2026-03-08', 'America/New_York').toISOString()).toBe('2026-03-09T03:59:59.999Z');
  });
  it('start/end of every day of the year stay inside that day', () => {
    for (let i = 0; i < 365; i++) {
      const day = addDays('2026-01-01', i);
      const start = startOfDayInHotel(day, 'America/New_York');
      const end = endOfDayInHotel(day, 'America/New_York');
      expect(dateInHotel(start, 'America/New_York')).toBe(day);
      expect(dateInHotel(end, 'America/New_York')).toBe(day);
      expect(dateInHotel(new Date(start.getTime() - 1), 'America/New_York')).not.toBe(day);
      expect(dateInHotel(new Date(end.getTime() + 1), 'America/New_York')).not.toBe(day);
    }
  });
});
