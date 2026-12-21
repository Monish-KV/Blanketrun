import {
  AllocationRecommendation,
  AllocationRecord,
  CompatibilityType,
  Donation,
  DonationCondition,
  ItemType,
  Shelter,
  UrgencyLevel,
  WarmthGapResult,
} from '../types/domain';
import {
  computeShelterShortages,
  CONDITION_LABELS,
  ITEM_TYPE_LABELS,
} from '../utils/formatters';
import { getAllocatedQuantityFromRecords } from './donationService';

const URGENCY_RANK: Record<UrgencyLevel, number> = {
  critical: 4,
  high: 3,
  moderate: 2,
  low: 1,
};

const CONDITION_RANK: Record<DonationCondition, number> = {
  new: 3,
  refurbished: 2,
  gently_used: 1,
};

function isPositiveInteger(value: number): boolean {
  return Number.isFinite(value) && Number.isInteger(value) && value > 0;
}

function isNonNegativeInteger(value: number): boolean {
  return Number.isFinite(value) && Number.isInteger(value) && value >= 0;
}

function normalizeDistrict(district: string | undefined): string {
  return (district ?? '').trim().toLowerCase();
}

function getConditionRank(condition: DonationCondition | undefined): number {
  if (!condition) return 0;
  return CONDITION_RANK[condition] ?? 0;
}

function getConditionLabel(condition: DonationCondition | undefined): string {
  if (condition && condition in CONDITION_LABELS) {
    return CONDITION_LABELS[condition].toLowerCase();
  }
  return 'unknown';
}

function getEligibleAvailableQuantity(
  donation: Donation,
  allocations?: AllocationRecord[]
): number {
  if (!isPositiveInteger(donation.totalQuantity)) return 0;
  if (!isNonNegativeInteger(donation.availableQuantity)) return 0;
  if (donation.availableQuantity > donation.totalQuantity) return 0;
  if (donation.availableQuantity === 0) return 0;

  if (!allocations || allocations.length === 0) {
    return donation.availableQuantity;
  }

  const allocatedFromRecords = getAllocatedQuantityFromRecords(allocations, donation.id);
  if (!isNonNegativeInteger(allocatedFromRecords)) return 0;
  const unallocatedByRecords = Math.max(0, donation.totalQuantity - allocatedFromRecords);
  return Math.min(donation.availableQuantity, unallocatedByRecords);
}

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
 * 1. Validates donation total/available quantities before considering any batch.
 * 2. Deduplicates donation IDs and shelter/gap IDs so inventory or demand is never double-counted.
 * 3. Never recommends zero-inventory, invalid, or corrupted donations.
 * 4. Never allocates more than a donation's remaining eligible quantity or a shelter's remaining shortage.
 * 5. Direct item matches always precede supplemental compatible substitutes.
 * 6. Ranks eligible donations by same-district locality, condition (new > refurbished > gently used),
 *    then remaining available quantity, without rejecting usable donations.
 * 7. Higher Warmth Gap Score and shelter urgency are satisfied first with partial allocations when needed.
 */
