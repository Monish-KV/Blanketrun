import {
  AllocationRecommendation,
  AllocationRecord,
  AppState,
  DonationStatus,
  PickupTask,
  ServiceResult,
} from '../types/domain';
import { computeShelterShortages, generateId, ITEM_TYPE_LABELS } from '../utils/formatters';
import { getAllocatedQuantityFromRecords } from './donationService';
import { buildAllocationApprovedEmail } from './emailPreviewService';
import { AuthActor, canApproveAllocations } from './rbac';

function getDonationStatus(total: number, available: number): DonationStatus {
  if (available <= 0) return 'allocated';
  if (available < total) return 'partially_allocated';
  return 'available';
}

export function approveAllocation(
  state: AppState,
  recommendation: AllocationRecommendation,
  requestedQuantity: number,
  approvedBy: string,
  authActor?: AuthActor,
  idempotencyKey?: string
): ServiceResult<{ state: AppState; allocation: AllocationRecord; task: PickupTask }> {
  if (authActor && !canApproveAllocations(authActor.role)) {
    return { ok: false, error: 'Only administrators can approve allocations.' };
  }

  if (idempotencyKey) {
    const duplicate = state.allocations.find((a) => a.idempotencyKey === idempotencyKey);
    if (duplicate) {
      return {
        ok: false,
        error: `Duplicate allocation request blocked (already recorded as ${duplicate.id}).`,
      };
    }
  }

  const donation = state.donations.find((d) => d.id === recommendation.donationId);
  const shelter = state.shelters.find((s) => s.id === recommendation.shelterId);

  if (!donation) return { ok: false, error: 'Source donation no longer exists.' };
  if (!shelter) return { ok: false, error: 'Target shelter no longer exists.' };

  if (!Number.isFinite(requestedQuantity) || !Number.isInteger(requestedQuantity)) {
    return { ok: false, error: 'Allocation quantity must be a whole number.' };
  }
  const qty = requestedQuantity;
  if (qty <= 0) {
    return { ok: false, error: 'Allocation quantity must be greater than 0.' };
  }
  if (
    !Number.isFinite(donation.totalQuantity) ||
    !Number.isInteger(donation.totalQuantity) ||
    donation.totalQuantity <= 0 ||
    !Number.isFinite(donation.availableQuantity) ||
    !Number.isInteger(donation.availableQuantity) ||
    donation.availableQuantity < 0 ||
    donation.availableQuantity > donation.totalQuantity
  ) {
    return {
      ok: false,
      error: `Source donation ${donation.id} has invalid inventory quantities and cannot be allocated.`,
    };
  }
  const allocatedFromRecords = getAllocatedQuantityFromRecords(state.allocations, donation.id);
  const unallocatedByRecords = Math.max(0, donation.totalQuantity - allocatedFromRecords);
  const effectiveAvailable = Math.min(donation.availableQuantity, unallocatedByRecords);
  if (qty > effectiveAvailable) {
    return {
      ok: false,
      error: `Cannot allocate ${qty} units: only ${effectiveAvailable} available in ${donation.id}.`,
    };
  }

  const shortages = computeShelterShortages(shelter);
  const currentShortage =
    recommendation.targetNeedType === 'blankets'
      ? shortages.blanketShortage
      : shortages.jacketShortage;

  if (qty > currentShortage) {
    return {
      ok: false,
      error: `Cannot allocate ${qty} units: ${shelter.name} only has ${currentShortage} remaining ${recommendation.targetNeedType} needed.`,
    };
  }

  const now = new Date().toISOString();
  const allocationId = generateId('ALC');
  const taskId = generateId('TSK');

  const allocation: AllocationRecord = {
    id: allocationId,
    approvedAt: now,
    approvedBy,
    approvedByUserId: authActor?.userId ?? undefined,
    idempotencyKey: idempotencyKey ?? undefined,
    shelterId: shelter.id,
    shelterName: shelter.name,
    donationId: donation.id,
    donorName: donation.donorOrganization || donation.donorName,
    itemType: donation.itemType,
    targetNeedType: recommendation.targetNeedType,
    compatibility: recommendation.compatibility,
    quantity: qty,
    warmthGapScoreAtApproval: recommendation.warmthGapScore,
    reason: recommendation.reason,
    pickupTaskId: taskId,
  };

  const task: PickupTask = {
    id: taskId,
    donationId: donation.id,
    itemType: donation.itemType,
    donorName: donation.donorOrganization || donation.donorName,
    pickupLocation: `${donation.pickupLocation}, ${donation.pickupDistrict}`,
    shelterId: shelter.id,
    shelterName: shelter.name,
    shelterAddress: shelter.address,
    quantity: qty,
    assignedVolunteer: null,
    assignedVolunteerId: null,
    status: 'Available',
    version: 1,
    createdAt: now,
    updatedAt: now,
    allocationId,
    notes:
      recommendation.compatibility === 'supplemental'
        ? `Supplemental allocation covering ${recommendation.targetNeedType} deficit.`
        : `Direct ${ITEM_TYPE_LABELS[donation.itemType].toLowerCase()} allocation approved by ${approvedBy}.`,
  };

  const nextAvailable = Math.max(0, effectiveAvailable - qty);
  const updatedDonations = state.donations.map((d) =>
    d.id === donation.id
      ? {
          ...d,
          availableQuantity: nextAvailable,
          status: getDonationStatus(d.totalQuantity, nextAvailable),
        }
      : d
  );

  const updatedShelters = state.shelters.map((s) => {
    if (s.id !== shelter.id) return s;
    const isBlanketTarget = recommendation.targetNeedType === 'blankets';
    return {
      ...s,
      usableBlankets: isBlanketTarget ? s.usableBlankets + qty : s.usableBlankets,
      usableJackets: !isBlanketTarget ? s.usableJackets + qty : s.usableJackets,
      lastUpdated: now,
    };
  });

  return {
    ok: true,
    data: {
      allocation,
      task,
      state: {
        ...state,
        donations: updatedDonations,
        shelters: updatedShelters,
        allocations: [allocation, ...state.allocations],
        pickupTasks: [task, ...state.pickupTasks],
        lastModified: now,
        activities: [
          {
            id: generateId('ACT'),
            timestamp: now,
            category: 'allocation',
            summary: `Allocation ${allocationId} approved`,
            detail: `${qty} ${ITEM_TYPE_LABELS[donation.itemType].toLowerCase()} from ${donation.id} assigned to ${shelter.name}. Pickup task ${taskId} created.`,
            actor: approvedBy,
          },
          ...state.activities,
        ],
        notifications: [
          {
            id: generateId('NTF'),
            timestamp: now,
            title: `Allocation approved: ${allocationId}`,
            description: `${qty} ${ITEM_TYPE_LABELS[donation.itemType].toLowerCase()} assigned to ${shelter.name} (task ${taskId}). Email preview saved.`,
            severity: 'info',
            read: false,
            targetSection: 'allocation',
          },
          ...state.notifications,
        ],
        emailNotifications: [
          buildAllocationApprovedEmail(allocation, shelter, now),
          ...(state.emailNotifications ?? []),
        ],
      },
    },
  };
}

