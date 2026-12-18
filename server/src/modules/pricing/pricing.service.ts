import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { AppError } from '../../utils/AppError';
import { addDays, dateOnlyToDate, dateToDateOnly, todayInHotel } from '../../utils/dates';
import { decimalToCents, formatCents } from '../../utils/money';
import { calculateStayPrice, validateStay, type NightlyPrice, type SeasonRule } from './pricing.calculator';
import { applyPromo, type PromoRule } from './pricing.promo';
import type { QuoteInput } from './pricing.schemas';

type Db = Prisma.TransactionClient | typeof prisma;

// Loads the seasons that touch a stay (the nights from check-in up to the last night) as plain rules
// for the calculator. With a room type: that type's seasons plus the all-room-types ones.
// Without one: every season (used when pricing several room types at once).
export async function loadSeasonRules(
  checkIn: string,
  checkOut: string,
  roomTypeId?: string,
  db: Db = prisma,
): Promise<SeasonRule[]> {
  const lastNight = addDays(checkOut, -1);
  const rows = await db.seasonalRate.findMany({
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

export type PricedPromo =
  | { code: string; applied: true; id: string; discountType: 'PERCENTAGE' | 'FIXED'; discountValue: number }
  | { code: string; applied: false; reason: string };

export interface PricedStay {
  nights: number;
  nightly: NightlyPrice[];
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  promo: PricedPromo | null;
}

// THE price of a stay, in one place. Both the public quote and a real booking call this,
// so a guest is always charged exactly the price they were shown.
// It reads prices, seasons and the promo code, and changes nothing.
export async function priceStay(
  input: {
    roomType: { id: string; basePrice: { toFixed(n: number): string }; weekendMultiplier: { toNumber(): number } };
    checkIn: string;
    checkOut: string;
    promoCode?: string;
    now: Date;
  },
  db: Db = prisma,
): Promise<PricedStay> {
  const seasons = await loadSeasonRules(input.checkIn, input.checkOut, input.roomType.id, db);

  const stay = calculateStayPrice({
    basePriceCents: decimalToCents(input.roomType.basePrice),
    weekendMultiplier: input.roomType.weekendMultiplier.toNumber(),
    roomTypeId: input.roomType.id,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    seasons,
  });

  let discountCents = 0;
  let promo: PricedPromo | null = null;

  if (input.promoCode) {
    const row = await db.promoCode.findUnique({ where: { code: input.promoCode } });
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
    const result = applyPromo(rule, { nights: stay.nights, subtotalCents: stay.subtotalCents, now: input.now });

    if (result.applied) {
      discountCents = result.discountCents;
      promo = {
        code: input.promoCode,
        applied: true,
        id: row!.id,
        discountType: row!.discountType,
        discountValue: row!.discountValue.toNumber(),
      };
    } else {
      promo = { code: input.promoCode, applied: false, reason: result.reason };
    }
  }

  return {
    nights: stay.nights,
    nightly: stay.nightly,
    subtotalCents: stay.subtotalCents,
    discountCents,
    totalCents: stay.subtotalCents - discountCents,
    promo,
  };
}

function nightlyDto(n: NightlyPrice) {
  return {
    date: n.date,
    dayType: n.dayType,
    weekendMultiplier: n.weekendMultiplier.toFixed(2),
    season: n.season ? { name: n.season.name, multiplier: n.season.multiplier.toFixed(2) } : null,
    price: formatCents(n.priceCents),
  };
}

// A price check. It does NOT reserve anything and does NOT use up a promo code.
export async function getQuote(input: QuoteInput, now: Date = new Date()) {
  const nights = validateStay(input.checkIn, input.checkOut, todayInHotel(now));

  const roomType = await prisma.roomType.findUnique({ where: { id: input.roomTypeId } });
  if (!roomType) throw AppError.notFound('Room type not found');

  const priced = await priceStay({ roomType, checkIn: input.checkIn, checkOut: input.checkOut, promoCode: input.promoCode, now });

  // A bad code does not fail the quote: the guest still sees the price, plus why the code was not used.
  const promo = !priced.promo
    ? null
    : priced.promo.applied
      ? { code: priced.promo.code, applied: true, discountType: priced.promo.discountType }
      : { code: priced.promo.code, applied: false, reason: priced.promo.reason };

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
    nightly: priced.nightly.map(nightlyDto),
    subtotal: formatCents(priced.subtotalCents),
    promo,
    discount: formatCents(priced.discountCents),
    total: formatCents(priced.totalCents),
  };
}

// The permanent record saved on a booking: exactly how its price was worked out, as it was that day.
// Prices, seasons and promo codes can change later; this copy never does, so an old booking can
// always be explained to the guest, an invoice can be produced from it, and a refund can be checked.
export function buildPriceSnapshot(
  priced: PricedStay,
  roomType: { id: string; name: string; basePrice: { toFixed(n: number): string }; weekendMultiplier: { toFixed(n: number): string } },
  now: Date,
) {
  return {
    pricedAt: now.toISOString(),
    roomType: {
      id: roomType.id,
      name: roomType.name,
      basePrice: formatCents(decimalToCents(roomType.basePrice)),
      weekendMultiplier: roomType.weekendMultiplier.toFixed(2),
    },
    nights: priced.nights,
    nightly: priced.nightly.map((n) => ({ ...nightlyDto(n), priceCents: n.priceCents })),
    subtotal: formatCents(priced.subtotalCents),
    promo:
      priced.promo && priced.promo.applied
        ? { code: priced.promo.code, discountType: priced.promo.discountType, discountValue: priced.promo.discountValue }
        : null,
    discount: formatCents(priced.discountCents),
    total: formatCents(priced.totalCents),
    cents: { subtotal: priced.subtotalCents, discount: priced.discountCents, total: priced.totalCents },
  };
}
