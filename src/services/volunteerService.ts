import { AppState, PickupStatus, PickupTask, ServiceResult } from '../types/domain';
import { generateId, ITEM_TYPE_LABELS, VOLUNTEER_PHONES } from '../utils/formatters';
import {
  buildDeliveryCompletedEmail,
  buildPickupCompletedEmail,
  buildVolunteerAssignedEmail,
} from './emailPreviewService';
import {
  AuthActor,
  canAssignVolunteers,
  canClaimTask,
  canUpdateTaskStatus,
} from './rbac';

const VALID_TRANSITIONS: Record<PickupStatus, PickupStatus[]> = {
  Available: ['Claimed'],
  Claimed: ['Available', 'Picked Up'],
  'Picked Up': ['Delivered'],
  Delivered: [],
};

/**
 * Local-state volunteer coordination service mirroring the Amplify Lambda logic.
 * For concurrent multi-user safety in AWS, the production handler in
 * amplify/functions/claim-pickup/handler.ts executes an atomic DynamoDB
 * UpdateCommand with ConditionExpression: #status = :avail AND attribute_not_exists(assignedVolunteerId).
 */
export function claimPickupTask(
  state: AppState,
  taskId: string,
  volunteerName: string,
  phone?: string,
  authActor?: AuthActor,
  expectedVersion?: number
): ServiceResult<{ state: AppState; task: PickupTask }> {
  if (authActor && !canClaimTask(authActor.role)) {
    return { ok: false, error: 'Only volunteers and administrators can claim pickup tasks.' };
  }

  const cleanName = volunteerName.trim();
  if (!cleanName) return { ok: false, error: 'Volunteer name is required to claim a task.' };

  const existing = state.pickupTasks.find((t) => t.id === taskId);
  if (!existing) return { ok: false, error: 'Pickup task not found.' };

  if (
    expectedVersion !== undefined &&
    existing.version !== undefined &&
    existing.version !== expectedVersion
  ) {
    return {
      ok: false,
      error: `Task ${existing.id} was updated by another user. Refresh and try again.`,
    };
  }

  if (existing.status !== 'Available' || existing.assignedVolunteer || existing.assignedVolunteerId) {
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
    assignedVolunteerId: authActor?.userId ?? null,
    volunteerPhone: phone?.trim() || VOLUNTEER_PHONES[cleanName] || '+91 98100 00100',
    version: (existing.version ?? 1) + 1,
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
        notifications: [
          {
            id: generateId('NTF'),
            timestamp: now,
            title: `Task claimed: ${updated.id}`,
            description: `${cleanName} claimed ${updated.quantity} ${ITEM_TYPE_LABELS[updated.itemType].toLowerCase()} for ${updated.shelterName}. Email preview saved.`,
            severity: 'info',
            read: false,
            targetSection: 'volunteers',
          },
          ...state.notifications,
        ],
        emailNotifications: [
          buildVolunteerAssignedEmail(updated, 'claimed', now),
          ...(state.emailNotifications ?? []),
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
  phone?: string,
  authActor?: AuthActor,
  volunteerUserId?: string | null
): ServiceResult<{ state: AppState; task: PickupTask }> {
  if (authActor && !canAssignVolunteers(authActor.role)) {
    return { ok: false, error: 'Only administrators can assign or reassign volunteers.' };
  }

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
    assignedVolunteerId: volunteerUserId ?? existing.assignedVolunteerId ?? null,
    volunteerPhone:
      phone?.trim() ||
      VOLUNTEER_PHONES[cleanName] ||
      existing.volunteerPhone ||
      '+91 98100 00100',
    status: nextStatus,
    version: (existing.version ?? 1) + 1,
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
        notifications: [
          {
            id: generateId('NTF'),
            timestamp: now,
            title: `Volunteer assigned: ${updated.id}`,
            description: `${cleanName} assigned to deliver ${updated.quantity} ${ITEM_TYPE_LABELS[updated.itemType].toLowerCase()} to ${updated.shelterName}. Email preview saved.`,
            severity: 'info',
            read: false,
            targetSection: 'volunteers',
          },
          ...state.notifications,
        ],
        emailNotifications: [
          buildVolunteerAssignedEmail(updated, 'assigned', now),
          ...(state.emailNotifications ?? []),
        ],
      },
    },
  };
}

export function updatePickupStatus(
  state: AppState,
  taskId: string,
  nextStatus: PickupStatus,
  actor: string,
  authActor?: AuthActor
): ServiceResult<{ state: AppState; task: PickupTask }> {
  const existing = state.pickupTasks.find((t) => t.id === taskId);
  if (!existing) return { ok: false, error: 'Pickup task not found.' };

  if (authActor && !canUpdateTaskStatus(authActor, existing)) {
    return {
      ok: false,
      error: 'Only the assigned volunteer or an administrator can update this task.',
    };
  }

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
      assignedVolunteerId: null,
      volunteerPhone: undefined,
      claimedAt: undefined,
      version: (existing.version ?? 1) + 1,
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
    version: (existing.version ?? 1) + 1,
    updatedAt: now,
    pickedUpAt: nextStatus === 'Picked Up' ? now : existing.pickedUpAt,
    deliveredAt: nextStatus === 'Delivered' ? now : existing.deliveredAt,
  };

  const shelter = state.shelters.find((s) => s.id === updated.shelterId);

  const notifications =
    nextStatus === 'Delivered'
      ? [
          {
            id: generateId('NTF'),
            timestamp: now,
            title: `Delivery confirmed: ${updated.id}`,
            description: `${updated.quantity} ${ITEM_TYPE_LABELS[updated.itemType].toLowerCase()} arrived at ${updated.shelterName}. Email preview saved.`,
            severity: 'success' as const,
            read: false,
            targetSection: 'volunteers' as const,
          },
          ...state.notifications,
        ]
      : nextStatus === 'Picked Up'
      ? [
          {
            id: generateId('NTF'),
            timestamp: now,
            title: `Pickup completed: ${updated.id}`,
            description: `${updated.assignedVolunteer ?? actor} picked up ${updated.quantity} ${ITEM_TYPE_LABELS[updated.itemType].toLowerCase()} for ${updated.shelterName}. Email preview saved.`,
            severity: 'info' as const,
            read: false,
            targetSection: 'volunteers' as const,
          },
          ...state.notifications,
        ]
      : state.notifications;

  const emailNotifications =
    nextStatus === 'Delivered'
      ? [
          buildDeliveryCompletedEmail(updated, shelter, now),
          ...(state.emailNotifications ?? []),
        ]
      : nextStatus === 'Picked Up'
      ? [
          buildPickupCompletedEmail(updated, shelter, now),
          ...(state.emailNotifications ?? []),
        ]
      : state.emailNotifications ?? [];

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
        emailNotifications,
      },
    },
  };
}
