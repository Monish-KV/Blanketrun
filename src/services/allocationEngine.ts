import {
  AllocationRecommendation,
  CompatibilityType,
  Donation,
  ItemType,
  Shelter,
  UrgencyLevel,
  WarmthGapResult,
} from '../types/domain';
import { ITEM_TYPE_LABELS } from '../utils/formatters';

const URGENCY_RANK: Record<UrgencyLevel, number> = {
  critical: 4,
  high: 3,
  moderate: 2,
  low: 1,
};

export interface UnmetDemandRow {
  shelterId: string;
  shelterName: string;
  district: string;
  warmthGapScore: number;
  priority: WarmthGapResult['priority'];
  blanketShortageBefore: number;
  blanketCovered: number;
  blanketUnmet: number;
  jacketShortageBefore: number;
  jacketCovered: number;
  jacketUnmet: number;
  totalUnmet: number;
}

export interface AllocationPlanSummary {
  recommendations: AllocationRecommendation[];
  totalAvailableInventory: number;
  totalRecommendedUnits: number;
  remainingInventoryAfterPlan: number;
  totalUnmetBefore: number;
  totalUnmetAfter: number;
  unmetDemandByShelter: UnmetDemandRow[];
  remainingByDonation: Record<string, number>;
}

const MATCH_PASSES: Array<{
  itemType: ItemType;
  targetNeed: 'blankets' | 'jackets';
  compatibility: CompatibilityType;
}> = [
  { itemType: 'blankets', targetNeed: 'blankets', compatibility: 'direct' },
  { itemType: 'jackets', targetNeed: 'jackets', compatibility: 'direct' },
  { itemType: 'sleeping_materials', targetNeed: 'blankets', compatibility: 'supplemental' },
  { itemType: 'warm_clothing', targetNeed: 'jackets', compatibility: 'supplemental' },
];

/**
 * Rule-based Allocation Recommendation Engine.
 *
 * Strictly guarantees:
 * 1. Never recommends more than a donation's available quantity.
 * 2. Never exceeds a shelter's remaining eligible shortage.
 * 3. Direct item matches always precede supplemental compatible substitutes.
 * 4. Higher Warmth Gap Score and shelter urgency are satisfied first.
 * 5. Partial allocations are generated automatically when inventory runs low.
 */
