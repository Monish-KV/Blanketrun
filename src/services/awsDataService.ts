import { generateClient } from 'aws-amplify/data';
import {
  ActivityEvent,
  AllocationRecord,
  AppNotification,
  Donation,
  PickupStatus,
  PickupTask,
  ServiceResult,
  Shelter,
} from '../types/domain';
import { configureAmplifyIfAvailable } from './awsConfig';

/**
 * Real AWS AppSync / DynamoDB adapter using aws-amplify/data.
 * Never falls back silently to localStorage when an AWS request fails.
 */

interface CloudSnapshot {
  shelters: Shelter[];
  donations: Donation[];
  allocations: AllocationRecord[];
  pickupTasks: PickupTask[];
  activities: ActivityEvent[];
  notifications: AppNotification[];
}

const LIST_ALL_QUERY = /* GraphQL */ `
  query LoadBlanketRunState {
    listShelters(limit: 200) {
      items {
        id name district address totalResidents residentsRequiringProtection
        usableBlankets usableJackets requestedBlankets requestedJackets
        urgency contactName contactPhone contactEmail managerUserId
        lastUpdated notes
        weather {
          district overnightLowC windChillC condition humidityPct
          advisory sourceLabel observedDate isSimulated
        }
      }
    }
    listDonations(limit: 300) {
      items {
        id donorName donorOrganization donorContact ownerUserId itemType
        totalQuantity availableQuantity condition pickupLocation
        pickupDistrict status registeredDate notes
      }
    }
    listAllocations(limit: 300) {
      items {
        id approvedAt approvedBy approvedByUserId idempotencyKey
        shelterId shelterName donationId donorName itemType targetNeedType
        compatibility quantity warmthGapScoreAtApproval reason pickupTaskId
      }
    }
    listPickupTasks(limit: 300) {
      items {
        id donationId itemType donorName pickupLocation shelterId
        shelterName shelterAddress quantity assignedVolunteer
        assignedVolunteerId volunteerPhone status version
        createdAt updatedAt claimedAt pickedUpAt deliveredAt allocationId notes
      }
    }
    listActivityEvents(limit: 100) {
      items {
        id timestamp category summary detail actor
      }
    }
    listAppNotifications(limit: 50) {
      items {
        id timestamp title description severity read targetSection
      }
    }
  }
`;

function mapGqlStatusToUi(status: string): PickupStatus {
  if (status === 'PickedUp') return 'Picked Up';
  if (status === 'Claimed' || status === 'Delivered' || status === 'Available') {
    return status;
  }
  return 'Available';
}

function getClient() {
  const status = configureAmplifyIfAvailable();
  if (!status.isConfigured || !status.hasAppSync) {
    throw new Error('AWS AppSync backend is not configured.');
  }
  return generateClient({ authMode: 'userPool' });
}

export async function fetchCloudState(): Promise<ServiceResult<CloudSnapshot>> {
  try {
    const client = getClient();
    const res = (await client.graphql({ query: LIST_ALL_QUERY })) as {
      data?: {
        listShelters?: { items?: Shelter[] };
        listDonations?: { items?: Donation[] };
        listAllocations?: { items?: AllocationRecord[] };
        listPickupTasks?: { items?: Array<PickupTask & { status: string }> };
        listActivityEvents?: { items?: ActivityEvent[] };
        listAppNotifications?: { items?: AppNotification[] };
      };
      errors?: Array<{ message?: string }>;
    };

    if (res.errors && res.errors.length > 0) {
      return { ok: false, error: res.errors[0].message ?? 'AppSync query failed.' };
    }

    const data = res.data;
    return {
      ok: true,
      data: {
        shelters: (data?.listShelters?.items ?? []).filter(Boolean),
        donations: (data?.listDonations?.items ?? []).filter(Boolean),
        allocations: (data?.listAllocations?.items ?? []).filter(Boolean),
        pickupTasks: (data?.listPickupTasks?.items ?? [])
          .filter(Boolean)
          .map((t) => ({ ...t, status: mapGqlStatusToUi(t.status) })),
        activities: (data?.listActivityEvents?.items ?? []).filter(Boolean),
        notifications: (data?.listAppNotifications?.items ?? []).filter(Boolean),
      },
    };
  } catch (err) {
    const message =
      err && typeof err === 'object' && 'message' in err && typeof err.message === 'string'
        ? err.message
        : 'Could not load data from AWS AppSync.';
    return { ok: false, error: message };
  }
}

