import {
  AllocationRecord,
  AppState,
  Donation,
  DonationFormInput,
  DonationStatus,
  ServiceResult,
} from '../types/domain';
import { generateId, ITEM_TYPE_LABELS } from '../utils/formatters';
import { buildDonationRegisteredEmail } from './emailPreviewService';
import { AuthActor, canCreateDonation, canManageDonation } from './rbac';

function deriveStatus(totalQuantity: number, availableQuantity: number): DonationStatus {
  if (availableQuantity <= 0) return 'allocated';
  if (availableQuantity < totalQuantity) return 'partially_allocated';
  return 'available';
}

export function getAllocatedQuantityFromRecords(
  allocations: AllocationRecord[],
  donationId: string
): number {
  return allocations.reduce(
    (sum, record) => (record.donationId === donationId ? sum + record.quantity : sum),
    0
  );
}

/**
 * Returns the genuinely allocated/committed quantity for a donation.
 * Takes the maximum of recorded allocation history and (totalQuantity - availableQuantity)
 * so corrupted or missing allocation records can never be used to restore committed stock.
 */
export function getDonationAllocatedQuantity(
  state: Pick<AppState, 'allocations'>,
  donation: Pick<Donation, 'id' | 'totalQuantity' | 'availableQuantity'>
): number {
  const fromRecords = getAllocatedQuantityFromRecords(state.allocations, donation.id);
  const fromBalance = Math.max(0, donation.totalQuantity - donation.availableQuantity);
  return Math.max(fromRecords, fromBalance);
}

export function getMaxAvailableQuantity(
  state: Pick<AppState, 'allocations'>,
  donation: Pick<Donation, 'id' | 'totalQuantity' | 'availableQuantity'>
): number {
  return Math.max(0, donation.totalQuantity - getDonationAllocatedQuantity(state, donation));
}

function isNonNegativeInteger(value: number): boolean {
  return Number.isFinite(value) && Number.isInteger(value) && value >= 0;
}

function validateDonationInput(input: DonationFormInput): string | null {
  if (!input.donorName.trim()) return 'Donor name is required.';
  if (!input.donorContact.trim()) return 'Donor contact info is required.';
  if (!input.pickupLocation.trim()) return 'Pickup location is required.';
  if (!input.pickupDistrict.trim()) return 'Pickup district is required.';
  if (!Number.isFinite(input.totalQuantity) || !Number.isInteger(input.totalQuantity)) {
    return 'Total quantity must be a whole number (no decimals).';
  }
  if (input.totalQuantity <= 0) {
    return 'Total quantity must be greater than 0.';
  }
  if (input.availableQuantity !== undefined) {
    if (!isNonNegativeInteger(input.availableQuantity)) {
      return 'Available quantity must be a non-negative whole number.';
    }
    if (input.availableQuantity > input.totalQuantity) {
      return 'Available quantity cannot exceed total quantity.';
    }
  }
  return null;
}

