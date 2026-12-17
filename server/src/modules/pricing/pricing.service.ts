import { prisma } from '../../lib/prisma';
import { AppError } from '../../utils/AppError';
import { addDays, dateOnlyToDate, dateToDateOnly, todayInHotel } from '../../utils/dates';
import { decimalToCents, formatCents } from '../../utils/money';
import { calculateStayPrice, validateStay, type SeasonRule } from './pricing.calculator';
import { applyPromo, type PromoRule } from './pricing.promo';
import type { QuoteInput } from './pricing.schemas';

// Loads the seasons that touch a stay (the nights from check-in up to the last night) as plain rules
// for the calculator. With a room type: that type's seasons plus the all-room-types ones.
// Without one: every season (used when pricing several room types at once).
export async function loadSeasonRules(checkIn: string, checkOut: string, roomTypeId?: string): Promise<SeasonRule[]> {
  const lastNight = addDays(checkOut, -1);
  const rows = await prisma.seasonalRate.findMany({
    where: {
      ...(roomTypeId ? { OR: [{ roomTypeId: null }, { roomTypeId }] } : {}),
      startDate: { lte: dateOnlyToDate(lastNight) },
      endDate: { gte: dateOnlyToDate(checkIn) },
    },
  });
  return rows.map((s) => ({
    name: s.name,
    multiplier: s.multiplier.toNumber(),
    roomTypeId: s.roomTypeId,
    startDate: dateToDateOnly(s.startDate),
    endDate: dateToDateOnly(s.endDate),
  }));
}

// Works out what a stay costs. It does NOT reserve anything and does NOT use up a promo code:
// it is a price check. (Step B1 will reuse the same maths when a booking is actually created.)
export async function getQuote(input: QuoteInput, now: Date = new Date()) {
  const nights = validateStay(input.checkIn, input.checkOut, todayInHotel(now));

  const roomType = await prisma.roomType.findUnique({ where: { id: input.roomTypeId } });
  if (!roomType) throw AppError.notFound('Room type not found');

  const seasons = await loadSeasonRules(input.checkIn, input.checkOut, roomType.id);

  const stay = calculateStayPrice({
    basePriceCents: decimalToCents(roomType.basePrice),
    weekendMultiplier: roomType.weekendMultiplier.toNumber(),
    roomTypeId: roomType.id,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    seasons,
  });

  let discountCents = 0;
  let promo: null | { code: string; applied: boolean; discountType?: string; reason?: string } = null;

  if (input.promoCode) {
    const row = await prisma.promoCode.findUnique({ where: { code: input.promoCode } });
    const rule: PromoRule | null = row && {
      code: row.code,
      discountType: row.discountType,
      discountValue: row.discountValue.toNumber(),
      minNights: row.minNights,
      validFrom: row.validFrom,
      validUntil: row.validUntil,
      maxUses: row.maxUses,
      usedCount: row.usedCount,
      isActive: row.isActive,
    };
    const result = applyPromo(rule, { nights, subtotalCents: stay.subtotalCents, now });

    if (result.applied) {
      discountCents = result.discountCents;
      promo = { code: input.promoCode, applied: true, discountType: rule!.discountType };
    } else {
      // A bad code does not fail the whole quote: the guest still sees the price, plus why the code was not used.
      promo = { code: input.promoCode, applied: false, reason: result.reason };
    }
  }

  return {
    roomType: {
      id: roomType.id,
      name: roomType.name,
      capacity: roomType.capacity,
      basePrice: formatCents(decimalToCents(roomType.basePrice)),
    },
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    nights,
    nightly: stay.nightly.map((n) => ({
      date: n.date,
      dayType: n.dayType,
      weekendMultiplier: n.weekendMultiplier.toFixed(2),
      season: n.season ? { name: n.season.name, multiplier: n.season.multiplier.toFixed(2) } : null,
      price: formatCents(n.priceCents),
    })),
    subtotal: formatCents(stay.subtotalCents),
    promo,
    discount: formatCents(discountCents),
    total: formatCents(stay.subtotalCents - discountCents),
  };
}
