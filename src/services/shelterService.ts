import { buildSimulatedWeather } from '../data/seedData';
import { AppState, ServiceResult, Shelter, ShelterFormInput } from '../types/domain';
import { generateId } from '../utils/formatters';
import { AuthActor, canCreateShelter, canDeleteShelter, canManageShelter } from './rbac';

function isNonNegativeInteger(value: number): boolean {
  return Number.isFinite(value) && Number.isInteger(value) && value >= 0;
}

function validateShelterInput(input: ShelterFormInput): string | null {
  if (!input.name.trim()) return 'Shelter name is required.';
  if (!input.district.trim()) return 'District is required.';
  if (!input.address.trim()) return 'Street address is required.';
  if (!input.contactName.trim()) return 'Contact name is required.';
  if (!input.contactPhone.trim()) return 'Contact phone is required.';
  if (!input.contactEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.contactEmail.trim())) {
    return 'A valid contact email is required.';
  }
  if (!isNonNegativeInteger(input.totalResidents)) {
    return 'Total residents must be a non-negative whole number.';
  }
  if (!isNonNegativeInteger(input.residentsRequiringProtection)) {
    return 'Residents requiring protection must be a non-negative whole number.';
  }
  if (input.residentsRequiringProtection > input.totalResidents) {
    return 'Residents requiring protection cannot exceed total residents.';
  }
  if (
    !isNonNegativeInteger(input.usableBlankets) ||
    !isNonNegativeInteger(input.usableJackets) ||
    !isNonNegativeInteger(input.requestedBlankets) ||
    !isNonNegativeInteger(input.requestedJackets)
  ) {
    return 'Inventory and requested quantities must be non-negative whole numbers.';
  }
  if (input.overnightLowC !== undefined && !Number.isFinite(input.overnightLowC)) {
    return 'Simulated overnight low temperature must be a valid number.';
  }
  if (input.windChillC !== undefined && !Number.isFinite(input.windChillC)) {
    return 'Simulated wind chill temperature must be a valid number.';
  }
  return null;
}

export function createShelter(
  state: AppState,
  input: ShelterFormInput,
  actor: string,
  authActor?: AuthActor
): ServiceResult<{ state: AppState; shelter: Shelter }> {
  if (authActor && !canCreateShelter(authActor.role)) {
    return { ok: false, error: 'Only administrators can register new shelters.' };
  }

  const err = validateShelterInput(input);
  if (err) return { ok: false, error: err };

  const now = new Date().toISOString();
  const shelter: Shelter = {
    id: generateId('SHL'),
    name: input.name.trim(),
    district: input.district.trim(),
    address: input.address.trim(),
    totalResidents: input.totalResidents,
    residentsRequiringProtection: input.residentsRequiringProtection,
    usableBlankets: input.usableBlankets,
    usableJackets: input.usableJackets,
    requestedBlankets: input.requestedBlankets,
    requestedJackets: input.requestedJackets,
    urgency: input.urgency,
    contactName: input.contactName.trim(),
    contactPhone: input.contactPhone.trim(),
    contactEmail: input.contactEmail.trim(),
    managerUserId: undefined,
    lastUpdated: now,
    notes: input.notes?.trim() || undefined,
    weather: buildSimulatedWeather(
      input.district.trim(),
      input.overnightLowC ?? 4,
      input.windChillC ?? 1,
      input.weatherCondition?.trim() || 'Cold & hazy'
    ),
  };

  return {
    ok: true,
    data: {
      shelter,
      state: {
        ...state,
        shelters: [shelter, ...state.shelters],
        lastModified: now,
        activities: [
          {
            id: generateId('ACT'),
            timestamp: now,
            category: 'shelter',
            summary: `Shelter registered: ${shelter.name}`,
            detail: `${shelter.residentsRequiringProtection} at-risk residents in ${shelter.district}.`,
            actor,
          },
          ...state.activities,
        ],
        notifications: [
          {
            id: generateId('NTF'),
            timestamp: now,
            title: `New shelter added: ${shelter.name}`,
            description: `Initial request: ${shelter.requestedBlankets} blankets and ${shelter.requestedJackets} jackets.`,
            severity: shelter.urgency === 'critical' ? 'critical' : 'info',
            read: false,
            targetSection: 'shelters',
          },
          ...state.notifications,
        ],
      },
    },
  };
}