export function createDonation(
  state: AppState,
  input: DonationFormInput,
  actor: string,
  authActor?: AuthActor
): ServiceResult<{ state: AppState; donation: Donation }> {
  if (authActor && !canCreateDonation(authActor.role)) {
    return { ok: false, error: 'Only donors and administrators can register donations.' };
  }

  const err = validateDonationInput(input);
  if (err) return { ok: false, error: err };

  const now = new Date().toISOString();
  const total = input.totalQuantity;
  const available = input.availableQuantity !== undefined ? input.availableQuantity : total;

  const donation: Donation = {
    id: generateId('DON'),
    donorName: input.donorName.trim(),
    donorOrganization: input.donorOrganization?.trim() || undefined,
    donorContact: input.donorContact.trim(),
    ownerUserId: authActor?.userId ?? undefined,
    itemType: input.itemType,
    totalQuantity: total,
    availableQuantity: available,
    condition: input.condition,
    pickupLocation: input.pickupLocation.trim(),
    pickupDistrict: input.pickupDistrict.trim(),
    status: deriveStatus(total, available),
    registeredDate: now,
    notes: input.notes?.trim() || undefined,
  };

  return {
    ok: true,
    data: {
      donation,
      state: {
        ...state,
        donations: [donation, ...state.donations],
        lastModified: now,
        activities: [
          {
            id: generateId('ACT'),
            timestamp: now,
            category: 'donation',
            summary: `New donation ${donation.id} registered`,
            detail: `${donation.donorOrganization || donation.donorName} offered ${donation.totalQuantity} ${ITEM_TYPE_LABELS[donation.itemType].toLowerCase()} in ${donation.pickupDistrict}.`,
            actor,
          },
          ...state.activities,
        ],
        notifications: [
          {
            id: generateId('NTF'),
            timestamp: now,
            title: `Donation registered: ${donation.id}`,
            description: `${donation.totalQuantity} ${ITEM_TYPE_LABELS[donation.itemType].toLowerCase()} ready for allocation. Email preview saved.`,
            severity: 'info',
            read: false,
            targetSection: 'donations',
          },
          ...state.notifications,
        ],
        emailNotifications: [
          buildDonationRegisteredEmail(donation, now),
          ...(state.emailNotifications ?? []),
        ],
      },
    },
  };
}

export function updateDonation(
  state: AppState,
  donationId: string,
  input: DonationFormInput,
  actor: string,
  authActor?: AuthActor
): ServiceResult<{ state: AppState; donation: Donation }> {
  const existing = state.donations.find((d) => d.id === donationId);
  if (!existing) return { ok: false, error: 'Donation record not found.' };

  if (authActor && !canManageDonation(authActor, existing)) {
    return { ok: false, error: 'You do not have permission to edit this donation.' };
  }

  const err = validateDonationInput(input);
  if (err) return { ok: false, error: err };

  const allocatedFromRecords = getAllocatedQuantityFromRecords(state.allocations, existing.id);
  const allocatedAlready = getDonationAllocatedQuantity(state, existing);
  const newTotal = input.totalQuantity;

  if (allocatedFromRecords > 0 && newTotal !== existing.totalQuantity) {
    return {
      ok: false,
      error: `Total quantity cannot be changed after allocations have been recorded (original total: ${existing.totalQuantity}, allocated: ${allocatedFromRecords}).`,
    };
  }

  if (newTotal < allocatedAlready) {
    return {
      ok: false,
      error: `Total quantity cannot be less than already-allocated units (${allocatedAlready}).`,
    };
  }

  const maxAvailable = Math.max(0, newTotal - allocatedAlready);
  const nextAvailable =
    input.availableQuantity !== undefined
      ? input.availableQuantity
      : allocatedFromRecords > 0
      ? Math.min(existing.availableQuantity, maxAvailable)
      : maxAvailable;

  if (nextAvailable > maxAvailable) {
    return {
      ok: false,
      error: `Cannot set available quantity to ${nextAvailable}: ${allocatedAlready} of ${newTotal} units are already allocated. Maximum available quantity is ${maxAvailable}.`,
    };
  }

  const now = new Date().toISOString();
  const updated: Donation = {
    ...existing,
    donorName: input.donorName.trim(),
    donorOrganization: input.donorOrganization?.trim() || undefined,
    donorContact: input.donorContact.trim(),
    itemType: input.itemType,
    totalQuantity: newTotal,
    availableQuantity: nextAvailable,
    condition: input.condition,
    pickupLocation: input.pickupLocation.trim(),
    pickupDistrict: input.pickupDistrict.trim(),
    status: deriveStatus(newTotal, nextAvailable),
    notes: input.notes?.trim() || undefined,
  };

  return {
    ok: true,
    data: {
      donation: updated,
      state: {
        ...state,
        donations: state.donations.map((d) => (d.id === donationId ? updated : d)),
        lastModified: now,
        activities: [
          {
            id: generateId('ACT'),
            timestamp: now,
            category: 'donation',
            summary: `Donation ${updated.id} updated`,
            detail: `Total: ${updated.totalQuantity}, available: ${updated.availableQuantity} ${ITEM_TYPE_LABELS[updated.itemType].toLowerCase()}.`,
            actor,
          },
          ...state.activities,
        ],
      },
    },
  };
}

