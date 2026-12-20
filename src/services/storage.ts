import { AppState } from '../types/domain';
import { createSeedState } from '../data/seedData';

const STORAGE_KEY = 'blanketrun_state_v2';

/**
 * Local-only Demo Mode persistence adapter.
 * Used exclusively when AWS Amplify Gen 2 is not configured and the user
 * explicitly opens Demo Mode. Production cloud mode uses AppSync + DynamoDB
 * via src/services/awsDataService.ts.
 */
export function loadAppState(): AppState {
  if (typeof window === 'undefined') {
    return createSeedState();
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = createSeedState();
      saveAppState(seed);
      return seed;
    }
    const parsed = JSON.parse(raw) as Partial<AppState>;
    if (!Array.isArray(parsed.shelters) || !Array.isArray(parsed.donations)) {
      const seed = createSeedState();
      saveAppState(seed);
      return seed;
    }
    return {
      ...createSeedState(),
      ...parsed,
    };
  } catch {
    const seed = createSeedState();
    saveAppState(seed);
    return seed;
  }
}

export function saveAppState(state: AppState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

export function resetAppState(): AppState {
  const fresh = createSeedState();
  saveAppState(fresh);
  return fresh;
}
