import {
  DonationCondition,
  ItemType,
  PriorityCategory,
  UrgencyLevel,
  UserRole,
} from '../types/domain';

export const ITEM_TYPE_LABELS: Record<ItemType, string> = {
  blankets: 'Blankets',
  jackets: 'Jackets',
  warm_clothing: 'Warm clothing',
  sleeping_materials: 'Sleeping materials',
};

export const CONDITION_LABELS: Record<DonationCondition, string> = {
  new: 'New',
  gently_used: 'Gently used',
  refurbished: 'Refurbished',
};

export const URGENCY_LABELS: Record<UrgencyLevel, string> = {
  critical: 'Critical',
  high: 'High',
  moderate: 'Moderate',
  low: 'Low',
};

export const ROLE_LABELS: Record<UserRole, string> = {
  administrator: 'Administrator',
  donor: 'Donor',
  shelter_manager: 'Shelter Manager',
  volunteer: 'Volunteer',
};

export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  administrator: 'Full coordination access: approve allocations, manage shelters, donations, and volunteer dispatch.',
  donor: 'Register and manage winter supply donations, review shelter demand, and track handoff progress.',
  shelter_manager: 'Manage shelter profiles, update usable inventory, adjust requests, and inspect Warmth Gap scores.',
  volunteer: 'Browse available pickup tasks, claim routes, update pickup/delivery status, and review completed runs.',
};

export const KNOWN_VOLUNTEERS = [
  'Maya Patel',
  'Daniel Brooks',
  'Priya Nair',
  'Tomasz Kowalski',
  'Hannah Lindstrom',
  'Marcus Okafor',
];

export const VOLUNTEER_PHONES: Record<string, string> = {
  'Maya Patel': '+1 (312) 555-0184',
  'Daniel Brooks': '+1 (312) 555-0129',
  'Priya Nair': '+1 (312) 555-0163',
  'Tomasz Kowalski': '+1 (312) 555-0191',
  'Hannah Lindstrom': '+1 (312) 555-0148',
  'Marcus Okafor': '+1 (312) 555-0172',
};

export function formatDateShort(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function priorityToTone(
  priority: PriorityCategory | UrgencyLevel
): 'critical' | 'moderate' | 'fulfilled' | 'neutral' {
  const value = priority.toLowerCase();
  if (value === 'critical') return 'critical';
  if (value === 'high' || value === 'moderate') return 'moderate';
  if (value === 'low') return 'fulfilled';
  return 'neutral';
}

export function generateId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 6).toUpperCase();
  const stamp = Date.now().toString().slice(-4);
  return `${prefix}-${stamp}${random}`;
}

export function computeShelterShortages(shelter: {
  usableBlankets: number;
  usableJackets: number;
  requestedBlankets: number;
  requestedJackets: number;
}) {
  const blanketShortage = Math.max(0, shelter.requestedBlankets - shelter.usableBlankets);
  const jacketShortage = Math.max(0, shelter.requestedJackets - shelter.usableJackets);
  return {
    blanketShortage,
    jacketShortage,
    totalShortage: blanketShortage + jacketShortage,
  };
}
