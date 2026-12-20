import { buildSimulatedWeather } from '../data/seedData';
import { AppState, ServiceResult, Shelter, ShelterFormInput } from '../types/domain';
import { generateId } from '../utils/formatters';

function validateShelterInput(input: ShelterFormInput): string | null {
  if (!input.name.trim()) return 'Shelter name is required.';
  if (!input.district.trim()) return 'District is required.';
  if (!input.address.trim()) return 'Street address is required.';
  if (!input.contactName.trim()) return 'Contact name is required.';
  if (!input.contactPhone.trim()) return 'Contact phone is required.';
  if (!input.contactEmail.trim() || !input.contactEmail.includes('@')) {
    return 'A valid contact email is required.';
  }
  if (input.totalResidents < 0 || !Number.isFinite(input.totalResidents)) {
    return 'Total residents must be 0 or greater.';
  }
  if (input.residentsRequiringProtection < 0) {
    return 'Residents requiring protection must be 0 or greater.';
  }
  if (input.residentsRequiringProtection > input.totalResidents) {
    return 'Residents requiring protection cannot exceed total residents.';
  }
  if (
    input.usableBlankets < 0 ||
    input.usableJackets < 0 ||
    input.requestedBlankets < 0 ||
    input.requestedJackets < 0
  ) {
    return 'Inventory and requested quantities cannot be negative.';
  }
  return null;
}

export function createShelter(
  state: AppState,
  input: ShelterFormInput,
  actor: string
): ServiceResult<{ state: AppState; shelter: Shelter }> {
  const err = validateShelterInput(input);
  if (err) return { ok: false, error: err };

  const now = new Date().toISOString();
  const shelter: Shelter = {
    id: generateId('SHL'),
    name: input.name.trim(),
    district: input.district.trim(),
    address: input.address.trim(),
    totalResidents: Math.round(input.totalResidents),
    residentsRequiringProtection: Math.round(input.residentsRequiringProtection),
    usableBlankets: Math.round(input.usableBlankets),
    usableJackets: Math.round(input.usableJackets),
    requestedBlankets: Math.round(input.requestedBlankets),
    requestedJackets: Math.round(input.requestedJackets),
    urgency: input.urgency,
    contactName: input.contactName.trim(),
    contactPhone: input.contactPhone.trim(),
    contactEmail: input.contactEmail.trim(),
    lastUpdated: now,
    notes: input.notes?.trim() || undefined,
    weather: buildSimulatedWeather(
      input.district.trim(),
      input.overnightLowC ?? -4,
      input.windChillC ?? -8,
      input.weatherCondition?.trim() || 'Cold & breezy'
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
  actor: string
): ServiceResult<{ state: AppState; shelter: Shelter }> {
  const existing = state.shelters.find((s) => s.id === shelterId);
  if (!existing) return { ok: false, error: 'Shelter record not found.' };

  const err = validateShelterInput(input);
  if (err) return { ok: false, error: err };

  const now = new Date().toISOString();
  const updated: Shelter = {
    ...existing,
    name: input.name.trim(),
    district: input.district.trim(),
    address: input.address.trim(),
    totalResidents: Math.round(input.totalResidents),
    residentsRequiringProtection: Math.round(input.residentsRequiringProtection),
    usableBlankets: Math.round(input.usableBlankets),
    usableJackets: Math.round(input.usableJackets),
    requestedBlankets: Math.round(input.requestedBlankets),
    requestedJackets: Math.round(input.requestedJackets),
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
  actor: string
): ServiceResult<{ state: AppState; shelter: Shelter }> {
  const existing = state.shelters.find((s) => s.id === shelterId);
  if (!existing) return { ok: false, error: 'Shelter record not found.' };

  if (
    payload.usableBlankets < 0 ||
    payload.usableJackets < 0 ||
    payload.requestedBlankets < 0 ||
    payload.requestedJackets < 0 ||
    payload.residentsRequiringProtection < 0
  ) {
    return { ok: false, error: 'Counts cannot be negative.' };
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
    usableBlankets: Math.round(payload.usableBlankets),
    usableJackets: Math.round(payload.usableJackets),
    requestedBlankets: Math.round(payload.requestedBlankets),
    requestedJackets: Math.round(payload.requestedJackets),
    residentsRequiringProtection: Math.round(payload.residentsRequiringProtection),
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
  actor: string
): ServiceResult<AppState> {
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
