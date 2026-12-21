import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  AllocationRecommendation,
  AppState,
  DailyActivityPoint,
  DataConnectionMode,
  DonationFormInput,
  NavSection,
  PickupStatus,
  Shelter,
  ShelterFormInput,
  UserProfile,
  UserRole,
  WarmthGapResult,
} from '../types/domain';
import { DEMO_USERS } from '../data/seedData';
import { loadAppState, resetAppState, saveAppState } from '../services/storage';
import { calculateAllWarmthGaps } from '../services/warmthGapEngine';
import { AllocationPlanSummary, generateAllocationPlan } from '../services/allocationEngine';
import {
  createShelter,
  deleteShelter,
  updateShelter,
  updateShelterInventory,
} from '../services/shelterService';
import {
  createDonation,
  deleteDonation,
  updateDonation,
  updateDonationAvailableQuantity,
} from '../services/donationService';
import { approveAllocation, approveBatchAllocations } from '../services/allocationService';
import {
  assignVolunteerToTask,
  claimPickupTask,
  updatePickupStatus,
} from '../services/volunteerService';
import { AuthActor } from '../services/rbac';
import { getAwsConfigStatus } from '../services/awsConfig';
import { cognitoSignOut, getActiveCognitoUser } from '../services/authService';
import {
  callCloudApproveAllocation,
  callCloudClaimTask,
  callCloudUpdateTaskStatus,
  fetchCloudState,
} from '../services/awsDataService';
import { generateId, ROLE_LABELS } from '../utils/formatters';

export interface ToastMessage {
  id: string;
  tone: 'success' | 'error' | 'info';
  title: string;
  description?: string;
}

export interface DashboardMetrics {
  registeredShelters: number;
  totalDonationsCount: number;
  totalDonatedUnits: number;
  availableSuppliesUnits: number;
  outstandingRequestsUnits: number;
  criticalHighSheltersCount: number;
  pendingPickupsCount: number;
  completedDeliveriesCount: number;
  unreadNotificationsCount: number;
  activitySeries: DailyActivityPoint[];
}

interface AppContextValue {
  state: AppState;
  connectionMode: DataConnectionMode;
  awsConfigured: boolean;
  authUser: UserProfile | null;
  authActor: AuthActor;
  authLoading: boolean;
  demoModeEntered: boolean;
  cloudError: string | null;
  isSyncing: boolean;
  handleAuthenticated: (user: UserProfile) => void;
  enterDemoMode: () => void;
  signOut: () => Promise<void>;
  refreshCloudData: () => Promise<void>;

  activeSection: NavSection;
  setActiveSection: (section: NavSection) => void;
  setRole: (role: UserRole) => void;
  setCurrentVolunteerName: (name: string) => void;
  warmthGaps: WarmthGapResult[];
  allocationPlan: AllocationPlanSummary;
  metrics: DashboardMetrics;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  pushToast: (tone: ToastMessage['tone'], title: string, description?: string) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  resetDemoData: () => void;

  // Shelter actions
  addShelter: (input: ShelterFormInput) => boolean;
  editShelter: (shelterId: string, input: ShelterFormInput) => boolean;
  saveShelterInventory: (
    shelterId: string,
    payload: {
      usableBlankets: number;
      usableJackets: number;
      requestedBlankets: number;
      requestedJackets: number;
      residentsRequiringProtection: number;
      urgency: Shelter['urgency'];
    }
  ) => boolean;
  removeShelter: (shelterId: string) => boolean;

  // Donation actions
  addDonation: (input: DonationFormInput) => boolean;
  editDonation: (donationId: string, input: DonationFormInput) => boolean;
  adjustDonationAvailable: (donationId: string, quantity: number) => boolean;
  removeDonation: (donationId: string) => boolean;

  // Allocation actions
  approveOneAllocation: (recommendation: AllocationRecommendation, quantity: number) => boolean;
  approveAllAllocations: (
    items: Array<{ recommendation: AllocationRecommendation; quantity: number }>
  ) => boolean;

  // Volunteer actions
  claimTask: (
    taskId: string,
    volunteerName: string,
    phone?: string,
    expectedVersion?: number
  ) => boolean;
  assignVolunteer: (taskId: string, volunteerName: string, phone?: string) => boolean;
  changeTaskStatus: (taskId: string, status: PickupStatus) => boolean;

