import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  AllocationRecommendation,
  AppState,
  DailyActivityPoint,
  DonationFormInput,
  NavSection,
  PickupStatus,
  Shelter,
  ShelterFormInput,
  UserRole,
  WarmthGapResult,
} from '../types/domain';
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
import { ROLE_LABELS } from '../utils/formatters';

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
  claimTask: (taskId: string, volunteerName: string, phone?: string) => boolean;
  assignVolunteer: (taskId: string, volunteerName: string, phone?: string) => boolean;
  changeTaskStatus: (taskId: string, status: PickupStatus) => boolean;

  // Quick cross-page navigation helper
  selectedShelterId: string | null;
  setSelectedShelterId: (id: string | null) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function buildActivitySeries(state: AppState): DailyActivityPoint[] {
  const days: Array<{ isoPrefix: string; label: string }> = [
    { isoPrefix: '2026-12-16', label: 'Dec 16' },
    { isoPrefix: '2026-12-17', label: 'Dec 17' },
    { isoPrefix: '2026-12-18', label: 'Dec 18' },
    { isoPrefix: '2026-12-19', label: 'Dec 19' },
    { isoPrefix: '2026-12-20', label: 'Dec 20' },
  ];

  return days.map(({ isoPrefix, label }) => {
    const donationsUnits = state.donations
      .filter((d) => d.registeredDate.startsWith(isoPrefix))
      .reduce((sum, d) => sum + d.totalQuantity, 0);

    const deliveredUnits = state.pickupTasks
      .filter(
        (t) =>
          t.status === 'Delivered' &&
          (t.deliveredAt?.startsWith(isoPrefix) || t.updatedAt.startsWith(isoPrefix))
      )
      .reduce((sum, t) => sum + t.quantity, 0);

    return { dateLabel: label, donationsUnits, deliveredUnits };
  });
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AppState>(() => loadAppState());
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [selectedShelterId, setSelectedShelterId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => {
    saveAppState(state);
  }, [state]);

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

  const actorLabel =
    state.activeRole === 'volunteer'
      ? state.currentVolunteerName
      : ROLE_LABELS[state.activeRole];

  const warmthGaps = useMemo(() => calculateAllWarmthGaps(state.shelters), [state.shelters]);

  const allocationPlan = useMemo(
    () => generateAllocationPlan(state.shelters, state.donations, warmthGaps),
    [state.shelters, state.donations, warmthGaps]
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
      setState((prev) => ({ ...prev, activeRole: role }));
      pushToast('info', `Switched view to ${ROLE_LABELS[role]}`);
    },
    [pushToast]
  );

  const setCurrentVolunteerName = useCallback((name: string) => {
    setState((prev) => ({ ...prev, currentVolunteerName: name }));
  }, []);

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
    const fresh = resetAppState();
    setState(fresh);
    setSelectedShelterId(null);
    pushToast('success', 'Demo data restored', 'All shelters, donations, and tasks reset to initial sample state.');
  }, [pushToast]);

  const addShelter = useCallback(
    (input: ShelterFormInput): boolean => {
      const res = createShelter(state, input, actorLabel);
      if (!res.ok || !res.data) {
        pushToast('error', 'Could not add shelter', res.error);
        return false;
      }
      setState(res.data.state);
      pushToast('success', 'Shelter added', `${res.data.shelter.name} is now active.`);
      return true;
    },
    [state, actorLabel, pushToast]
  );

  const editShelter = useCallback(
    (shelterId: string, input: ShelterFormInput): boolean => {
      const res = updateShelter(state, shelterId, input, actorLabel);
      if (!res.ok || !res.data) {
        pushToast('error', 'Could not update shelter', res.error);
        return false;
      }
      setState(res.data.state);
      pushToast('success', 'Shelter updated', `${res.data.shelter.name} saved.`);
      return true;
    },
    [state, actorLabel, pushToast]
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
      const res = updateShelterInventory(state, shelterId, payload, actorLabel);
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
    [state, actorLabel, pushToast]
  );

  const removeShelter = useCallback(
    (shelterId: string): boolean => {
      const res = deleteShelter(state, shelterId, actorLabel);
      if (!res.ok || !res.data) {
        pushToast('error', 'Could not remove shelter', res.error);
        return false;
      }
      setState(res.data);
      pushToast('success', 'Shelter removed');
      return true;
    },
    [state, actorLabel, pushToast]
  );

  const addDonation = useCallback(
    (input: DonationFormInput): boolean => {
      const res = createDonation(state, input, actorLabel);
      if (!res.ok || !res.data) {
        pushToast('error', 'Could not register donation', res.error);
        return false;
      }
      setState(res.data.state);
      pushToast('success', 'Donation registered', `Created ${res.data.donation.id}.`);
      return true;
    },
    [state, actorLabel, pushToast]
  );

  const editDonation = useCallback(
    (donationId: string, input: DonationFormInput): boolean => {
      const res = updateDonation(state, donationId, input, actorLabel);
      if (!res.ok || !res.data) {
        pushToast('error', 'Could not update donation', res.error);
        return false;
      }
      setState(res.data.state);
      pushToast('success', 'Donation updated', `${res.data.donation.id} saved.`);
      return true;
    },
    [state, actorLabel, pushToast]
  );

  const adjustDonationAvailable = useCallback(
    (donationId: string, quantity: number): boolean => {
      const res = updateDonationAvailableQuantity(state, donationId, quantity, actorLabel);
      if (!res.ok || !res.data) {
        pushToast('error', 'Quantity update failed', res.error);
        return false;
      }
      setState(res.data.state);
      pushToast('success', 'Available quantity updated', `${res.data.donation.id} now has ${res.data.donation.availableQuantity} available.`);
      return true;
    },
    [state, actorLabel, pushToast]
  );

  const removeDonation = useCallback(
    (donationId: string): boolean => {
      const res = deleteDonation(state, donationId, actorLabel);
      if (!res.ok || !res.data) {
        pushToast('error', 'Could not delete donation', res.error);
        return false;
      }
      setState(res.data);
      pushToast('success', 'Donation deleted');
      return true;
    },
    [state, actorLabel, pushToast]
  );

  const approveOneAllocation = useCallback(
    (recommendation: AllocationRecommendation, quantity: number): boolean => {
      const res = approveAllocation(state, recommendation, quantity, actorLabel);
      if (!res.ok || !res.data) {
        pushToast('error', 'Allocation blocked', res.error);
        return false;
      }
      setState(res.data.state);
      pushToast(
        'success',
        `Allocation ${res.data.allocation.id} approved`,
        `Created pickup task ${res.data.task.id} for ${res.data.allocation.quantity} units.`
      );
      return true;
    },
    [state, actorLabel, pushToast]
  );

  const approveAllAllocations = useCallback(
    (items: Array<{ recommendation: AllocationRecommendation; quantity: number }>): boolean => {
      const res = approveBatchAllocations(state, items, actorLabel);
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
    [state, actorLabel, pushToast]
  );

  const claimTask = useCallback(
    (taskId: string, volunteerName: string, phone?: string): boolean => {
      const res = claimPickupTask(state, taskId, volunteerName, phone);
      if (!res.ok || !res.data) {
        pushToast('error', 'Could not claim task', res.error);
        return false;
      }
      setState(res.data.state);
      pushToast('success', `Claimed ${res.data.task.id}`, `Assigned to ${res.data.task.assignedVolunteer}.`);
      return true;
    },
    [state, pushToast]
  );

  const assignVolunteer = useCallback(
    (taskId: string, volunteerName: string, phone?: string): boolean => {
      const res = assignVolunteerToTask(state, taskId, volunteerName, actorLabel, phone);
      if (!res.ok || !res.data) {
        pushToast('error', 'Assignment failed', res.error);
        return false;
      }
      setState(res.data.state);
      pushToast('success', `Assigned ${res.data.task.assignedVolunteer}`, `Updated task ${res.data.task.id}.`);
      return true;
    },
    [state, actorLabel, pushToast]
  );

  const changeTaskStatus = useCallback(
    (taskId: string, status: PickupStatus): boolean => {
      const res = updatePickupStatus(state, taskId, status, actorLabel);
      if (!res.ok || !res.data) {
        pushToast('error', 'Status update blocked', res.error);
        return false;
      }
      setState(res.data.state);
      pushToast('success', `${res.data.task.id} set to ${status}`);
      return true;
    },
    [state, actorLabel, pushToast]
  );

  const value: AppContextValue = {
    state,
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
