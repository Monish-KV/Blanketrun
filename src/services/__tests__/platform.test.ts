import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createSeedState, DEMO_USERS } from '../../data/seedData';
import { AllocationRecommendation, ShelterFormInput } from '../../types/domain';
import { mapCognitoGroupsToRole, validateRegistrationInput } from '../authService';
import {
  AuthActor,
  canApproveAllocations,
  canAssignVolunteers,
  canClaimTask,
  canCreateDonation,
  canCreateShelter,
  canDeleteShelter,
  canManageDonation,
  canManageShelter,
  canUpdateTaskStatus,
  isAllowedSelfRegisterRole,
} from '../rbac';
import {
  createShelter,
  deleteShelter,
  updateShelterInventory,
} from '../shelterService';
import {
  calculateAllWarmthGaps,
  calculateWarmthGapForShelter,
  classifyPriority,
  WARMTH_GAP_WEIGHTS,
} from '../warmthGapEngine';
import { generateAllocationPlan } from '../allocationEngine';
import { approveAllocation } from '../allocationService';
import {
  assignVolunteerToTask,
  claimPickupTask,
  updatePickupStatus,
} from '../volunteerService';
import { deleteDonation } from '../donationService';

const ADMIN_ACTOR: AuthActor = {
  userId: DEMO_USERS.administrator.id,
  role: 'administrator',
  name: DEMO_USERS.administrator.fullName,
};

const MGR_ACTOR: AuthActor = {
  userId: DEMO_USERS.shelter_manager.id,
  role: 'shelter_manager',
  name: DEMO_USERS.shelter_manager.fullName,
  assignedShelterId: 'SHL-101',
};

const DONOR_ACTOR: AuthActor = {
  userId: DEMO_USERS.donor.id,
  role: 'donor',
  name: DEMO_USERS.donor.fullName,
};

const VOLUNTEER_ACTOR: AuthActor = {
  userId: DEMO_USERS.volunteer.id,
  role: 'volunteer',
  name: DEMO_USERS.volunteer.fullName,
};

describe('auth helpers & self-registration safety', () => {
  it('maps Cognito groups to the highest authorized role and defaults safely to donor', () => {
    assert.equal(mapCognitoGroupsToRole(['Administrator', 'Volunteer']), 'administrator');
    assert.equal(mapCognitoGroupsToRole(['ShelterManager']), 'shelter_manager');
    assert.equal(mapCognitoGroupsToRole(['Volunteer']), 'volunteer');
    assert.equal(mapCognitoGroupsToRole(['Donor']), 'donor');
    assert.equal(mapCognitoGroupsToRole([]), 'donor');
    assert.equal(mapCognitoGroupsToRole(undefined), 'donor');
  });

  it('allows only donor and volunteer self-registration', () => {
    assert.equal(isAllowedSelfRegisterRole('donor'), true);
    assert.equal(isAllowedSelfRegisterRole('volunteer'), true);
    assert.equal(isAllowedSelfRegisterRole('administrator'), false);
    assert.equal(isAllowedSelfRegisterRole('shelter_manager'), false);

    assert.equal(
      validateRegistrationInput({
        fullName: 'Aarav Sharma',
        email: 'aarav@example.in',
        password: 'StrongPassword1',
        requestedRole: 'volunteer',
      }),
      null
    );

    assert.match(
      validateRegistrationInput({
        fullName: 'Aarav Sharma',
        email: 'aarav@example.in',
        password: 'StrongPassword1',
        requestedRole: 'administrator',
      }) ?? '',
      /restricted to Donor or Volunteer/i
    );

    assert.match(
      validateRegistrationInput({
        fullName: 'Aarav Sharma',
        email: 'aarav@example.in',
        password: 'StrongPassword1',
        requestedRole: 'shelter_manager',
      }) ?? '',
      /restricted to Donor or Volunteer/i
    );

    assert.match(
      validateRegistrationInput({
        fullName: 'Aarav Sharma',
        email: 'not-an-email',
        password: 'StrongPassword1',
        requestedRole: 'donor',
      }) ?? '',
      /valid email/i
    );

    assert.match(
      validateRegistrationInput({
        fullName: 'Aarav Sharma',
        email: 'aarav@example.in',
        password: 'short',
        requestedRole: 'donor',
      }) ?? '',
      /at least 8 characters/i
    );
  });
});

