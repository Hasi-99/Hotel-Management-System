import type { DiscountType, PromoCode } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { AppError } from '../../utils/AppError';
import { dateInHotel, endOfDayInHotel, startOfDayInHotel } from '../../utils/dates';
import type { CreatePromoCodeInput, ListPromoCodesQuery, UpdatePromoCodeInput } from './promoCodes.schemas';

// Dates go out as hotel-local "YYYY-MM-DD", money as 2-decimal strings.
export function toPromoDto(promo: PromoCode) {
  return {
    id: promo.id,
    code: promo.code,
    discountType: promo.discountType,
    discountValue: promo.discountValue.toFixed(2),
    minNights: promo.minNights,
    validFrom: dateInHotel(promo.validFrom),
    validUntil: dateInHotel(promo.validUntil),
    maxUses: promo.maxUses,
    usedCount: promo.usedCount,
    remainingUses: promo.maxUses === null ? null : Math.max(0, promo.maxUses - promo.usedCount),
    isActive: promo.isActive,
    createdAt: promo.createdAt,
  };
}

async function findOrThrow(id: string) {
  const promo = await prisma.promoCode.findUnique({ where: { id } });
  if (!promo) throw AppError.notFound('Promo code not found');
  return promo;
}

function assertDiscountValid(type: DiscountType, value: number) {
  if (type === 'PERCENTAGE' && value > 100) {
    throw AppError.badRequest('A percentage discount cannot be more than 100');
  }
}

function assertDatesValid(validFrom: string, validUntil: string) {
  if (validUntil < validFrom) throw AppError.badRequest('validUntil must not be before validFrom');
}

export async function listPromoCodes(query: ListPromoCodesQuery) {
  const promos = await prisma.promoCode.findMany({
    where: { isActive: query.isActive },
    orderBy: { createdAt: 'desc' },
  });
  return promos.map(toPromoDto);
}

export async function getPromoCode(id: string) {
  return toPromoDto(await findOrThrow(id));
}

export async function createPromoCode(input: CreatePromoCodeInput) {
  assertDiscountValid(input.discountType, input.discountValue);
  assertDatesValid(input.validFrom, input.validUntil);

  const existing = await prisma.promoCode.findUnique({ where: { code: input.code } });
  if (existing) throw AppError.conflict(`Promo code ${input.code} already exists`);

  const created = await prisma.promoCode.create({
    data: {
      code: input.code,
      discountType: input.discountType,
      discountValue: input.discountValue,
      minNights: input.minNights ?? null,
      validFrom: startOfDayInHotel(input.validFrom),
      validUntil: endOfDayInHotel(input.validUntil),
      maxUses: input.maxUses ?? null,
      isActive: input.isActive ?? true,
    },
  });
  return toPromoDto(created);
}

export async function updatePromoCode(id: string, input: UpdatePromoCodeInput) {
  const existing = await findOrThrow(id);

  // Check the COMBINATION of old and new values, because a PATCH may send only one of them.
  assertDiscountValid(
    input.discountType ?? existing.discountType,
    input.discountValue ?? existing.discountValue.toNumber(),
  );
  assertDatesValid(
    input.validFrom ?? dateInHotel(existing.validFrom),
    input.validUntil ?? dateInHotel(existing.validUntil),
  );
  if (input.maxUses !== undefined && input.maxUses !== null && input.maxUses < existing.usedCount) {
    throw AppError.badRequest(`maxUses cannot be lower than the ${existing.usedCount} times it was already used`);
  }

  const updated = await prisma.promoCode.update({
    where: { id },
    data: {
      discountType: input.discountType,
      discountValue: input.discountValue,
      minNights: input.minNights,
      validFrom: input.validFrom ? startOfDayInHotel(input.validFrom) : undefined,
      validUntil: input.validUntil ? endOfDayInHotel(input.validUntil) : undefined,
      maxUses: input.maxUses,
      isActive: input.isActive,
    },
  });
  return toPromoDto(updated);
}

// There is deliberately no delete: bookings point at the promo code they used.
// To stop a code from working, set isActive to false.