  // Quick cross-page navigation helper
  selectedShelterId: string | null;
  setSelectedShelterId: (id: string | null) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function createEmptyCloudState(user: UserProfile): AppState {
  return {
    shelters: [],
    donations: [],
    allocations: [],
    pickupTasks: [],
    activities: [],
    notifications: [],
    users: [user],
    activeRole: user.role,
    currentVolunteerName: user.fullName,
    currentUserId: user.id,
    lastModified: new Date().toISOString(),
  };
}

function buildActivitySeries(state: AppState): DailyActivityPoint[] {
  const days: Array<{ isoPrefix: string; label: string }> = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  for (let offset = 4; offset >= 0; offset -= 1) {
    const d = new Date(today);
    d.setDate(today.getDate() - offset);
    const isoPrefix = [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, '0'),
      String(d.getDate()).padStart(2, '0'),
    ].join('-');
    const label = d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
    days.push({ isoPrefix, label });
  }

  return days.map(({ isoPrefix, label }) => {
    const donationsUnits = state.donations
      .filter((d) => d.registeredDate.slice(0, 10) === isoPrefix)
      .reduce((sum, d) => sum + d.totalQuantity, 0);

    const deliveredUnits = state.pickupTasks
      .filter(
        (t) =>
          t.status === 'Delivered' &&
          (t.deliveredAt?.slice(0, 10) === isoPrefix ||
            (!t.deliveredAt && t.updatedAt.slice(0, 10) === isoPrefix))
      )
      .reduce((sum, t) => sum + t.quantity, 0);

    return { dateLabel: label, donationsUnits, deliveredUnits };
  });
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const awsStatus = useMemo(() => getAwsConfigStatus(), []);
  const awsConfigured = awsStatus.isConfigured;

  const [state, setState] = useState<AppState>(() => loadAppState());
  const [authUser, setAuthUser] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(awsConfigured);
  const [demoModeEntered, setDemoModeEntered] = useState<boolean>(!awsConfigured);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [selectedShelterId, setSelectedShelterId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const connectionMode: DataConnectionMode = authUser ? 'aws' : 'demo';

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (tone: ToastMessage['tone'], title: string, description?: string) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [{ id, tone, title, description }, ...prev].slice(0, 4));
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const loadCloudDataForUser = useCallback(
    async (user: UserProfile) => {
      setIsSyncing(true);
      setCloudError(null);
      const res = await fetchCloudState();
      setIsSyncing(false);
      if (!res.ok || !res.data) {
        setCloudError(
          res.error ??
            'Failed to load operational data from AWS AppSync. Local fallback is disabled in cloud mode.'
        );
        return;
      }
      setState({
        shelters: res.data.shelters,
        donations: res.data.donations,
        allocations: res.data.allocations,
        pickupTasks: res.data.pickupTasks,
        activities: res.data.activities,
        notifications: res.data.notifications,
        users: [user],
        activeRole: user.role,
        currentVolunteerName: user.fullName,
        currentUserId: user.id,
        lastModified: new Date().toISOString(),
      });
    },
    []
  );

