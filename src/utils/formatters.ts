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
  donor: 'Register and manage your own winter supply donations, review shelter demand, and track delivery status.',
  shelter_manager: 'Manage your assigned shelter inventory, update winter needs, and monitor its Warmth Gap score.',
  volunteer: 'Browse available pickup tasks, claim routes atomically, and update pickup/delivery status on your runs.',
};

/**
 * Sample Indian volunteer roster used in explicit local Demo Mode.
 * Phone numbers are non-routable demonstration placeholders.
 */
export const KNOWN_VOLUNTEERS = [
  'Aarav Sharma',
  'Priya Nair',
  'Rohan Deshmukh',
  'Ananya Verma',
  'Vikram Singh',
  'Meera Iyer',
];

export const VOLUNTEER_PHONES: Record<string, string> = {
  'Aarav Sharma': '+91 98100 00101',
  'Priya Nair': '+91 98100 00102',
  'Rohan Deshmukh': '+91 98100 00103',
  'Ananya Verma': '+91 98100 00104',
  'Vikram Singh': '+91 98100 00105',
  'Meera Iyer': '+91 98100 00106',
};

export function formatDateShort(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-IN', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-IN', {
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
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 6).toUpperCase()
      : Math.random().toString(36).slice(2, 8).toUpperCase();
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
