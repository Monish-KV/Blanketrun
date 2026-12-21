import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createSeedState } from '../../data/seedData';
import { AllocationRecord, Donation, Shelter } from '../../types/domain';
import { generateAllocationPlan } from '../allocationEngine';
import { approveAllocation } from '../allocationService';
import { calculateAllWarmthGaps } from '../warmthGapEngine';

function makeShelter(overrides: Partial<Shelter> = {}): Shelter {
  const base = createSeedState().shelters[0];
  return {
    ...base,
    id: 'SHL-T1',
    name: 'Test Shelter One',
    district: 'Central Delhi',
    totalResidents: 100,
    residentsRequiringProtection: 80,
    usableBlankets: 0,
    usableJackets: 0,
    requestedBlankets: 40,
    requestedJackets: 20,
    urgency: 'high',
    ...overrides,
  };
}

function makeDonation(overrides: Partial<Donation> = {}): Donation {
  const base = createSeedState().donations[0];
  return {
    ...base,
    id: 'DON-T1',
    donorName: 'Test Donor',
    donorOrganization: 'Test Relief',
    itemType: 'blankets',
    totalQuantity: 50,
    availableQuantity: 50,
    condition: 'new',
    pickupDistrict: 'Central Delhi',
    status: 'available',
    ...overrides,
  };
}