describe('RBAC permissions & ownership', () => {
  it('enforces role boundaries for shelters, donations, allocations, and tasks', () => {
    const state = createSeedState();
    const shl101 = state.shelters.find((s) => s.id === 'SHL-101')!;
    const shl102 = state.shelters.find((s) => s.id === 'SHL-102')!;
    const don401 = state.donations.find((d) => d.id === 'DON-401')!;
    const don402 = state.donations.find((d) => d.id === 'DON-402')!;
    const tsk703 = state.pickupTasks.find((t) => t.id === 'TSK-703')!;
    const tsk704 = state.pickupTasks.find((t) => t.id === 'TSK-704')!;

    assert.equal(canCreateShelter('administrator'), true);
    assert.equal(canCreateShelter('shelter_manager'), false);
    assert.equal(canDeleteShelter('administrator'), true);
    assert.equal(canDeleteShelter('shelter_manager'), false);

    assert.equal(canManageShelter(ADMIN_ACTOR, shl102), true);
    assert.equal(canManageShelter(MGR_ACTOR, shl101), true);
    assert.equal(canManageShelter(MGR_ACTOR, shl102), false);
    assert.equal(canManageShelter(DONOR_ACTOR, shl101), false);

    assert.equal(canCreateDonation('donor'), true);
    assert.equal(canCreateDonation('volunteer'), false);
    assert.equal(canManageDonation(DONOR_ACTOR, don401), true);
    assert.equal(canManageDonation(DONOR_ACTOR, don402), false);
    assert.equal(canManageDonation(ADMIN_ACTOR, don402), true);

    assert.equal(canApproveAllocations('administrator'), true);
    assert.equal(canApproveAllocations('donor'), false);
    assert.equal(canAssignVolunteers('administrator'), true);
    assert.equal(canAssignVolunteers('volunteer'), false);

    assert.equal(canClaimTask('volunteer'), true);
    assert.equal(canClaimTask('donor'), false);
    assert.equal(canUpdateTaskStatus(VOLUNTEER_ACTOR, tsk703), true);
    assert.equal(canUpdateTaskStatus(VOLUNTEER_ACTOR, tsk704), false);
    assert.equal(canUpdateTaskStatus(ADMIN_ACTOR, tsk704), true);
  });

  it('blocks deletion of donations with preserved allocation history', () => {
    const state = createSeedState();
    // DON-409 is delivered (no active task) but has ALC-202 recorded
    const res = deleteDonation(state, 'DON-409', ADMIN_ACTOR.name, ADMIN_ACTOR);
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /allocation history/i);
  });
});

describe('shelterService validation & RBAC', () => {
  const validShelter: ShelterFormInput = {
    name: 'Test Night Shelter',
    district: 'Central Delhi',
    address: '10 Ring Road, New Delhi',
    totalResidents: 60,
    residentsRequiringProtection: 40,
    usableBlankets: 20,
    usableJackets: 15,
    requestedBlankets: 50,
    requestedJackets: 40,
    urgency: 'high',
    contactName: 'Kiran Rao',
    contactPhone: '+91 98100 00999',
    contactEmail: 'kiran@example.in',
    overnightLowC: 3,
    windChillC: 0,
  };

  it('allows admins to create shelters and rejects non-admins', () => {
    const state = createSeedState();
    const denied = createShelter(state, validShelter, MGR_ACTOR.name, MGR_ACTOR);
    assert.equal(denied.ok, false);

    const allowed = createShelter(state, validShelter, ADMIN_ACTOR.name, ADMIN_ACTOR);
    assert.equal(allowed.ok, true);
    assert.equal(allowed.data?.shelter.weather.isSimulated, true);
  });

  it('rejects fractional, negative, and invalid resident/inventory counts', () => {
    const state = createSeedState();
    const frac = createShelter(
      state,
      { ...validShelter, usableBlankets: 12.5 },
      ADMIN_ACTOR.name,
      ADMIN_ACTOR
    );
    assert.equal(frac.ok, false);
    assert.match(frac.error ?? '', /whole number/i);

    const badEmail = createShelter(
      state,
      { ...validShelter, contactEmail: 'invalid-email' },
      ADMIN_ACTOR.name,
      ADMIN_ACTOR
    );
    assert.equal(badEmail.ok, false);
    assert.match(badEmail.error ?? '', /valid contact email/i);

    const invDenied = updateShelterInventory(
      state,
      'SHL-102',
      {
        usableBlankets: 40,
        usableJackets: 30,
        requestedBlankets: 74,
        requestedJackets: 62,
        residentsRequiringProtection: 68,
        urgency: 'critical',
      },
      MGR_ACTOR.name,
      MGR_ACTOR
    );
    assert.equal(invDenied.ok, false);

    const delDenied = deleteShelter(state, 'SHL-107', MGR_ACTOR.name, MGR_ACTOR);
    assert.equal(delDenied.ok, false);
  });
});