  // Check for an existing Cognito session on startup when AWS is configured
  useEffect(() => {
    let active = true;
    if (!awsConfigured) {
      setAuthLoading(false);
      return;
    }

    (async () => {
      try {
        const user = await getActiveCognitoUser();
        if (!active) return;
        if (user) {
          setAuthUser(user);
          setState(createEmptyCloudState(user));
          await loadCloudDataForUser(user);
        }
      } finally {
        if (active) setAuthLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [awsConfigured, loadCloudDataForUser]);

  // Persist strictly in Demo Mode; never write AWS cloud data to localStorage
  useEffect(() => {
    if (connectionMode === 'demo' && demoModeEntered) {
      saveAppState(state);
    }
  }, [state, connectionMode, demoModeEntered]);

  const handleAuthenticated = useCallback(
    (user: UserProfile) => {
      setAuthUser(user);
      setDemoModeEntered(false);
      setCloudError(null);
      setActiveSection('dashboard');
      setState(createEmptyCloudState(user));
      void loadCloudDataForUser(user);
      pushToast('success', `Signed in as ${user.fullName}`);
    },
    [loadCloudDataForUser, pushToast]
  );

  const enterDemoMode = useCallback(() => {
    if (awsConfigured) return;
    setAuthUser(null);
    setCloudError(null);
    setState(loadAppState());
    setDemoModeEntered(true);
    setActiveSection('dashboard');
    pushToast(
      'info',
      'Prototype Mode active',
      'Using Indian sample data stored locally in this browser. AWS services are not connected.'
    );
  }, [awsConfigured, pushToast]);

  const signOut = useCallback(async () => {
    if (authUser) {
      await cognitoSignOut();
    }
    setAuthUser(null);
    setDemoModeEntered(false);
    setCloudError(null);
    setSelectedShelterId(null);
    setActiveSection('dashboard');
    pushToast('info', authUser ? 'Signed out' : 'Opened entry screen');
  }, [authUser, pushToast]);

  const refreshCloudData = useCallback(async () => {
    if (!authUser) return;
    await loadCloudDataForUser(authUser);
  }, [authUser, loadCloudDataForUser]);

  const authActor = useMemo<AuthActor>(() => {
    if (authUser) {
      return {
        userId: authUser.id,
        role: authUser.role,
        name: authUser.fullName,
        assignedShelterId: authUser.assignedShelterId,
      };
    }
    const demoUser = DEMO_USERS[state.activeRole];
    return {
      userId: state.currentUserId ?? demoUser.id,
      role: state.activeRole,
      name:
        state.activeRole === 'volunteer'
          ? state.currentVolunteerName
          : demoUser.fullName,
      assignedShelterId: demoUser.assignedShelterId,
    };
  }, [authUser, state.activeRole, state.currentUserId, state.currentVolunteerName]);

  const actorLabel =
    connectionMode === 'aws'
      ? authActor.name
      : state.activeRole === 'volunteer'
      ? state.currentVolunteerName
      : ROLE_LABELS[state.activeRole];

  const warmthGaps = useMemo(() => calculateAllWarmthGaps(state.shelters), [state.shelters]);

  const allocationPlan = useMemo(
    () => generateAllocationPlan(state.shelters, state.donations, warmthGaps, state.allocations),
    [state.shelters, state.donations, warmthGaps, state.allocations]
  );

  const metrics = useMemo<DashboardMetrics>(() => {
    const totalDonatedUnits = state.donations.reduce((sum, d) => sum + d.totalQuantity, 0);
    const availableSuppliesUnits = state.donations.reduce((sum, d) => sum + d.availableQuantity, 0);
    const outstandingRequestsUnits = warmthGaps.reduce((sum, g) => sum + g.totalShortage, 0);
    const criticalHighSheltersCount = warmthGaps.filter(
      (g) => g.priority === 'Critical' || g.priority === 'High'
    ).length;
    const pendingPickupsCount = state.pickupTasks.filter(
      (t) => t.status !== 'Delivered'
    ).length;
    const completedDeliveriesCount = state.pickupTasks.filter(
      (t) => t.status === 'Delivered'
    ).length;
    const unreadNotificationsCount = state.notifications.filter((n) => !n.read).length;

    return {
      registeredShelters: state.shelters.length,
      totalDonationsCount: state.donations.length,
      totalDonatedUnits,
      availableSuppliesUnits,
      outstandingRequestsUnits,
      criticalHighSheltersCount,
      pendingPickupsCount,
      completedDeliveriesCount,
      unreadNotificationsCount,
      activitySeries: buildActivitySeries(state),
    };
  }, [state, warmthGaps]);

  const setRole = useCallback(
    (role: UserRole) => {
      if (connectionMode === 'aws') {
        pushToast('error', 'Role switching disabled', 'Roles are enforced by Amazon Cognito groups.');
        return;
      }
      const nextDemoUser = DEMO_USERS[role];
      setState((prev) => ({
        ...prev,
        activeRole: role,
        currentUserId: nextDemoUser.id,
        currentVolunteerName:
          role === 'volunteer' ? DEMO_USERS.volunteer.fullName : prev.currentVolunteerName,
      }));
      pushToast('info', `Switched Demo Mode view to ${ROLE_LABELS[role]}`);
    },
    [connectionMode, pushToast]
  );

  const setCurrentVolunteerName = useCallback(
    (name: string) => {
      if (connectionMode === 'aws') return;
      setState((prev) => ({ ...prev, currentVolunteerName: name }));
    },
    [connectionMode]
  );

  const markNotificationRead = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.id === id ? { ...n, read: true } : n
      ),
    }));
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => ({ ...n, read: true })),
    }));
  }, []);

  const resetDemoData = useCallback(() => {
    if (connectionMode === 'aws') return;
    const fresh = resetAppState();
    setState(fresh);
    setSelectedShelterId(null);
    pushToast(
      'success',
      'Demo data restored',
      'All shelters, donations, and tasks reset to initial Indian sample data.'
    );
  }, [connectionMode, pushToast]);

  const warnAwsMutationPending = useCallback(
    (actionLabel: string) => {
      pushToast(
        'error',
        `${actionLabel} requires live AppSync sync`,
        'Direct CRUD mutations for this action should execute against your deployed Amplify Data API. Refresh cloud data or check backend deployment.'
      );
      return false;
    },
    [pushToast]
  );

  const addShelter = useCallback(
    (input: ShelterFormInput): boolean => {
      if (connectionMode === 'aws') return warnAwsMutationPending('Creating shelters');
      const res = createShelter(state, input, actorLabel, authActor);
      if (!res.ok || !res.data) {
        pushToast('error', 'Could not add shelter', res.error);
        return false;
      }
      setState(res.data.state);
      pushToast('success', 'Shelter added', `${res.data.shelter.name} is now active.`);
      return true;
    },
    [connectionMode, warnAwsMutationPending, state, actorLabel, authActor, pushToast]
  );

  const editShelter = useCallback(
    (shelterId: string, input: ShelterFormInput): boolean => {
      if (connectionMode === 'aws') return warnAwsMutationPending('Updating shelters');
      const res = updateShelter(state, shelterId, input, actorLabel, authActor);
      if (!res.ok || !res.data) {
        pushToast('error', 'Could not update shelter', res.error);
        return false;
      }
      setState(res.data.state);
      pushToast('success', 'Shelter updated', `${res.data.shelter.name} saved.`);
      return true;
    },
    [connectionMode, warnAwsMutationPending, state, actorLabel, authActor, pushToast]
  );

  const saveShelterInventory = useCallback(
    (
      shelterId: string,
      payload: {
        usableBlankets: number;
        usableJackets: number;
        requestedBlankets: number;
        requestedJackets: number;
        residentsRequiringProtection: number;
        urgency: Shelter['urgency'];
      }
    ): boolean => {
      if (connectionMode === 'aws') return warnAwsMutationPending('Updating shelter inventory');
      const res = updateShelterInventory(state, shelterId, payload, actorLabel, authActor);
      if (!res.ok || !res.data) {
        pushToast('error', 'Inventory update failed', res.error);
        return false;
      }
      setState(res.data.state);
      pushToast(
        'success',
        'Inventory updated',
        `Warmth Gap score recalculated for ${res.data.shelter.name}.`
      );
      return true;
    },
    [connectionMode, warnAwsMutationPending, state, actorLabel, authActor, pushToast]
  );

  const removeShelter = useCallback(
    (shelterId: string): boolean => {
      if (connectionMode === 'aws') return warnAwsMutationPending('Removing shelters');
      const res = deleteShelter(state, shelterId, actorLabel, authActor);
      if (!res.ok || !res.data) {
        pushToast('error', 'Could not remove shelter', res.error);
        return false;
      }
      setState(res.data);
      pushToast('success', 'Shelter removed');
      return true;
    },
    [connectionMode, warnAwsMutationPending, state, actorLabel, authActor, pushToast]
  );

  const addDonation = useCallback(
    (input: DonationFormInput): boolean => {
      if (connectionMode === 'aws') return warnAwsMutationPending('Registering donations');
      const res = createDonation(state, input, actorLabel, authActor);
      if (!res.ok || !res.data) {
        pushToast('error', 'Could not register donation', res.error);
        return false;
      }
      setState(res.data.state);
      pushToast(
        'success',
        'Donation registered',
        `Created ${res.data.donation.id}. Email preview saved (not sent).`
      );
      return true;
    },
    [connectionMode, warnAwsMutationPending, state, actorLabel, authActor, pushToast]
  );

  const editDonation = useCallback(
    (donationId: string, input: DonationFormInput): boolean => {
      if (connectionMode === 'aws') return warnAwsMutationPending('Editing donations');
      const res = updateDonation(state, donationId, input, actorLabel, authActor);
      if (!res.ok || !res.data) {
        pushToast('error', 'Could not update donation', res.error);
        return false;
      }
      setState(res.data.state);
      pushToast('success', 'Donation updated', `${res.data.donation.id} saved.`);
      return true;
    },
    [connectionMode, warnAwsMutationPending, state, actorLabel, authActor, pushToast]
  );

  const adjustDonationAvailable = useCallback(
    (donationId: string, quantity: number): boolean => {
      if (connectionMode === 'aws') return warnAwsMutationPending('Adjusting donation stock');
      const res = updateDonationAvailableQuantity(
        state,
        donationId,
        quantity,
        actorLabel,
        authActor
      );
      if (!res.ok || !res.data) {
        pushToast('error', 'Quantity update failed', res.error);
        return false;
      }
      setState(res.data.state);
      pushToast(
        'success',
        'Available quantity updated',
        `${res.data.donation.id} now has ${res.data.donation.availableQuantity} available.`
      );
      return true;
    },
    [connectionMode, warnAwsMutationPending, state, actorLabel, authActor, pushToast]
  );

  const removeDonation = useCallback(
    (donationId: string): boolean => {
      if (connectionMode === 'aws') return warnAwsMutationPending('Deleting donations');
      const res = deleteDonation(state, donationId, actorLabel, authActor);
      if (!res.ok || !res.data) {
        pushToast('error', 'Could not delete donation', res.error);
        return false;
      }
      setState(res.data);
      pushToast('success', 'Donation deleted');
      return true;
    },
    [connectionMode, warnAwsMutationPending, state, actorLabel, authActor, pushToast]
  );

  const approveOneAllocation = useCallback(
    (recommendation: AllocationRecommendation, quantity: number): boolean => {
      if (connectionMode === 'aws') {
        const idempotencyKey = generateId('IDEM');
        void (async () => {
          setIsSyncing(true);
          const res = await callCloudApproveAllocation({
            shelterId: recommendation.shelterId,
            donationId: recommendation.donationId,
            targetNeedType: recommendation.targetNeedType,
            compatibility: recommendation.compatibility,
            quantity,
            warmthGapScoreAtApproval: recommendation.warmthGapScore,
            reason: recommendation.reason,
            idempotencyKey,
          });
          setIsSyncing(false);
          if (!res.ok || !res.data) {
            pushToast('error', 'Allocation blocked', res.error);
            return;
          }
          await refreshCloudData();
          pushToast(
            'success',
            `Allocation ${res.data.allocationId} approved`,
            `Created pickup task ${res.data.pickupTaskId} for ${quantity} units.`
          );
        })();
        return true;
      }

      const res = approveAllocation(
        state,
        recommendation,
        quantity,
        actorLabel,
        authActor,
        generateId('IDEM')
      );
      if (!res.ok || !res.data) {
        pushToast('error', 'Allocation blocked', res.error);
        return false;
      }
      setState(res.data.state);
      pushToast(
        'success',
        `Allocation ${res.data.allocation.id} approved`,
        `Created pickup task ${res.data.task.id} and email preview (not sent).`
      );
      return true;
    },
    [connectionMode, state, actorLabel, authActor, pushToast, refreshCloudData]
  );

  const approveAllAllocations = useCallback(
    (items: Array<{ recommendation: AllocationRecommendation; quantity: number }>): boolean => {
      if (connectionMode === 'aws') {
        void (async () => {
          setIsSyncing(true);
          let approved = 0;
          for (const item of items) {
            if (!Number.isInteger(item.quantity) || item.quantity <= 0) continue;
            const res = await callCloudApproveAllocation({
              shelterId: item.recommendation.shelterId,
              donationId: item.recommendation.donationId,
              targetNeedType: item.recommendation.targetNeedType,
              compatibility: item.recommendation.compatibility,
              quantity: item.quantity,
              warmthGapScoreAtApproval: item.recommendation.warmthGapScore,
              reason: item.recommendation.reason,
              idempotencyKey: generateId('IDEM'),
            });
            if (!res.ok) {
              setIsSyncing(false);
              pushToast('error', 'Batch approval stopped', res.error);
              await refreshCloudData();
              return;
            }
            approved += 1;
          }
          setIsSyncing(false);
          await refreshCloudData();
          pushToast('success', `Approved ${approved} allocations via AWS Lambda`);
        })();
        return true;
      }

      const res = approveBatchAllocations(state, items, actorLabel, authActor);
      if (!res.ok || !res.data) {
        pushToast('error', 'Batch approval blocked', res.error);
        return false;
      }
      setState(res.data.state);
      pushToast(
        'success',
        `Approved ${res.data.count} allocations`,
        `${res.data.totalUnits} total units assigned and queued for volunteer pickup.`
      );
      return true;
    },
    [connectionMode, state, actorLabel, authActor, pushToast, refreshCloudData]
  );

  const claimTask = useCallback(
    (
      taskId: string,
      volunteerName: string,
      phone?: string,
      expectedVersion?: number
    ): boolean => {
      if (connectionMode === 'aws') {
        void (async () => {
          setIsSyncing(true);
          const res = await callCloudClaimTask({
            taskId,
            expectedVersion,
            volunteerPhone: phone,
          });
          setIsSyncing(false);
          if (!res.ok) {
            pushToast('error', 'Could not claim task', res.error);
            return;
          }
          await refreshCloudData();
          pushToast('success', `Claimed ${taskId}`);
        })();
        return true;
      }

      const res = claimPickupTask(
        state,
        taskId,
        volunteerName,
        phone,
        authActor,
        expectedVersion
      );
      if (!res.ok || !res.data) {
        pushToast('error', 'Could not claim task', res.error);
        return false;
      }
      setState(res.data.state);
      pushToast(
        'success',
        `Claimed ${res.data.task.id}`,
        `Assigned to ${res.data.task.assignedVolunteer}. Email preview saved (not sent).`
      );
      return true;
    },
    [connectionMode, state, authActor, pushToast, refreshCloudData]
  );

  const assignVolunteer = useCallback(
    (taskId: string, volunteerName: string, phone?: string): boolean => {
      if (connectionMode === 'aws') return warnAwsMutationPending('Assigning volunteers');
      const res = assignVolunteerToTask(
        state,
        taskId,
        volunteerName,
        actorLabel,
        phone,
        authActor
      );
      if (!res.ok || !res.data) {
        pushToast('error', 'Assignment failed', res.error);
        return false;
      }
      setState(res.data.state);
      pushToast(
        'success',
        `Assigned ${res.data.task.assignedVolunteer}`,
        `Updated task ${res.data.task.id}. Email preview saved (not sent).`
      );
      return true;
    },
    [connectionMode, warnAwsMutationPending, state, actorLabel, authActor, pushToast]
  );

  const changeTaskStatus = useCallback(
    (taskId: string, status: PickupStatus): boolean => {
      if (connectionMode === 'aws') {
        void (async () => {
          setIsSyncing(true);
          const res = await callCloudUpdateTaskStatus({ taskId, nextStatus: status });
          setIsSyncing(false);
          if (!res.ok) {
            pushToast('error', 'Status update blocked', res.error);
            return;
          }
          await refreshCloudData();
          pushToast('success', `${taskId} set to ${status}`);
        })();
        return true;
      }

      const res = updatePickupStatus(state, taskId, status, actorLabel, authActor);
      if (!res.ok || !res.data) {
        pushToast('error', 'Status update blocked', res.error);
        return false;
      }
      setState(res.data.state);
      const suffix =
        status === 'Picked Up' || status === 'Delivered'
          ? 'Email preview saved (not sent).'
          : undefined;
      pushToast('success', `${res.data.task.id} set to ${status}`, suffix);
      return true;
    },
    [connectionMode, state, actorLabel, authActor, pushToast, refreshCloudData]
  );

  const value: AppContextValue = {
    state,
    connectionMode,
    awsConfigured,
    authUser,
    authActor,
    authLoading,
    demoModeEntered,
    cloudError,
    isSyncing,
    handleAuthenticated,
    enterDemoMode,
    signOut,
    refreshCloudData,
    activeSection,
    setActiveSection,
    setRole,
    setCurrentVolunteerName,
    warmthGaps,
    allocationPlan,
    metrics,
    toasts,
    dismissToast,
    pushToast,
    markNotificationRead,
    markAllNotificationsRead,
    resetDemoData,
    addShelter,
    editShelter,
    saveShelterInventory,
    removeShelter,
    addDonation,
    editDonation,
    adjustDonationAvailable,
    removeDonation,
    approveOneAllocation,
    approveAllAllocations,
    claimTask,
    assignVolunteer,
    changeTaskStatus,
    selectedShelterId,
    setSelectedShelterId,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
