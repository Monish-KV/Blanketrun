import {
  Donation,
  PickupTask,
  SelfRegisterRole,
  Shelter,
  UserRole,
} from '../types/domain';

export interface AuthActor {
  userId?: string | null;
  role: UserRole;
  name: string;
  assignedShelterId?: string;
}

export const SELF_REGISTER_ROLES: SelfRegisterRole[] = ['donor', 'volunteer'];

/**
 * Prevents privilege escalation during self-registration or profile updates.
 * Any unrecognized or privileged role requested during registration is rejected.
 */
export function isAllowedSelfRegisterRole(role: string): role is SelfRegisterRole {
  return role === 'donor' || role === 'volunteer';
}

export function normalizeRole(raw: unknown): UserRole {
  if (
    raw === 'administrator' ||
    raw === 'shelter_manager' ||
    raw === 'donor' ||
    raw === 'volunteer'
  ) {
    return raw;
  }
  return 'donor';
}

export function canCreateShelter(role: UserRole): boolean {
  return role === 'administrator';
}

export function canManageShelter(actor: AuthActor, shelter: Pick<Shelter, 'id' | 'managerUserId'>): boolean {
  if (actor.role === 'administrator') return true;
  if (actor.role !== 'shelter_manager') return false;
  if (actor.assignedShelterId && actor.assignedShelterId === shelter.id) return true;
  if (actor.userId && shelter.managerUserId && actor.userId === shelter.managerUserId) {
    return true;
  }
  return false;
}

export function canDeleteShelter(role: UserRole): boolean {
  return role === 'administrator';
}

export function canCreateDonation(role: UserRole): boolean {
  return role === 'administrator' || role === 'donor';
}

export function canManageDonation(actor: AuthActor, donation: Pick<Donation, 'ownerUserId'>): boolean {
  if (actor.role === 'administrator') return true;
  if (actor.role !== 'donor') return false;
  // Unowned legacy records are editable only by administrators
  if (!actor.userId || !donation.ownerUserId) return false;
  return actor.userId === donation.ownerUserId;
}

export function canApproveAllocations(role: UserRole): boolean {
  return role === 'administrator';
}

export function canAssignVolunteers(role: UserRole): boolean {
  return role === 'administrator';
}

export function canClaimTask(role: UserRole): boolean {
  return role === 'administrator' || role === 'volunteer';
}

export function canUpdateTaskStatus(
  actor: AuthActor,
  task: Pick<PickupTask, 'assignedVolunteer' | 'assignedVolunteerId'>
): boolean {
  if (actor.role === 'administrator') return true;
  if (actor.role !== 'volunteer') return false;
  if (actor.userId && task.assignedVolunteerId) {
    return actor.userId === task.assignedVolunteerId;
  }
  return Boolean(task.assignedVolunteer && task.assignedVolunteer === actor.name);
}

export function canViewAllAnalytics(role: UserRole): boolean {
  return role === 'administrator';
}