export function updateDonationAvailableQuantity(
  state: AppState,
  donationId: string,
  newAvailable: number,
  actor: string,
  authActor?: AuthActor
): ServiceResult<{ state: AppState; donation: Donation }> {
  const existing = state.donations.find((d) => d.id === donationId);
  if (!existing) return { ok: false, error: 'Donation record not found.' };

  if (authActor && !canManageDonation(authActor, existing)) {
    return { ok: false, error: 'You do not have permission to adjust quantities for this donation.' };
  }

  if (!isNonNegativeInteger(newAvailable)) {
    return {
      ok: false,
      error: 'Available quantity must be a non-negative whole number.',
    };
  }

  const allocatedAlready = getDonationAllocatedQuantity(state, existing);
  const maxAvailable = Math.max(0, existing.totalQuantity - allocatedAlready);

  if (newAvailable > maxAvailable) {
    if (maxAvailable === 0) {
      return {
        ok: false,
        error: `Cannot set available quantity to ${newAvailable}: all ${existing.totalQuantity} units are already allocated. Maximum available quantity is 0.`,
      };
    }
    return {
      ok: false,
      error: `Cannot set available quantity to ${newAvailable}: ${allocatedAlready} of ${existing.totalQuantity} units are already allocated. Maximum available quantity is ${maxAvailable}.`,
    };
  }

  const now = new Date().toISOString();
  const updated: Donation = {
    ...existing,
    availableQuantity: newAvailable,
    status: deriveStatus(existing.totalQuantity, newAvailable),
  };

  return {
    ok: true,
    data: {
      donation: updated,
      state: {
        ...state,
        donations: state.donations.map((d) => (d.id === donationId ? updated : d)),
        lastModified: now,
        activities: [
          {
            id: generateId('ACT'),
            timestamp: now,
            category: 'donation',
            summary: `Available stock adjusted on ${updated.id}`,
            detail: `Set available quantity to ${newAvailable} of ${updated.totalQuantity} ${ITEM_TYPE_LABELS[updated.itemType].toLowerCase()}.`,
            actor,
          },
          ...state.activities,
        ],
      },
    },
  };
}

export function deleteDonation(
  state: AppState,
  donationId: string,
  actor: string,
  authActor?: AuthActor
): ServiceResult<AppState> {
  const existing = state.donations.find((d) => d.id === donationId);
  if (!existing) return { ok: false, error: 'Donation record not found.' };

  if (authActor && !canManageDonation(authActor, existing)) {
    return { ok: false, error: 'You do not have permission to delete this donation.' };
  }

  const activeTask = state.pickupTasks.find(
    (t) => t.donationId === donationId && t.status !== 'Delivered'
  );
  if (activeTask) {
    return {
      ok: false,
      error: `Cannot delete ${existing.id} while pickup task ${activeTask.id} is still active.`,
    };
  }

  const allocatedCount = getAllocatedQuantityFromRecords(state.allocations, existing.id);
  if (allocatedCount > 0) {
    return {
      ok: false,
      error: `Cannot delete ${existing.id} because ${allocatedCount} allocated unit(s) are preserved in allocation history.`,
    };
  }

  const now = new Date().toISOString();
  return {
    ok: true,
    data: {
      ...state,
      donations: state.donations.filter((d) => d.id !== donationId),
      lastModified: now,
      activities: [
        {
          id: generateId('ACT'),
          timestamp: now,
          category: 'donation',
          summary: `Donation ${existing.id} removed`,
          detail: `Removed ${ITEM_TYPE_LABELS[existing.itemType].toLowerCase()} record from ${existing.donorOrganization || existing.donorName}.`,
          actor,
        },
        ...state.activities,
      ],
    },
  };
}