describe('warmthGapEngine', () => {
  it('weights sum to 1.0 and scores remain bounded 0..100 with explanations', () => {
    const sum =
      WARMTH_GAP_WEIGHTS.unprotectedRatio +
      WARMTH_GAP_WEIGHTS.supplyDeficit +
      WARMTH_GAP_WEIGHTS.shelterUrgency +
      WARMTH_GAP_WEIGHTS.weatherExposure;
    assert.equal(Math.round(sum * 100), 100);

    const state = createSeedState();
    const results = calculateAllWarmthGaps(state.shelters);
    assert.equal(results.length, state.shelters.length);

    for (let i = 0; i < results.length; i += 1) {
      const r = results[i];
      assert.ok(r.score >= 0 && r.score <= 100);
      assert.equal(r.priority, classifyPriority(r.score));
      assert.equal(r.weather.isSimulated, true);
      assert.ok(r.explanation.length > 20);
      assert.ok(r.factors.length >= 3);
      if (i > 0) {
        assert.ok(results[i - 1].score >= r.score);
      }
    }

    const single = calculateWarmthGapForShelter(state.shelters[0]);
    assert.ok(single.estimatedUnprotectedResidents >= 0);
  });
});

describe('allocationEngine & allocationService', () => {
  it('matches direct before supplemental, prevents over-allocation, and sets isPartial accurately', () => {
    const state = createSeedState();
    const gaps = calculateAllWarmthGaps(state.shelters);
    const plan = generateAllocationPlan(state.shelters, state.donations, gaps);

    assert.ok(plan.recommendations.length > 0);
    assert.ok(plan.totalRecommendedUnits <= plan.totalAvailableInventory);

    // Every direct match precedes supplemental matches
    let seenSupplemental = false;
    for (const rec of plan.recommendations) {
      if (rec.compatibility === 'supplemental') {
        seenSupplemental = true;
      } else {
        assert.equal(seenSupplemental, false, 'Direct match appeared after supplemental match');
      }
      assert.ok(rec.recommendedQuantity <= rec.donationAvailableBefore);
      assert.ok(rec.recommendedQuantity <= rec.shelterShortageBefore);
      assert.equal(
        rec.isPartial,
        rec.shelterShortageAfter > 0 || rec.recommendedQuantity < rec.donationAvailableBefore
      );
    }

    // Specific multi-shelter split test for isPartial bug fix
    const s1 = {
      ...state.shelters[0],
      id: 'S1',
      district: 'Central Delhi',
      urgency: 'critical' as const,
      usableBlankets: 0,
      requestedBlankets: 30,
      usableJackets: 50,
      requestedJackets: 50,
    };
    const s2 = {
      ...state.shelters[1],
      id: 'S2',
      district: 'Shimla',
      urgency: 'high' as const,
      usableBlankets: 0,
      requestedBlankets: 20,
      usableJackets: 50,
      requestedJackets: 50,
    };
    const singleDon = {
      ...state.donations[0],
      id: 'D1',
      itemType: 'blankets' as const,
      totalQuantity: 50,
      availableQuantity: 50,
      pickupDistrict: 'Central Delhi',
    };
    const splitGaps = calculateAllWarmthGaps([s1, s2]);
    const splitPlan = generateAllocationPlan([s1, s2], [singleDon], splitGaps);
    assert.equal(splitPlan.recommendations.length, 2);
    // Second recommendation consumes remaining 20 of 20 working balance -> not partial!
    const secondRec = splitPlan.recommendations[1];
    assert.equal(secondRec.recommendedQuantity, 20);
    assert.equal(secondRec.donationAvailableBefore, 20);
    assert.equal(secondRec.shelterShortageAfter, 0);
    assert.equal(secondRec.isPartial, false);
  });

  it('enforces admin-only approval and blocks duplicate idempotencyKey', () => {
    const state = createSeedState();
    const shelter = state.shelters[0];
    const donation = state.donations.find((d) => d.id === 'DON-401')!;
    const rec: AllocationRecommendation = {
      id: 'REC-IDEM',
      shelterId: shelter.id,
      shelterName: shelter.name,
      shelterDistrict: shelter.district,
      warmthGapScore: 85,
      priority: 'Critical',
      shelterUrgency: shelter.urgency,
      donationId: donation.id,
      donorName: donation.donorName,
      itemType: donation.itemType,
      targetNeedType: 'blankets',
      compatibility: 'direct',
      recommendedQuantity: 10,
      donationAvailableBefore: donation.availableQuantity,
      shelterShortageBefore: 83,
      shelterShortageAfter: 73,
      isPartial: true,
      reason: 'Idempotency test',
    };

    const nonAdmin = approveAllocation(state, rec, 10, DONOR_ACTOR.name, DONOR_ACTOR, 'IDEM-1');
    assert.equal(nonAdmin.ok, false);
    assert.match(nonAdmin.error ?? '', /Only administrators/i);

    const first = approveAllocation(state, rec, 10, ADMIN_ACTOR.name, ADMIN_ACTOR, 'IDEM-1');
    assert.equal(first.ok, true);

    const duplicate = approveAllocation(
      first.data!.state,
      rec,
      10,
      ADMIN_ACTOR.name,
      ADMIN_ACTOR,
      'IDEM-1'
    );
    assert.equal(duplicate.ok, false);
    assert.match(duplicate.error ?? '', /Duplicate allocation/i);
  });
});

