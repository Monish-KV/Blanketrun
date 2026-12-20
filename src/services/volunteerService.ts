import { AppState, PickupStatus, PickupTask, ServiceResult } from '../types/domain';
import { generateId, ITEM_TYPE_LABELS, VOLUNTEER_PHONES } from '../utils/formatters';

const VALID_TRANSITIONS: Record<PickupStatus, PickupStatus[]> = {
  Available: ['Claimed'],
  Claimed: ['Available', 'Picked Up'],
  'Picked Up': ['Delivered'],
  Delivered: [],
};

/**
 * Prototype-state volunteer coordination service.
 * Note: Duplicate-claim prevention here guards against local client state races.
 * When migrating to AWS, enforce atomic conditional writes in DynamoDB
 * (ConditionExpression: attribute_not_exists(assignedVolunteer) AND #status = :avail).
 */
export function claimPickupTask(
  state: AppState,
  taskId: string,
  volunteerName: string,
  phone?: string
): ServiceResult<{ state: AppState; task: PickupTask }> {
  const cleanName = volunteerName.trim();
  if (!cleanName) return { ok: false, error: 'Volunteer name is required to claim a task.' };

  const existing = state.pickupTasks.find((t) => t.id === taskId);
  if (!existing) return { ok: false, error: 'Pickup task not found.' };

  if (existing.status !== 'Available' || existing.assignedVolunteer) {
    return {
      ok: false,
      error: `Task ${existing.id} has already been claimed by ${existing.assignedVolunteer ?? 'another volunteer'}.`,
    };
  }

  const now = new Date().toISOString();
  const updated: PickupTask = {
    ...existing,
    status: 'Claimed',
    assignedVolunteer: cleanName,
    volunteerPhone: phone?.trim() || VOLUNTEER_PHONES[cleanName] || '+1 (312) 555-0100',
    claimedAt: now,
    updatedAt: now,
  };

  return {
    ok: true,
    data: {
      task: updated,
      state: {
        ...state,
        pickupTasks: state.pickupTasks.map((t) => (t.id === taskId ? updated : t)),
        lastModified: now,
        activities: [
          {
            id: generateId('ACT'),
            timestamp: now,
            category: 'volunteer',
            summary: `Task ${updated.id} claimed`,
            detail: `${cleanName} claimed ${updated.quantity} ${ITEM_TYPE_LABELS[updated.itemType].toLowerCase()} for ${updated.shelterName}.`,
            actor: cleanName,
          },
          ...state.activities,
        ],
      },
    },
  };
}

export function assignVolunteerToTask(
  state: AppState,
  taskId: string,
  volunteerName: string,
  actor: string,
  phone?: string
): ServiceResult<{ state: AppState; task: PickupTask }> {
  const cleanName = volunteerName.trim();
  if (!cleanName) return { ok: false, error: 'Volunteer name is required.' };

  const existing = state.pickupTasks.find((t) => t.id === taskId);
  if (!existing) return { ok: false, error: 'Pickup task not found.' };

  if (existing.status === 'Delivered') {
    return { ok: false, error: 'Cannot reassign a completed delivery.' };
  }

  const now = new Date().toISOString();
  const nextStatus: PickupStatus = existing.status === 'Available' ? 'Claimed' : existing.status;

  const updated: PickupTask = {
    ...existing,
    assignedVolunteer: cleanName,
    volunteerPhone: phone?.trim() || VOLUNTEER_PHONES[cleanName] || existing.volunteerPhone || '+1 (312) 555-0100',
    status: nextStatus,
    claimedAt: existing.claimedAt ?? now,
    updatedAt: now,
  };

  return {
    ok: true,
    data: {
      task: updated,
      state: {
        ...state,
        pickupTasks: state.pickupTasks.map((t) => (t.id === taskId ? updated : t)),
        lastModified: now,
        activities: [
          {
            id: generateId('ACT'),
            timestamp: now,
            category: 'volunteer',
            summary: `Volunteer assigned to ${updated.id}`,
            detail: `${cleanName} assigned to transport ${updated.quantity} ${ITEM_TYPE_LABELS[updated.itemType].toLowerCase()} to ${updated.shelterName}.`,
            actor,
          },
          ...state.activities,
        ],
      },
    },
  };
}

export function updatePickupStatus(
  state: AppState,
  taskId: string,
  nextStatus: PickupStatus,
  actor: string
): ServiceResult<{ state: AppState; task: PickupTask }> {
  const existing = state.pickupTasks.find((t) => t.id === taskId);
  if (!existing) return { ok: false, error: 'Pickup task not found.' };

  if (!VALID_TRANSITIONS[existing.status].includes(nextStatus)) {
    return {
      ok: false,
      error: `Invalid status transition from "${existing.status}" to "${nextStatus}".`,
    };
  }

  if (nextStatus === 'Available') {
    const now = new Date().toISOString();
    const released: PickupTask = {
      ...existing,
      status: 'Available',
      assignedVolunteer: null,
      volunteerPhone: undefined,
      claimedAt: undefined,
      updatedAt: now,
    };
    return {
      ok: true,
      data: {
        task: released,
        state: {
          ...state,
          pickupTasks: state.pickupTasks.map((t) => (t.id === taskId ? released : t)),
          lastModified: now,
          activities: [
            {
              id: generateId('ACT'),
              timestamp: now,
              category: 'volunteer',
              summary: `Task ${released.id} returned to Available`,
              detail: `Released claim so another volunteer can pick up the run to ${released.shelterName}.`,
              actor,
            },
            ...state.activities,
          ],
        },
      },
    };
  }

  const now = new Date().toISOString();
  const updated: PickupTask = {
    ...existing,
    status: nextStatus,
    updatedAt: now,
    pickedUpAt: nextStatus === 'Picked Up' ? now : existing.pickedUpAt,
    deliveredAt: nextStatus === 'Delivered' ? now : existing.deliveredAt,
  };

  const notifications =
    nextStatus === 'Delivered'
      ? [
          {
            id: generateId('NTF'),
            timestamp: now,
            title: `Delivery confirmed: ${updated.id}`,
            description: `${updated.quantity} ${ITEM_TYPE_LABELS[updated.itemType].toLowerCase()} arrived at ${updated.shelterName}.`,
            severity: 'success' as const,
            read: false,
            targetSection: 'volunteers' as const,
          },
          ...state.notifications,
        ]
      : state.notifications;

  return {
    ok: true,
    data: {
      task: updated,
      state: {
        ...state,
        pickupTasks: state.pickupTasks.map((t) => (t.id === taskId ? updated : t)),
        lastModified: now,
        activities: [
          {
            id: generateId('ACT'),
            timestamp: now,
            category: 'volunteer',
            summary: `Task ${updated.id} marked ${nextStatus}`,
            detail: `${updated.assignedVolunteer ?? actor} updated delivery of ${updated.quantity} ${ITEM_TYPE_LABELS[updated.itemType].toLowerCase()} to ${updated.shelterName}.`,
            actor,
          },
          ...state.activities,
        ],
        notifications,
      },
    },
  };
}
