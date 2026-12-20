import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createSeedState } from '../../data/seedData';
import { AllocationRecommendation, AppState, DonationFormInput } from '../../types/domain';
import { approveAllocation, approveBatchAllocations } from '../allocationService';
import {
  createDonation,
  getAllocatedQuantityFromRecords,
  getDonationAllocatedQuantity,
  getMaxAvailableQuantity,
  updateDonation,
  updateDonationAvailableQuantity,
} from '../donationService';

function makeBaseState(options: {
  totalQuantity: number;
  availableQuantity: number;
  allocatedQuantity: number;
}): { state: AppState; donationId: string } {
  const seed = createSeedState();
  const donationId = 'DON-TEST-1';
  const shelter = seed.shelters[0];
  const allocations =
    options.allocatedQuantity > 0
      ? [
          {
            id: 'ALC-TEST-1',
            approvedAt: '2026-12-19T12:00:00.000Z',
            approvedBy: 'Administrator',
            shelterId: shelter.id,
            shelterName: shelter.name,
            donationId,
            donorName: 'Test Donor',
            itemType: 'blankets' as const,
            targetNeedType: 'blankets' as const,
            compatibility: 'direct' as const,
            quantity: options.allocatedQuantity,
            warmthGapScoreAtApproval: 80,
            reason: 'Initial allocation for test.',
            pickupTaskId: 'TSK-TEST-1',
          },
        ]
      : [];

  const status =
    options.availableQuantity <= 0
      ? 'allocated'
      : options.availableQuantity < options.totalQuantity
      ? 'partially_allocated'
      : 'available';

  const state: AppState = {
    ...seed,
    donations: [
      {
        id: donationId,
        donorName: 'Test Donor',
        donorOrganization: 'Test Relief Org',
        donorContact: 'donor@example.org',
        itemType: 'blankets',
        totalQuantity: options.totalQuantity,
        availableQuantity: options.availableQuantity,
        condition: 'new',
        pickupLocation: '100 Supply Way',
        pickupDistrict: 'North Harbor',
        status,
        registeredDate: '2026-12-19T10:00:00.000Z',
      },
    ],
    allocations,
    pickupTasks: [],
  };

  return { state, donationId };
}

function makeEditInput(overrides: Partial<DonationFormInput> = {}): DonationFormInput {
  return {
    donorName: 'Test Donor',
    donorOrganization: 'Test Relief Org',
    donorContact: 'donor@example.org',
    itemType: 'blankets',
    totalQuantity: 100,
    availableQuantity: 40,
    condition: 'new',
    pickupLocation: '100 Supply Way',
    pickupDistrict: 'North Harbor',
    notes: 'Updated note',
    ...overrides,
  };
}

