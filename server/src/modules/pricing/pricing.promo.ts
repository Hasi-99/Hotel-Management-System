import { percentOfCents } from '../../utils/money';

// PURE promo-code rules. The caller loads the code from the database and passes it in.

export interface PromoRule {
  code: string;
  discountType: 'PERCENTAGE' | 'FIXED';
  discountValue: number; // 10 = 10% (PERCENTAGE) or 10.00 off (FIXED)
  minNights: number | null;
  validFrom: Date;
  validUntil: Date;
  maxUses: number | null;
  usedCount: number;
  isActive: boolean;
}

export type PromoResult = { applied: true; discountCents: number } | { applied: false; reason: string };

// One vague message for every "this code is not usable" case, whether the code is unknown,
// switched off, expired or used up. This endpoint is public, so we must not let someone
// who is guessing codes learn which guesses were "almost right".
export const PROMO_NOT_VALID = 'This promo code is not valid';

export function applyPromo(
  promo: PromoRule | null,
  ctx: { nights: number; subtotalCents: number; now: Date },
): PromoResult {
  if (!promo || !promo.isActive) return { applied: false, reason: PROMO_NOT_VALID };

  const t = ctx.now.getTime();
  if (t < promo.validFrom.getTime() || t > promo.validUntil.getTime()) {
    return { applied: false, reason: PROMO_NOT_VALID };
  }
  if (promo.maxUses !== null && promo.usedCount >= promo.maxUses) {
    return { applied: false, reason: PROMO_NOT_VALID };
  }

  // Only the guest holding a real code ever sees this one, and it tells them how to fix it.
  if (promo.minNights !== null && ctx.nights < promo.minNights) {
    return { applied: false, reason: `This code needs a stay of at least ${promo.minNights} nights` };
  }

  const wantedCents =
    promo.discountType === 'PERCENTAGE'
      ? percentOfCents(ctx.subtotalCents, promo.discountValue)
      : Math.round(promo.discountValue * 100);

  // A discount can never be bigger than the price, so a total is never negative.
  const discountCents = Math.min(wantedCents, ctx.subtotalCents);
  return { applied: true, discountCents };
}