export async function callCloudApproveAllocation(args: {
  shelterId: string;
  donationId: string;
  targetNeedType: 'blankets' | 'jackets';
  compatibility: 'direct' | 'supplemental';
  quantity: number;
  warmthGapScoreAtApproval: number;
  reason: string;
  idempotencyKey?: string;
}): Promise<ServiceResult<{ allocationId: string; pickupTaskId: string }>> {
  try {
    const client = getClient();
    const mutation = /* GraphQL */ `
      mutation ApproveAllocation(
        $shelterId: String!
        $donationId: String!
        $targetNeedType: String!
        $compatibility: String!
        $quantity: Int!
        $warmthGapScoreAtApproval: Int!
        $reason: String!
        $idempotencyKey: String
      ) {
        approveAllocationAction(
          shelterId: $shelterId
          donationId: $donationId
          targetNeedType: $targetNeedType
          compatibility: $compatibility
          quantity: $quantity
          warmthGapScoreAtApproval: $warmthGapScoreAtApproval
          reason: $reason
          idempotencyKey: $idempotencyKey
        ) {
          allocationId
          pickupTaskId
        }
      }
    `;
    const res = (await client.graphql({ query: mutation, variables: args })) as {
      data?: { approveAllocationAction?: { allocationId: string; pickupTaskId: string } };
      errors?: Array<{ message?: string }>;
    };
    if (res.errors?.length) {
      return { ok: false, error: res.errors[0].message ?? 'Allocation mutation failed.' };
    }
    if (!res.data?.approveAllocationAction) {
      return { ok: false, error: 'Empty response from allocation Lambda.' };
    }
    return { ok: true, data: res.data.approveAllocationAction };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Allocation request failed.',
    };
  }
}

export async function callCloudClaimTask(args: {
  taskId: string;
  expectedVersion?: number;
  volunteerPhone?: string;
}): Promise<ServiceResult<unknown>> {
  try {
    const client = getClient();
    const mutation = /* GraphQL */ `
      mutation ClaimPickup($taskId: String!, $expectedVersion: Int, $volunteerPhone: String) {
        claimPickupTaskAction(
          taskId: $taskId
          expectedVersion: $expectedVersion
          volunteerPhone: $volunteerPhone
        )
      }
    `;
    const res = (await client.graphql({ query: mutation, variables: args })) as {
      data?: { claimPickupTaskAction?: unknown };
      errors?: Array<{ message?: string }>;
    };
    if (res.errors?.length) {
      return { ok: false, error: res.errors[0].message ?? 'Task claim failed.' };
    }
    return { ok: true, data: res.data?.claimPickupTaskAction };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Task claim failed.' };
  }
}

export async function callCloudUpdateTaskStatus(args: {
  taskId: string;
  nextStatus: PickupStatus;
}): Promise<ServiceResult<unknown>> {
  try {
    const client = getClient();
    const mutation = /* GraphQL */ `
      mutation UpdatePickupStatus($taskId: String!, $nextStatus: String!) {
        updatePickupStatusAction(taskId: $taskId, nextStatus: $nextStatus)
      }
    `;
    const res = (await client.graphql({ query: mutation, variables: args })) as {
      data?: { updatePickupStatusAction?: unknown };
      errors?: Array<{ message?: string }>;
    };
    if (res.errors?.length) {
      return { ok: false, error: res.errors[0].message ?? 'Status update failed.' };
    }
    return { ok: true, data: res.data?.updatePickupStatusAction };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Status update failed.' };
  }
}