describe('donation inventory accounting', () => {
  it('handles a donation with no allocations', () => {
    const { state, donationId } = makeBaseState({
      totalQuantity: 100,
      availableQuantity: 100,
      allocatedQuantity: 0,
    });

    const donation = state.donations[0];
    assert.equal(getAllocatedQuantityFromRecords(state.allocations, donationId), 0);
    assert.equal(getDonationAllocatedQuantity(state, donation), 0);
    assert.equal(getMaxAvailableQuantity(state, donation), 100);

    // Lowering available stock on an unallocated donation is allowed
    const lowered = updateDonationAvailableQuantity(state, donationId, 75, 'Administrator');
    assert.equal(lowered.ok, true);
    assert.equal(lowered.data?.donation.totalQuantity, 100);
    assert.equal(lowered.data?.donation.availableQuantity, 75);
    assert.equal(lowered.data?.donation.status, 'partially_allocated');

    // Raising above total is rejected
    const tooHigh = updateDonationAvailableQuantity(state, donationId, 101, 'Administrator');
    assert.equal(tooHigh.ok, false);
    assert.match(tooHigh.error ?? '', /Maximum available quantity is 100/);

    // Updating total quantity when no allocations exist works cleanly
    const edited = updateDonation(
      state,
      donationId,
      makeEditInput({ totalQuantity: 120, availableQuantity: undefined }),
      'Administrator'
    );
    assert.equal(edited.ok, true);
    assert.equal(edited.data?.donation.totalQuantity, 120);
    assert.equal(edited.data?.donation.availableQuantity, 120);
    assert.equal(edited.data?.donation.status, 'available');
  });

  it('handles a partially allocated donation (100 total, 60 allocated, 40 available)', () => {
    const { state, donationId } = makeBaseState({
      totalQuantity: 100,
      availableQuantity: 40,
      allocatedQuantity: 60,
    });

    const donation = state.donations[0];
    assert.equal(getAllocatedQuantityFromRecords(state.allocations, donationId), 60);
    assert.equal(getDonationAllocatedQuantity(state, donation), 60);
    assert.equal(getMaxAvailableQuantity(state, donation), 40);

    // Editing metadata without changing quantities preserves total, available, and history
    const editedMeta = updateDonation(
      state,
      donationId,
      makeEditInput({ totalQuantity: 100, availableQuantity: 40, notes: 'Verified totes' }),
      'Administrator'
    );
    assert.equal(editedMeta.ok, true);
    assert.equal(editedMeta.data?.donation.totalQuantity, 100);
    assert.equal(editedMeta.data?.donation.availableQuantity, 40);
    assert.equal(editedMeta.data?.state.allocations.length, 1);
    assert.equal(editedMeta.data?.state.allocations[0].quantity, 60);

    // Keeping available at exact unallocated amount (40) succeeds
    const keepSame = updateDonationAvailableQuantity(state, donationId, 40, 'Administrator');
    assert.equal(keepSame.ok, true);
    assert.equal(keepSame.data?.donation.availableQuantity, 40);

    // Reducing available stock from 40 to 25 succeeds and preserves allocation history
    const reduce = updateDonationAvailableQuantity(state, donationId, 25, 'Administrator');
    assert.equal(reduce.ok, true);
    assert.equal(reduce.data?.donation.totalQuantity, 100);
    assert.equal(reduce.data?.donation.availableQuantity, 25);
    assert.equal(reduce.data?.donation.status, 'partially_allocated');
    assert.equal(reduce.data?.state.allocations[0].quantity, 60);

    // Setting available stock to 0 marks it fully allocated while keeping original total & history
    const zeroOut = updateDonationAvailableQuantity(state, donationId, 0, 'Administrator');
    assert.equal(zeroOut.ok, true);
    assert.equal(zeroOut.data?.donation.totalQuantity, 100);
    assert.equal(zeroOut.data?.donation.availableQuantity, 0);
    assert.equal(zeroOut.data?.donation.status, 'allocated');
    assert.equal(zeroOut.data?.state.allocations[0].quantity, 60);
  });

  it('handles a fully allocated donation (100 total, 100 allocated, 0 available)', () => {
    const { state, donationId } = makeBaseState({
      totalQuantity: 100,
      availableQuantity: 0,
      allocatedQuantity: 100,
    });

    const donation = state.donations[0];
    assert.equal(getMaxAvailableQuantity(state, donation), 0);

    const raiseToOne = updateDonationAvailableQuantity(state, donationId, 1, 'Administrator');
    assert.equal(raiseToOne.ok, false);
    assert.match(raiseToOne.error ?? '', /all 100 units are already allocated/i);

    const raiseToFifty = updateDonationAvailableQuantity(state, donationId, 50, 'Administrator');
    assert.equal(raiseToFifty.ok, false);
    assert.match(raiseToFifty.error ?? '', /Maximum available quantity is 0/);

    const keepZero = updateDonationAvailableQuantity(state, donationId, 0, 'Administrator');
    assert.equal(keepZero.ok, true);
    assert.equal(keepZero.data?.donation.availableQuantity, 0);
    assert.equal(keepZero.data?.donation.status, 'allocated');
    assert.equal(keepZero.data?.state.allocations[0].quantity, 100);
  });

  it('blocks attempts to restore already-allocated stock via any edit path', () => {
    const { state, donationId } = makeBaseState({
      totalQuantity: 100,
      availableQuantity: 40,
      allocatedQuantity: 60,
    });

    // Attempt via updateDonationAvailableQuantity to 90, 100, and 41
    for (const invalidQty of [41, 90, 100]) {
      const res = updateDonationAvailableQuantity(state, donationId, invalidQty, 'Administrator');
      assert.equal(res.ok, false, `Expected ${invalidQty} to be rejected`);
      assert.match(res.error ?? '', /60 of 100 units are already allocated/);
      assert.match(res.error ?? '', /Maximum available quantity is 40/);
    }

    // Attempt via updateDonation supplying inflated availableQuantity
    const inflateViaEdit = updateDonation(
      state,
      donationId,
      makeEditInput({ totalQuantity: 100, availableQuantity: 90 }),
      'Administrator'
    );
    assert.equal(inflateViaEdit.ok, false);
    assert.match(inflateViaEdit.error ?? '', /Maximum available quantity is 40/);

    // Attempt via updateDonation changing totalQuantity after allocations exist
    const inflateTotal = updateDonation(
      state,
      donationId,
      makeEditInput({ totalQuantity: 150, availableQuantity: 40 }),
      'Administrator'
    );
    assert.equal(inflateTotal.ok, false);
    assert.match(inflateTotal.error ?? '', /Total quantity cannot be changed after allocations/);

    const shrinkTotal = updateDonation(
      state,
      donationId,
      makeEditInput({ totalQuantity: 50, availableQuantity: 0 }),
      'Administrator'
    );
    assert.equal(shrinkTotal.ok, false);
    assert.match(shrinkTotal.error ?? '', /Total quantity cannot be changed after allocations/);

    // Attempt when state balance was manually inflated relative to allocation records
    const corrupted: AppState = {
      ...state,
      donations: state.donations.map((d) =>
        d.id === donationId ? { ...d, availableQuantity: 95 } : d
      ),
    };
    const stillBlocked = updateDonationAvailableQuantity(corrupted, donationId, 90, 'Administrator');
    assert.equal(stillBlocked.ok, false);
    assert.match(stillBlocked.error ?? '', /Maximum available quantity is 40/);

    // Allocation service must also refuse to allocate beyond total - recorded allocations
    const shelter = corrupted.shelters[0];
    const rec: AllocationRecommendation = {
      id: 'REC-TEST',
      shelterId: shelter.id,
      shelterName: shelter.name,
      shelterDistrict: shelter.district,
      warmthGapScore: 80,
      priority: 'Critical',
      shelterUrgency: shelter.urgency,
      donationId,
      donorName: 'Test Donor',
      itemType: 'blankets',
      targetNeedType: 'blankets',
      compatibility: 'direct',
      recommendedQuantity: 50,
      donationAvailableBefore: 95,
      shelterShortageBefore: 76,
      shelterShortageAfter: 26,
      isPartial: true,
      reason: 'Test allocation',
    };
    const overAlloc = approveAllocation(corrupted, rec, 50, 'Administrator');
    assert.equal(overAlloc.ok, false);
    assert.match(overAlloc.error ?? '', /only 40 available/);

    // Valid allocation within genuine unallocated stock (20 <= 40) succeeds and updates cleanly
    const validAlloc = approveAllocation(state, { ...rec, recommendedQuantity: 20 }, 20, 'Administrator');
    assert.equal(validAlloc.ok, true);
    assert.equal(validAlloc.data?.state.donations[0].availableQuantity, 20);
    assert.equal(validAlloc.data?.state.allocations.length, 2);
    assert.equal(
      getAllocatedQuantityFromRecords(validAlloc.data!.state.allocations, donationId),
      80
    );
  });

  it('rejects negative and fractional quantities everywhere', () => {
    const { state, donationId } = makeBaseState({
      totalQuantity: 100,
      availableQuantity: 40,
      allocatedQuantity: 60,
    });

    // updateDonationAvailableQuantity
    for (const bad of [-1, -40, 10.5, 0.25, NaN, Infinity]) {
      const res = updateDonationAvailableQuantity(state, donationId, bad, 'Administrator');
      assert.equal(res.ok, false, `Expected ${bad} to be rejected`);
      assert.match(res.error ?? '', /non-negative whole number/i);
    }

    // createDonation
    const negCreate = createDonation(
      state,
      makeEditInput({ totalQuantity: -10, availableQuantity: undefined }),
      'Administrator'
    );
    assert.equal(negCreate.ok, false);
    assert.match(negCreate.error ?? '', /greater than 0/i);

    const fracCreate = createDonation(
      state,
      makeEditInput({ totalQuantity: 12.5, availableQuantity: undefined }),
      'Administrator'
    );
    assert.equal(fracCreate.ok, false);
    assert.match(fracCreate.error ?? '', /whole number/i);

    const fracAvailCreate = createDonation(
      state,
      makeEditInput({ totalQuantity: 20, availableQuantity: 5.5 }),
      'Administrator'
    );
    assert.equal(fracAvailCreate.ok, false);
    assert.match(fracAvailCreate.error ?? '', /non-negative whole number/i);

    // updateDonation
    const fracEdit = updateDonation(
      state,
      donationId,
      makeEditInput({ totalQuantity: 100, availableQuantity: 15.7 }),
      'Administrator'
    );
    assert.equal(fracEdit.ok, false);
    assert.match(fracEdit.error ?? '', /non-negative whole number/i);

    const negEdit = updateDonation(
      state,
      donationId,
      makeEditInput({ totalQuantity: 100, availableQuantity: -5 }),
      'Administrator'
    );
    assert.equal(negEdit.ok, false);
    assert.match(negEdit.error ?? '', /non-negative whole number/i);

    // approveAllocation & approveBatchAllocations
    const shelter = state.shelters[0];
    const rec: AllocationRecommendation = {
      id: 'REC-BAD',
      shelterId: shelter.id,
      shelterName: shelter.name,
      shelterDistrict: shelter.district,
      warmthGapScore: 80,
      priority: 'Critical',
      shelterUrgency: shelter.urgency,
      donationId,
      donorName: 'Test Donor',
      itemType: 'blankets',
      targetNeedType: 'blankets',
      compatibility: 'direct',
      recommendedQuantity: 10,
      donationAvailableBefore: 40,
      shelterShortageBefore: 76,
      shelterShortageAfter: 66,
      isPartial: true,
      reason: 'Test allocation',
    };
    const fracAlloc = approveAllocation(state, rec, 2.5, 'Administrator');
    assert.equal(fracAlloc.ok, false);
    assert.match(fracAlloc.error ?? '', /whole number/i);

    const negAlloc = approveAllocation(state, rec, -3, 'Administrator');
    assert.equal(negAlloc.ok, false);
    assert.match(negAlloc.error ?? '', /greater than 0/i);

    const batchBad = approveBatchAllocations(
      state,
      [{ recommendation: rec, quantity: 1.5 }],
      'Administrator'
    );
    assert.equal(batchBad.ok, false);
    assert.match(batchBad.error ?? '', /non-negative whole number/i);

    const batchNeg = approveBatchAllocations(
      state,
      [{ recommendation: rec, quantity: -2 }],
      'Administrator'
    );
    assert.equal(batchNeg.ok, false);
    assert.match(batchNeg.error ?? '', /non-negative whole number/i);
  });
});