export function approveBatchAllocations(
  state: AppState,
  items: Array<{ recommendation: AllocationRecommendation; quantity: number }>,
  approvedBy: string,
  authActor?: AuthActor
): ServiceResult<{ state: AppState; count: number; totalUnits: number }> {
  if (authActor && !canApproveAllocations(authActor.role)) {
    return { ok: false, error: 'Only administrators can approve allocations.' };
  }
  if (items.length === 0) {
    return { ok: false, error: 'No allocations selected to approve.' };
  }

  let currentState = state;
  let approvedCount = 0;
  let totalUnits = 0;

  for (const item of items) {
    if (!Number.isFinite(item.quantity) || !Number.isInteger(item.quantity) || item.quantity < 0) {
      return {
        ok: false,
        error: `Allocation quantity for ${item.recommendation.id} must be a non-negative whole number.`,
      };
    }
    if (item.quantity === 0) continue;
    const result = approveAllocation(
      currentState,
      item.recommendation,
      item.quantity,
      approvedBy,
      authActor
    );
    if (!result.ok || !result.data) {
      return {
        ok: false,
        error: result.error ?? `Failed while approving ${item.recommendation.id}.`,
      };
    }
    currentState = result.data.state;
    approvedCount += 1;
    totalUnits += item.quantity;
  }

  if (approvedCount === 0) {
    return { ok: false, error: 'All recommended quantities were zero.' };
  }

  return {
    ok: true,
    data: {
      state: currentState,
      count: approvedCount,
      totalUnits,
    },
  };
}