describe('volunteerService claim conflicts, transitions, and ownership', () => {
  it('prevents duplicate claims and enforces optimistic expectedVersion', () => {
    const state = createSeedState();
    const staleVersion = claimPickupTask(
      state,
      'TSK-705',
      VOLUNTEER_ACTOR.name,
      undefined,
      VOLUNTEER_ACTOR,
      99
    );
    assert.equal(staleVersion.ok, false);
    assert.match(staleVersion.error ?? '', /updated by another user/i);

    const claim1 = claimPickupTask(
      state,
      'TSK-705',
      VOLUNTEER_ACTOR.name,
      undefined,
      VOLUNTEER_ACTOR,
      1
    );
    assert.equal(claim1.ok, true);
    assert.equal(claim1.data?.task.version, 2);

    const claim2 = claimPickupTask(
      claim1.data!.state,
      'TSK-705',
      'Priya Nair',
      undefined,
      { userId: 'USR-OTHER', role: 'volunteer', name: 'Priya Nair' }
    );
    assert.equal(claim2.ok, false);
    assert.match(claim2.error ?? '', /already been claimed/i);

    const donorClaim = claimPickupTask(
      state,
      'TSK-705',
      DONOR_ACTOR.name,
      undefined,
      DONOR_ACTOR
    );
    assert.equal(donorClaim.ok, false);
  });

  it('enforces valid status transitions, ownership checks, and admin override', () => {
    const state = createSeedState();

    // Volunteer cannot update another volunteer's task (TSK-704 belongs to Ananya Verma)
    const wrongOwner = updatePickupStatus(
      state,
      'TSK-704',
      'Picked Up',
      VOLUNTEER_ACTOR.name,
      VOLUNTEER_ACTOR
    );
    assert.equal(wrongOwner.ok, false);
    assert.match(wrongOwner.error ?? '', /assigned volunteer or an administrator/i);

    // Non-admin cannot assign/reassign volunteers
    const badAssign = assignVolunteerToTask(
      state,
      'TSK-705',
      VOLUNTEER_ACTOR.name,
      VOLUNTEER_ACTOR.name,
      undefined,
      VOLUNTEER_ACTOR
    );
    assert.equal(badAssign.ok, false);

    // Assigned volunteer can advance Picked Up -> Delivered
    const deliver = updatePickupStatus(
      state,
      'TSK-703',
      'Delivered',
      VOLUNTEER_ACTOR.name,
      VOLUNTEER_ACTOR
    );
    assert.equal(deliver.ok, true);
    assert.equal(deliver.data?.task.status, 'Delivered');

    // Cannot transition out of Delivered
    const invalidBack = updatePickupStatus(
      deliver.data!.state,
      'TSK-703',
      'Claimed',
      ADMIN_ACTOR.name,
      ADMIN_ACTOR
    );
    assert.equal(invalidBack.ok, false);
    assert.match(invalidBack.error ?? '', /Invalid status transition/i);

    // Cannot jump Available -> Delivered directly
    const skipStep = updatePickupStatus(
      state,
      'TSK-705',
      'Delivered',
      ADMIN_ACTOR.name,
      ADMIN_ACTOR
    );
    assert.equal(skipStep.ok, false);
    assert.match(skipStep.error ?? '', /Invalid status transition/i);

    // Admin can release someone else's Claimed task back to Available
    const adminRelease = updatePickupStatus(
      state,
      'TSK-704',
      'Available',
      ADMIN_ACTOR.name,
      ADMIN_ACTOR
    );
    assert.equal(adminRelease.ok, true);
    assert.equal(adminRelease.data?.task.assignedVolunteer, null);
    assert.equal(adminRelease.data?.task.assignedVolunteerId, null);
  });
});
