import { AppState, Donation, DonationFormInput, DonationStatus, ServiceResult } from '../types/domain';
import { generateId, ITEM_TYPE_LABELS } from '../utils/formatters';

function deriveStatus(totalQuantity: number, availableQuantity: number): DonationStatus {
  if (availableQuantity <= 0) return 'allocated';
  if (availableQuantity < totalQuantity) return 'partially_allocated';
  return 'available';
}

function validateDonationInput(input: DonationFormInput): string | null {
  if (!input.donorName.trim()) return 'Donor name is required.';
  if (!input.donorContact.trim()) return 'Donor contact info is required.';
  if (!input.pickupLocation.trim()) return 'Pickup location is required.';
  if (!input.pickupDistrict.trim()) return 'Pickup district is required.';
  if (!Number.isFinite(input.totalQuantity) || input.totalQuantity <= 0) {
    return 'Total quantity must be greater than 0.';
  }
  if (
    input.availableQuantity !== undefined &&
    (input.availableQuantity < 0 || input.availableQuantity > input.totalQuantity)
  ) {
    return 'Available quantity must be between 0 and total quantity.';
  }
  return null;
}

export function createDonation(
  state: AppState,
  input: DonationFormInput,
  actor: string
): ServiceResult<{ state: AppState; donation: Donation }> {
  const err = validateDonationInput(input);
  if (err) return { ok: false, error: err };

  const now = new Date().toISOString();
  const total = Math.round(input.totalQuantity);
  const available =
    input.availableQuantity !== undefined ? Math.round(input.availableQuantity) : total;

  const donation: Donation = {
    id: generateId('DON'),
    donorName: input.donorName.trim(),
    donorOrganization: input.donorOrganization?.trim() || undefined,
    donorContact: input.donorContact.trim(),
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
            description: `${donation.totalQuantity} ${ITEM_TYPE_LABELS[donation.itemType].toLowerCase()} ready for allocation.`,
            severity: 'info',
            read: false,
            targetSection: 'allocation',
          },
          ...state.notifications,
        ],
      },
    },
  };
}

export function updateDonation(
  state: AppState,
  donationId: string,
  input: DonationFormInput,
  actor: string
): ServiceResult<{ state: AppState; donation: Donation }> {
  const existing = state.donations.find((d) => d.id === donationId);
  if (!existing) return { ok: false, error: 'Donation record not found.' };

  const err = validateDonationInput(input);
  if (err) return { ok: false, error: err };

  const allocatedAlready = existing.totalQuantity - existing.availableQuantity;
  const newTotal = Math.round(input.totalQuantity);
  if (newTotal < allocatedAlready) {
    return {
      ok: false,
      error: `Total quantity cannot be less than already-allocated units (${allocatedAlready}).`,
    };
  }

  const nextAvailable =
    input.availableQuantity !== undefined
      ? Math.round(input.availableQuantity)
      : Math.max(0, newTotal - allocatedAlready);

  if (nextAvailable > newTotal) {
    return { ok: false, error: 'Available quantity cannot exceed total quantity.' };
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
  actor: string
): ServiceResult<{ state: AppState; donation: Donation }> {
  const existing = state.donations.find((d) => d.id === donationId);
  if (!existing) return { ok: false, error: 'Donation record not found.' };

  if (!Number.isFinite(newAvailable) || newAvailable < 0) {
    return { ok: false, error: 'Available quantity cannot be negative.' };
  }
  if (newAvailable > existing.totalQuantity) {
    return {
      ok: false,
      error: `Available quantity cannot exceed registered total (${existing.totalQuantity}).`,
    };
  }

  const now = new Date().toISOString();
  const qty = Math.round(newAvailable);
  const updated: Donation = {
    ...existing,
    availableQuantity: qty,
    status: deriveStatus(existing.totalQuantity, qty),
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
            detail: `Set available quantity to ${qty} of ${updated.totalQuantity} ${ITEM_TYPE_LABELS[updated.itemType].toLowerCase()}.`,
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
  actor: string
): ServiceResult<AppState> {
  const existing = state.donations.find((d) => d.id === donationId);
  if (!existing) return { ok: false, error: 'Donation record not found.' };

  const activeTask = state.pickupTasks.find(
    (t) => t.donationId === donationId && t.status !== 'Delivered'
  );
  if (activeTask) {
    return {
      ok: false,
      error: `Cannot delete ${existing.id} while pickup task ${activeTask.id} is still active.`,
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