describe('allocationEngine edge cases & ranking', () => {
  it('never recommends donations with zero available inventory', () => {
    const shelter = makeShelter({ requestedBlankets: 30, requestedJackets: 20 });
    const zeroBlankets = makeDonation({
      id: 'DON-ZERO-1',
      totalQuantity: 50,
      availableQuantity: 0,
      status: 'allocated',
    });
    const zeroJackets = makeDonation({
      id: 'DON-ZERO-2',
      itemType: 'jackets',
      totalQuantity: 25,
      availableQuantity: 0,
      status: 'allocated',
    });

    const gaps = calculateAllWarmthGaps([shelter]);
    const plan = generateAllocationPlan([shelter], [zeroBlankets, zeroJackets], gaps);

    assert.equal(plan.recommendations.length, 0);
    assert.equal(plan.totalAvailableInventory, 0);
    assert.equal(plan.totalRecommendedUnits, 0);
    assert.equal(plan.remainingInventoryAfterPlan, 0);
    assert.equal(plan.totalUnmetBefore, 50);
    assert.equal(plan.totalUnmetAfter, 50);
    assert.equal(plan.remainingByDonation['DON-ZERO-1'], 0);
    assert.equal(plan.remainingByDonation['DON-ZERO-2'], 0);
  });

  it('rejects invalid and corrupted donation quantities without NaN or over-allocation', () => {
    const shelter = makeShelter({ requestedBlankets: 50, requestedJackets: 0 });
    const badDonations: Donation[] = [
      makeDonation({ id: 'DON-NEG', totalQuantity: 20, availableQuantity: -5 }),
      makeDonation({ id: 'DON-FRAC', totalQuantity: 20, availableQuantity: 7.5 }),
      makeDonation({ id: 'DON-NAN', totalQuantity: 20, availableQuantity: Number.NaN }),
      makeDonation({ id: 'DON-INF', totalQuantity: 20, availableQuantity: Number.POSITIVE_INFINITY }),
      makeDonation({ id: 'DON-CORRUPT', totalQuantity: 20, availableQuantity: 35 }),
      makeDonation({ id: 'DON-BADTOTAL', totalQuantity: 0, availableQuantity: 10 }),
      makeDonation({ id: 'DON-FRACTOTAL', totalQuantity: 20.5, availableQuantity: 10 }),
    ];
    const valid = makeDonation({ id: 'DON-VALID', totalQuantity: 15, availableQuantity: 15 });

    const gaps = calculateAllWarmthGaps([shelter]);
    const plan = generateAllocationPlan([shelter], [...badDonations, valid], gaps);

    assert.equal(plan.totalAvailableInventory, 15);
    assert.equal(plan.recommendations.length, 1);
    assert.equal(plan.recommendations[0].donationId, 'DON-VALID');
    assert.equal(plan.recommendations[0].recommendedQuantity, 15);
    assert.equal(plan.remainingInventoryAfterPlan, 0);
    assert.equal(plan.totalUnmetAfter, 35);

    for (const bad of badDonations) {
      assert.equal(plan.remainingByDonation[bad.id], 0);
    }

    // allocationService also blocks NaN-corrupted stock instead of letting qty > NaN pass
    const seed = createSeedState();
    const stateWithNaN = {
      ...seed,
      donations: [badDonations[2]],
      shelters: [shelter],
    };
    const approved = approveAllocation(
      stateWithNaN,
      {
        id: 'REC-NAN',
        shelterId: shelter.id,
        shelterName: shelter.name,
        shelterDistrict: shelter.district,
        warmthGapScore: 80,
        priority: 'Critical',
        shelterUrgency: shelter.urgency,
        donationId: 'DON-NAN',
        donorName: 'Test Donor',
        itemType: 'blankets',
        targetNeedType: 'blankets',
        compatibility: 'direct',
        recommendedQuantity: 5,
        donationAvailableBefore: 5,
        shelterShortageBefore: 50,
        shelterShortageAfter: 45,
        isPartial: true,
        reason: 'Corrupted test',
      },
      5,
      'Administrator'
    );
    assert.equal(approved.ok, false);
    assert.match(approved.error ?? '', /invalid inventory quantities/i);
  });

  it('ranks usable conditions (new > refurbished > gently used) without rejecting usable donations', () => {
    const shelter = makeShelter({ requestedBlankets: 30, requestedJackets: 0 });
    const gentlyUsed = makeDonation({
      id: 'DON-USED',
      condition: 'gently_used',
      totalQuantity: 10,
      availableQuantity: 10,
    });
    const refurbished = makeDonation({
      id: 'DON-REFURB',
      condition: 'refurbished',
      totalQuantity: 10,
      availableQuantity: 10,
    });
    const brandNew = makeDonation({
      id: 'DON-NEW',
      condition: 'new',
      totalQuantity: 10,
      availableQuantity: 10,
    });

    const gaps = calculateAllWarmthGaps([shelter]);
    const plan = generateAllocationPlan(
      [shelter],
      [gentlyUsed, refurbished, brandNew],
      gaps
    );

    assert.deepEqual(
      plan.recommendations.map((r) => r.donationId),
      ['DON-NEW', 'DON-REFURB', 'DON-USED']
    );
    assert.equal(plan.totalRecommendedUnits, 30);
    assert.equal(plan.totalUnmetAfter, 0);
    assert.match(plan.recommendations[0].reason, /new condition/i);
    assert.match(plan.recommendations[1].reason, /refurbished condition/i);
    assert.match(plan.recommendations[2].reason, /gently used condition/i);
  });

  it('prefers same-district donations case- and whitespace-insensitively before cross-district batches', () => {
    const shelter = makeShelter({
      district: 'Central Delhi',
      requestedBlankets: 20,
      requestedJackets: 0,
    });
    const crossDistrictNew = makeDonation({
      id: 'DON-CROSS',
      pickupDistrict: 'Shimla',
      condition: 'new',
      totalQuantity: 50,
      availableQuantity: 50,
    });
    const sameDistrictUsed = makeDonation({
      id: 'DON-LOCAL',
      pickupDistrict: '  central delhi  ',
      condition: 'gently_used',
      totalQuantity: 15,
      availableQuantity: 15,
    });

    const gaps = calculateAllWarmthGaps([shelter]);
    const plan = generateAllocationPlan(
      [shelter],
      [crossDistrictNew, sameDistrictUsed],
      gaps
    );

    assert.equal(plan.recommendations.length, 2);
    assert.equal(plan.recommendations[0].donationId, 'DON-LOCAL');
    assert.equal(plan.recommendations[0].recommendedQuantity, 15);
    assert.match(plan.recommendations[0].reason, /same-district pickup/i);
    assert.match(plan.recommendations[0].reason, /gently used condition/i);
    assert.equal(plan.recommendations[1].donationId, 'DON-CROSS');
    assert.equal(plan.recommendations[1].recommendedQuantity, 5);
    assert.match(plan.recommendations[1].reason, /cross-district transfer/i);
    assert.equal(plan.remainingByDonation['DON-LOCAL'], 0);
    assert.equal(plan.remainingByDonation['DON-CROSS'], 45);
  });

  it('handles duplicate donation IDs without double-counting inventory or recommendations', () => {
    const shelter = makeShelter({ requestedBlankets: 80, requestedJackets: 0 });
    const dupA = makeDonation({
      id: 'DON-DUP',
      totalQuantity: 30,
      availableQuantity: 30,
    });
    const dupB = makeDonation({
      id: 'DON-DUP',
      totalQuantity: 30,
      availableQuantity: 30,
    });

    const gaps = calculateAllWarmthGaps([shelter]);
    const plan = generateAllocationPlan([shelter], [dupA, dupB], gaps);

    assert.equal(plan.totalAvailableInventory, 30);
    assert.equal(plan.recommendations.length, 1);
    assert.equal(plan.recommendations[0].recommendedQuantity, 30);
    assert.equal(plan.remainingInventoryAfterPlan, 0);
    assert.equal(plan.totalUnmetBefore, 80);
    assert.equal(plan.totalUnmetAfter, 50);
    assert.equal(plan.remainingByDonation['DON-DUP'], 0);
  });

  it('ignores warmthGaps for missing shelters and deduplicates repeated shelter gaps', () => {
    const realShelter = makeShelter({
      id: 'SHL-REAL',
      requestedBlankets: 25,
      requestedJackets: 0,
    });
    const deletedShelter = makeShelter({
      id: 'SHL-DELETED',
      name: 'Deleted Shelter',
      requestedBlankets: 40,
      requestedJackets: 10,
    });

    const realGap = calculateAllWarmthGaps([realShelter])[0];
    const staleDeletedGap = calculateAllWarmthGaps([deletedShelter])[0];
    const duplicateRealGap = { ...realGap, score: Math.min(100, realGap.score + 5) };
    const inflatedRealGap = { ...realGap, blanketShortage: 999, totalShortage: 999 };

    const donation = makeDonation({ id: 'DON-1', totalQuantity: 100, availableQuantity: 100 });
    const plan = generateAllocationPlan(
      [realShelter],
      [donation],
      [staleDeletedGap, realGap, duplicateRealGap, inflatedRealGap]
    );

    assert.equal(plan.unmetDemandByShelter.length, 1);
    assert.equal(plan.unmetDemandByShelter[0].shelterId, 'SHL-REAL');
    assert.equal(plan.unmetDemandByShelter[0].blanketShortageBefore, 25);
    assert.equal(plan.totalUnmetBefore, 25);
    assert.equal(plan.totalRecommendedUnits, 25);
    assert.equal(plan.totalUnmetAfter, 0);
    assert.equal(plan.remainingInventoryAfterPlan, 75);
    assert.equal(plan.recommendations.length, 1);
    assert.equal(plan.recommendations[0].shelterId, 'SHL-REAL');
    assert.equal(plan.recommendations[0].recommendedQuantity, 25);
  });

  it('allocates partial inventory accurately across competing shelters with no double-counting', () => {
    const criticalShelter = makeShelter({
      id: 'SHL-CRIT',
      name: 'Critical Shelter',
      urgency: 'critical',
      requestedBlankets: 30,
      requestedJackets: 0,
    });
    const moderateShelter = makeShelter({
      id: 'SHL-MOD',
      name: 'Moderate Shelter',
      urgency: 'moderate',
      requestedBlankets: 30,
      requestedJackets: 0,
    });
    const limitedBatch = makeDonation({
      id: 'DON-LIM',
      totalQuantity: 45,
      availableQuantity: 45,
    });

    const gaps = calculateAllWarmthGaps([moderateShelter, criticalShelter]);
    const plan = generateAllocationPlan([moderateShelter, criticalShelter], [limitedBatch], gaps);

    assert.equal(plan.recommendations.length, 2);
    assert.equal(plan.recommendations[0].shelterId, 'SHL-CRIT');
    assert.equal(plan.recommendations[0].recommendedQuantity, 30);
    assert.equal(plan.recommendations[0].shelterShortageAfter, 0);
    assert.equal(plan.recommendations[0].isPartial, true); // 30 < 45 remaining

    assert.equal(plan.recommendations[1].shelterId, 'SHL-MOD');
    assert.equal(plan.recommendations[1].recommendedQuantity, 15);
    assert.equal(plan.recommendations[1].donationAvailableBefore, 15);
    assert.equal(plan.recommendations[1].shelterShortageBefore, 30);
    assert.equal(plan.recommendations[1].shelterShortageAfter, 15);
    assert.equal(plan.recommendations[1].isPartial, true); // shortage 30 -> 15
    assert.match(plan.recommendations[1].reason, /Partially reduces shortage from 30 to 15/i);

    assert.equal(plan.totalAvailableInventory, 45);
    assert.equal(plan.totalRecommendedUnits, 45);
    assert.equal(plan.remainingInventoryAfterPlan, 0);
    assert.equal(plan.totalUnmetBefore, 60);
    assert.equal(plan.totalUnmetAfter, 15);
    assert.equal(plan.remainingByDonation['DON-LIM'], 0);
  });

  it('reconciles available inventory against recorded allocations when provided', () => {
    const shelter = makeShelter({ requestedBlankets: 50, requestedJackets: 0 });
    const inflatedDonation = makeDonation({
      id: 'DON-INF-BAL',
      totalQuantity: 100,
      availableQuantity: 90, // stale/corrupted balance; 60 already allocated in records
    });
    const recordedAllocations: AllocationRecord[] = [
      {
        id: 'ALC-1',
        approvedAt: new Date().toISOString(),
        approvedBy: 'Admin',
        shelterId: shelter.id,
        shelterName: shelter.name,
        donationId: 'DON-INF-BAL',
        donorName: 'Test Relief',
        itemType: 'blankets',
        targetNeedType: 'blankets',
        compatibility: 'direct',
        quantity: 60,
        warmthGapScoreAtApproval: 80,
        reason: 'Prior allocation',
        pickupTaskId: 'TSK-1',
      },
    ];

    const gaps = calculateAllWarmthGaps([shelter]);
    const plan = generateAllocationPlan(
      [shelter],
      [inflatedDonation],
      gaps,
      recordedAllocations
    );

    assert.equal(plan.totalAvailableInventory, 40);
    assert.equal(plan.recommendations.length, 1);
    assert.equal(plan.recommendations[0].recommendedQuantity, 40);
    assert.equal(plan.remainingInventoryAfterPlan, 0);
    assert.equal(plan.totalUnmetAfter, 10);
    assert.equal(plan.remainingByDonation['DON-INF-BAL'], 0);
  });

  it('keeps direct matches before supplemental substitutes and ensures summary invariants', () => {
    const shelter = makeShelter({
      requestedBlankets: 30,
      requestedJackets: 20,
    });
    const directBlankets = makeDonation({
      id: 'DON-B',
      itemType: 'blankets',
      totalQuantity: 15,
      availableQuantity: 15,
    });
    const suppSleeping = makeDonation({
      id: 'DON-SM',
      itemType: 'sleeping_materials',
      totalQuantity: 25,
      availableQuantity: 25,
      condition: 'new',
    });
    const suppClothing = makeDonation({
      id: 'DON-WC',
      itemType: 'warm_clothing',
      totalQuantity: 20,
      availableQuantity: 20,
      condition: 'refurbished',
    });

    const gaps = calculateAllWarmthGaps([shelter]);
    const plan = generateAllocationPlan(
      [shelter],
      [suppSleeping, suppClothing, directBlankets],
      gaps
    );

    assert.equal(plan.recommendations[0].compatibility, 'direct');
    assert.equal(plan.recommendations[0].donationId, 'DON-B');
    assert.equal(plan.recommendations[0].recommendedQuantity, 15);
    assert.equal(plan.recommendations[1].compatibility, 'supplemental');
    assert.equal(plan.recommendations[1].donationId, 'DON-SM');
    assert.equal(plan.recommendations[1].recommendedQuantity, 15);
    assert.equal(plan.recommendations[2].compatibility, 'supplemental');
    assert.equal(plan.recommendations[2].donationId, 'DON-WC');
    assert.equal(plan.recommendations[2].recommendedQuantity, 20);

    assert.equal(
      plan.remainingInventoryAfterPlan,
      plan.totalAvailableInventory - plan.totalRecommendedUnits
    );
    assert.equal(plan.remainingByDonation['DON-SM'], 10);
    assert.equal(plan.remainingByDonation['DON-B'], 0);
    assert.equal(plan.remainingByDonation['DON-WC'], 0);
    assert.equal(plan.totalUnmetAfter, 0);
  });
});