export function generateAllocationPlan(
  shelters: Shelter[],
  donations: Donation[],
  warmthGaps: WarmthGapResult[],
  allocations?: AllocationRecord[]
): AllocationPlanSummary {
  // Deduplicate shelters by ID (first record wins)
  const shelterMap = new Map<string, Shelter>();
  for (const shelter of shelters) {
    if (!shelter.id || shelterMap.has(shelter.id)) continue;
    shelterMap.set(shelter.id, shelter);
  }

  // Deduplicate donations by ID (first record wins) and validate available balances
  const uniqueDonations: Donation[] = [];
  const seenDonationIds = new Set<string>();
  const initialDonationAvailable = new Map<string, number>();
  const donationRemaining = new Map<string, number>();

  for (const donation of donations) {
    if (!donation.id || seenDonationIds.has(donation.id)) continue;
    seenDonationIds.add(donation.id);

    const eligibleAvailable = getEligibleAvailableQuantity(donation, allocations);
    uniqueDonations.push(donation);
    initialDonationAvailable.set(donation.id, eligibleAvailable);
    donationRemaining.set(donation.id, eligibleAvailable);
  }

  // Keep only warmthGaps that reference an existing shelter, deduplicated by shelterId
  // (if duplicate gaps exist for the same shelter, retain the higher-scored entry)
  const gapMap = new Map<string, WarmthGapResult>();
  for (const gap of warmthGaps) {
    if (!shelterMap.has(gap.shelterId)) continue;
    const existing = gapMap.get(gap.shelterId);
    if (!existing || gap.score > existing.score) {
      gapMap.set(gap.shelterId, gap);
    }
  }

  const remainingNeed = new Map<string, { blankets: number; jackets: number }>();
  const initialNeed = new Map<string, { blankets: number; jackets: number }>();
  const coveredNeed = new Map<string, { blankets: number; jackets: number }>();

  for (const gap of gapMap.values()) {
    const shelter = shelterMap.get(gap.shelterId);
    if (!shelter) continue;

    const computedShortages = computeShelterShortages(shelter);
    const actualBlanketShortage = isNonNegativeInteger(computedShortages.blanketShortage)
      ? computedShortages.blanketShortage
      : 0;
    const actualJacketShortage = isNonNegativeInteger(computedShortages.jacketShortage)
      ? computedShortages.jacketShortage
      : 0;

    const safeGapBlankets = isNonNegativeInteger(gap.blanketShortage)
      ? gap.blanketShortage
      : actualBlanketShortage;
    const safeGapJackets = isNonNegativeInteger(gap.jacketShortage)
      ? gap.jacketShortage
      : actualJacketShortage;

    const blanketShortage = Math.min(safeGapBlankets, actualBlanketShortage);
    const jacketShortage = Math.min(safeGapJackets, actualJacketShortage);

    remainingNeed.set(gap.shelterId, {
      blankets: blanketShortage,
      jackets: jacketShortage,
    });
    initialNeed.set(gap.shelterId, {
      blankets: blanketShortage,
      jackets: jacketShortage,
    });
    coveredNeed.set(gap.shelterId, { blankets: 0, jackets: 0 });
  }

  const prioritizedGaps = [...gapMap.values()].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const urgencyA = URGENCY_RANK[shelterMap.get(a.shelterId)?.urgency ?? 'low'];
    const urgencyB = URGENCY_RANK[shelterMap.get(b.shelterId)?.urgency ?? 'low'];
    if (urgencyB !== urgencyA) return urgencyB - urgencyA;
    const needA = initialNeed.get(a.shelterId);
    const needB = initialNeed.get(b.shelterId);
    const totalA = (needA?.blankets ?? 0) + (needA?.jackets ?? 0);
    const totalB = (needB?.blankets ?? 0) + (needB?.jackets ?? 0);
    if (totalB !== totalA) return totalB - totalA;
    return a.shelterId.localeCompare(b.shelterId);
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

      const shelterDistrictNorm = normalizeDistrict(shelter.district);

      // Rank: same district first -> condition (new > refurbished > gently used) -> largest remaining batch -> ID
      const candidateDonations = uniqueDonations
        .filter(
          (d) =>
            d.itemType === pass.itemType && (donationRemaining.get(d.id) ?? 0) > 0
        )
        .sort((a, b) => {
          const sameDistrictA =
            shelterDistrictNorm.length > 0 &&
            normalizeDistrict(a.pickupDistrict) === shelterDistrictNorm
              ? 1
              : 0;
          const sameDistrictB =
            shelterDistrictNorm.length > 0 &&
            normalizeDistrict(b.pickupDistrict) === shelterDistrictNorm
              ? 1
              : 0;
          if (sameDistrictB !== sameDistrictA) return sameDistrictB - sameDistrictA;

          const conditionDiff = getConditionRank(b.condition) - getConditionRank(a.condition);
          if (conditionDiff !== 0) return conditionDiff;

          const remDiff = (donationRemaining.get(b.id) ?? 0) - (donationRemaining.get(a.id) ?? 0);
          if (remDiff !== 0) return remDiff;

          return a.id.localeCompare(b.id);
        });

      for (const donation of candidateDonations) {
        if (shortage <= 0) break;
        const available = donationRemaining.get(donation.id) ?? 0;
        if (available <= 0) continue;

        const allocateQty = Math.min(shortage, available);
        if (allocateQty <= 0) continue;

        const shortageAfter = shortage - allocateQty;
        const isPartial = shortageAfter > 0 || allocateQty < available;
        const sameDistrict =
          shelterDistrictNorm.length > 0 &&
          normalizeDistrict(donation.pickupDistrict) === shelterDistrictNorm;

        const matchLabel =
          pass.compatibility === 'direct'
            ? `Direct ${ITEM_TYPE_LABELS[donation.itemType].toLowerCase()} match`
            : `Supplemental substitute (${ITEM_TYPE_LABELS[donation.itemType].toLowerCase()} → ${pass.targetNeed})`;
        const conditionNote = `${getConditionLabel(donation.condition)} condition`;
        const localityNote = sameDistrict
          ? `same-district pickup in ${donation.pickupDistrict.trim()}`
          : `cross-district transfer from ${donation.pickupDistrict.trim() || 'unspecified district'}`;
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
          reason: `${matchLabel} (${conditionNote}) for ${gap.priority.toLowerCase()}-priority shelter (score ${gap.score}/100); ${localityNote}.${partialNote}`,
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

  let totalAvailableInventory = 0;
  initialDonationAvailable.forEach((value) => {
    totalAvailableInventory += value;
  });

  const totalRecommendedUnits = recommendations.reduce(
    (sum, r) => sum + r.recommendedQuantity,
    0
  );
  const remainingInventoryAfterPlan = Math.max(
    0,
    totalAvailableInventory - totalRecommendedUnits
  );

  const unmetDemandByShelter: UnmetDemandRow[] = prioritizedGaps.map((gap) => {
    const shelter = shelterMap.get(gap.shelterId)!;
    const init = initialNeed.get(gap.shelterId) ?? { blankets: 0, jackets: 0 };
    const cov = coveredNeed.get(gap.shelterId) ?? { blankets: 0, jackets: 0 };
    const blanketUnmet = Math.max(0, init.blankets - cov.blankets);
    const jacketUnmet = Math.max(0, init.jackets - cov.jackets);
    return {
      shelterId: shelter.id,
      shelterName: shelter.name,
      district: shelter.district,
      warmthGapScore: gap.score,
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