export function generateAllocationPlan(
  shelters: Shelter[],
  donations: Donation[],
  warmthGaps: WarmthGapResult[]
): AllocationPlanSummary {
  const shelterMap = new Map(shelters.map((s) => [s.id, s]));
  const gapMap = new Map(warmthGaps.map((g) => [g.shelterId, g]));

  // Mutable working balances so no item or shortage is double-counted
  const donationRemaining = new Map<string, number>();
  for (const donation of donations) {
    donationRemaining.set(donation.id, Math.max(0, donation.availableQuantity));
  }

  const remainingNeed = new Map<string, { blankets: number; jackets: number }>();
  const initialNeed = new Map<string, { blankets: number; jackets: number }>();
  const coveredNeed = new Map<string, { blankets: number; jackets: number }>();

  for (const gap of warmthGaps) {
    remainingNeed.set(gap.shelterId, {
      blankets: gap.blanketShortage,
      jackets: gap.jacketShortage,
    });
    initialNeed.set(gap.shelterId, {
      blankets: gap.blanketShortage,
      jackets: gap.jacketShortage,
    });
    coveredNeed.set(gap.shelterId, { blankets: 0, jackets: 0 });
  }

  const prioritizedGaps = [...warmthGaps].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const urgencyA = URGENCY_RANK[shelterMap.get(a.shelterId)?.urgency ?? 'low'];
    const urgencyB = URGENCY_RANK[shelterMap.get(b.shelterId)?.urgency ?? 'low'];
    if (urgencyB !== urgencyA) return urgencyB - urgencyA;
    return b.totalShortage - a.totalShortage;
  });

  const recommendations: AllocationRecommendation[] = [];
  let seq = 1;

  // Execute direct passes before supplemental passes
  for (const pass of MATCH_PASSES) {
    for (const gap of prioritizedGaps) {
      const shelter = shelterMap.get(gap.shelterId);
      const needs = remainingNeed.get(gap.shelterId);
      if (!shelter || !needs) continue;

      let shortage = needs[pass.targetNeed];
      if (shortage <= 0) continue;

      // Prefer donations in the same district first, then largest available batch
      const candidateDonations = donations
        .filter(
          (d) =>
            d.itemType === pass.itemType && (donationRemaining.get(d.id) ?? 0) > 0
        )
        .sort((a, b) => {
          const sameDistrictA = a.pickupDistrict === shelter.district ? 1 : 0;
          const sameDistrictB = b.pickupDistrict === shelter.district ? 1 : 0;
          if (sameDistrictB !== sameDistrictA) return sameDistrictB - sameDistrictA;
          return (donationRemaining.get(b.id) ?? 0) - (donationRemaining.get(a.id) ?? 0);
        });

      for (const donation of candidateDonations) {
        if (shortage <= 0) break;
        const available = donationRemaining.get(donation.id) ?? 0;
        if (available <= 0) continue;

        const allocateQty = Math.min(shortage, available);
        if (allocateQty <= 0) continue;

        const shortageAfter = shortage - allocateQty;
        const isPartial = shortageAfter > 0 || allocateQty < donation.availableQuantity;

        const matchLabel =
          pass.compatibility === 'direct'
            ? `Direct ${ITEM_TYPE_LABELS[donation.itemType].toLowerCase()} match`
            : `Supplemental substitute (${ITEM_TYPE_LABELS[donation.itemType].toLowerCase()} → ${pass.targetNeed})`;
        const localityNote =
          donation.pickupDistrict === shelter.district
            ? `same-district pickup in ${donation.pickupDistrict}`
            : `cross-district transfer from ${donation.pickupDistrict}`;
        const partialNote =
          shortageAfter > 0
            ? ` Partially reduces shortage from ${shortage} to ${shortageAfter}.`
            : ` Fully satisfies remaining ${pass.targetNeed} request.`;

        recommendations.push({
          id: `REC-${String(seq++).padStart(3, '0')}`,
          shelterId: shelter.id,
          shelterName: shelter.name,
          shelterDistrict: shelter.district,
          warmthGapScore: gap.score,
          priority: gap.priority,
          shelterUrgency: shelter.urgency,
          donationId: donation.id,
          donorName: donation.donorOrganization || donation.donorName,
          itemType: donation.itemType,
          targetNeedType: pass.targetNeed,
          compatibility: pass.compatibility,
          recommendedQuantity: allocateQty,
          donationAvailableBefore: available,
          shelterShortageBefore: shortage,
          shelterShortageAfter: shortageAfter,
          isPartial,
          reason: `${matchLabel} for ${gap.priority.toLowerCase()}-priority shelter (score ${gap.score}/100); ${localityNote}.${partialNote}`,
        });

        donationRemaining.set(donation.id, available - allocateQty);
        shortage = shortageAfter;
        needs[pass.targetNeed] = shortageAfter;

        const covered = coveredNeed.get(gap.shelterId);
        if (covered) {
          covered[pass.targetNeed] += allocateQty;
        }
      }
    }
  }

  const totalAvailableInventory = donations.reduce(
    (sum, d) => sum + Math.max(0, d.availableQuantity),
    0
  );
  const totalRecommendedUnits = recommendations.reduce(
    (sum, r) => sum + r.recommendedQuantity,
    0
  );
  const remainingInventoryAfterPlan = Math.max(
    0,
    totalAvailableInventory - totalRecommendedUnits
  );

  const unmetDemandByShelter: UnmetDemandRow[] = prioritizedGaps.map((gap) => {
    const init = initialNeed.get(gap.shelterId) ?? { blankets: 0, jackets: 0 };
    const cov = coveredNeed.get(gap.shelterId) ?? { blankets: 0, jackets: 0 };
    const blanketUnmet = Math.max(0, init.blankets - cov.blankets);
    const jacketUnmet = Math.max(0, init.jackets - cov.jackets);
    return {
      shelterId: gap.shelterId,
      shelterName: gap.shelterName,
      district: gap.district,
      warmthGapScore: gapMap.get(gap.shelterId)?.score ?? gap.score,
      priority: gap.priority,
      blanketShortageBefore: init.blankets,
      blanketCovered: cov.blankets,
      blanketUnmet,
      jacketShortageBefore: init.jackets,
      jacketCovered: cov.jackets,
      jacketUnmet,
      totalUnmet: blanketUnmet + jacketUnmet,
    };
  });

  const totalUnmetBefore = unmetDemandByShelter.reduce(
    (sum, row) => sum + row.blanketShortageBefore + row.jacketShortageBefore,
    0
  );
  const totalUnmetAfter = unmetDemandByShelter.reduce(
    (sum, row) => sum + row.totalUnmet,
    0
  );

  const remainingByDonation: Record<string, number> = {};
  donationRemaining.forEach((value, key) => {
    remainingByDonation[key] = value;
  });

  return {
    recommendations,
    totalAvailableInventory,
    totalRecommendedUnits,
    remainingInventoryAfterPlan,
    totalUnmetBefore,
    totalUnmetAfter,
    unmetDemandByShelter,
    remainingByDonation,
  };
}