export function updateShelter(
  state: AppState,
  shelterId: string,
  input: ShelterFormInput,
  actor: string,
  authActor?: AuthActor
): ServiceResult<{ state: AppState; shelter: Shelter }> {
  const existing = state.shelters.find((s) => s.id === shelterId);
  if (!existing) return { ok: false, error: 'Shelter record not found.' };

  if (authActor && !canManageShelter(authActor, existing)) {
    return { ok: false, error: 'You do not have permission to edit this shelter.' };
  }

  const err = validateShelterInput(input);
  if (err) return { ok: false, error: err };

  const now = new Date().toISOString();
  const updated: Shelter = {
    ...existing,
    name: input.name.trim(),
    district: input.district.trim(),
    address: input.address.trim(),
    totalResidents: input.totalResidents,
    residentsRequiringProtection: input.residentsRequiringProtection,
    usableBlankets: input.usableBlankets,
    usableJackets: input.usableJackets,
    requestedBlankets: input.requestedBlankets,
    requestedJackets: input.requestedJackets,
    urgency: input.urgency,
    contactName: input.contactName.trim(),
    contactPhone: input.contactPhone.trim(),
    contactEmail: input.contactEmail.trim(),
    notes: input.notes?.trim() || undefined,
    lastUpdated: now,
    weather: buildSimulatedWeather(
      input.district.trim(),
      input.overnightLowC ?? existing.weather.overnightLowC,
      input.windChillC ?? existing.weather.windChillC,
      input.weatherCondition?.trim() || existing.weather.condition,
      existing.weather.humidityPct
    ),
  };

  return {
    ok: true,
    data: {
      shelter: updated,
      state: {
        ...state,
        shelters: state.shelters.map((s) => (s.id === shelterId ? updated : s)),
        lastModified: now,
        activities: [
          {
            id: generateId('ACT'),
            timestamp: now,
            category: 'shelter',
            summary: `Shelter updated: ${updated.name}`,
            detail: `Urgency set to ${updated.urgency}; protection need ${updated.residentsRequiringProtection} residents.`,
            actor,
          },
          ...state.activities,
        ],
      },
    },
  };
}

export function updateShelterInventory(
  state: AppState,
  shelterId: string,
  payload: {
    usableBlankets: number;
    usableJackets: number;
    requestedBlankets: number;
    requestedJackets: number;
    residentsRequiringProtection: number;
    urgency: Shelter['urgency'];
  },
  actor: string,
  authActor?: AuthActor
): ServiceResult<{ state: AppState; shelter: Shelter }> {
  const existing = state.shelters.find((s) => s.id === shelterId);
  if (!existing) return { ok: false, error: 'Shelter record not found.' };

  if (authActor && !canManageShelter(authActor, existing)) {
    return { ok: false, error: 'You do not have permission to update inventory for this shelter.' };
  }

  if (
    !isNonNegativeInteger(payload.usableBlankets) ||
    !isNonNegativeInteger(payload.usableJackets) ||
    !isNonNegativeInteger(payload.requestedBlankets) ||
    !isNonNegativeInteger(payload.requestedJackets) ||
    !isNonNegativeInteger(payload.residentsRequiringProtection)
  ) {
    return { ok: false, error: 'All inventory and resident counts must be non-negative whole numbers.' };
  }
  if (payload.residentsRequiringProtection > existing.totalResidents) {
    return {
      ok: false,
      error: `At-risk residents cannot exceed total residents (${existing.totalResidents}).`,
    };
  }

  const now = new Date().toISOString();
  const updated: Shelter = {
    ...existing,
    usableBlankets: payload.usableBlankets,
    usableJackets: payload.usableJackets,
    requestedBlankets: payload.requestedBlankets,
    requestedJackets: payload.requestedJackets,
    residentsRequiringProtection: payload.residentsRequiringProtection,
    urgency: payload.urgency,
    lastUpdated: now,
  };

  return {
    ok: true,
    data: {
      shelter: updated,
      state: {
        ...state,
        shelters: state.shelters.map((s) => (s.id === shelterId ? updated : s)),
        lastModified: now,
        activities: [
          {
            id: generateId('ACT'),
            timestamp: now,
            category: 'shelter',
            summary: `Inventory updated at ${updated.name}`,
            detail: `Usable: ${updated.usableBlankets} blankets / ${updated.usableJackets} jackets. Requested: ${updated.requestedBlankets} / ${updated.requestedJackets}.`,
            actor,
          },
          ...state.activities,
        ],
      },
    },
  };
}

export function deleteShelter(
  state: AppState,
  shelterId: string,
  actor: string,
  authActor?: AuthActor
): ServiceResult<AppState> {
  if (authActor && !canDeleteShelter(authActor.role)) {
    return { ok: false, error: 'Only administrators can remove shelters.' };
  }

  const existing = state.shelters.find((s) => s.id === shelterId);
  if (!existing) return { ok: false, error: 'Shelter record not found.' };

  const activeTask = state.pickupTasks.find(
    (t) => t.shelterId === shelterId && t.status !== 'Delivered'
  );
  if (activeTask) {
    return {
      ok: false,
      error: `Cannot remove ${existing.name} while pickup task ${activeTask.id} is still in progress.`,
    };
  }

  const now = new Date().toISOString();
  return {
    ok: true,
    data: {
      ...state,
      shelters: state.shelters.filter((s) => s.id !== shelterId),
      lastModified: now,
      activities: [
        {
          id: generateId('ACT'),
          timestamp: now,
          category: 'shelter',
          summary: `Shelter removed: ${existing.name}`,
          detail: `Removed record ${existing.id} from active directory.`,
          actor,
        },
        ...state.activities,
      ],
    },
  };
}
