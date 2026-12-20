import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import { randomUUID } from 'node:crypto';

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

interface AppSyncIdentity {
  sub?: string;
  username?: string;
  groups?: string[];
  claims?: Record<string, unknown>;
}

interface AllocateArgs {
  shelterId: string;
  donationId: string;
  targetNeedType: 'blankets' | 'jackets';
  compatibility: 'direct' | 'supplemental';
  quantity: number;
  warmthGapScoreAtApproval: number;
  reason: string;
  idempotencyKey?: string;
}

function getGroups(identity?: AppSyncIdentity): string[] {
  if (Array.isArray(identity?.groups)) return identity.groups;
  const claimGroups = identity?.claims?.['cognito:groups'];
  if (Array.isArray(claimGroups)) return claimGroups.map(String);
  return [];
}

/**
 * Atomic server-side supply allocation handler.
 * Enforces:
 *  - Caller belongs to Cognito Administrator group.
 *  - Quantity is a positive integer.
 *  - Optional idempotencyKey prevents duplicate allocations on retry.
 *  - Donation availableQuantity AND (totalQuantity - allocatedHistory) cover requested quantity.
 *  - Target shelter remaining shortage covers requested quantity.
 *  - Executes donation update, shelter update, allocation insert, pickup task insert,
 *    and audit event insert in a single DynamoDB TransactWriteCommand.
 */
export const handler = async (event: { arguments: AllocateArgs; identity?: AppSyncIdentity }) => {
  const groups = getGroups(event.identity);
  if (!groups.includes('Administrator')) {
    throw new Error('FORBIDDEN: Only administrators can approve allocations.');
  }

  const args = event.arguments;
  const quantity = args.quantity;
  if (!Number.isFinite(quantity) || !Number.isInteger(quantity) || quantity <= 0) {
    throw new Error('VALIDATION_ERROR: Allocation quantity must be a positive whole number.');
  }
  if (args.targetNeedType !== 'blankets' && args.targetNeedType !== 'jackets') {
    throw new Error('VALIDATION_ERROR: targetNeedType must be blankets or jackets.');
  }

  const donationTable = process.env.DONATION_TABLE_NAME!;
  const shelterTable = process.env.SHELTER_TABLE_NAME!;
  const allocationTable = process.env.ALLOCATION_TABLE_NAME!;
  const taskTable = process.env.PICKUP_TASK_TABLE_NAME!;
  const activityTable = process.env.ACTIVITY_TABLE_NAME!;

  const [donationRes, shelterRes] = await Promise.all([
    ddb.send(new GetCommand({ TableName: donationTable, Key: { id: args.donationId } })),
    ddb.send(new GetCommand({ TableName: shelterTable, Key: { id: args.shelterId } })),
  ]);

  const donation = donationRes.Item;
  const shelter = shelterRes.Item;
  if (!donation) throw new Error('NOT_FOUND: Source donation does not exist.');
  if (!shelter) throw new Error('NOT_FOUND: Target shelter does not exist.');

  // Cross-check allocation history against donation balance
  const allocIndex = process.env.ALLOCATION_BY_DONATION_INDEX;
  let recordedAllocated = 0;
  if (allocIndex) {
    const queryRes = await ddb.send(
      new QueryCommand({
        TableName: allocationTable,
        IndexName: allocIndex,
        KeyConditionExpression: 'donationId = :did',
        ExpressionAttributeValues: { ':did': args.donationId },
      })
    );
    recordedAllocated = (queryRes.Items ?? []).reduce(
      (sum, item) => sum + (Number(item.quantity) || 0),
      0
    );
  }

  const effectiveAvailable = Math.min(
    Number(donation.availableQuantity ?? 0),
    Math.max(0, Number(donation.totalQuantity ?? 0) - recordedAllocated)
  );
  if (quantity > effectiveAvailable) {
    throw new Error(
      `CONFLICT: Cannot allocate ${quantity} units; only ${effectiveAvailable} unallocated units remain on ${args.donationId}.`
    );
  }

  const shelterShortage =
    args.targetNeedType === 'blankets'
      ? Math.max(0, Number(shelter.requestedBlankets ?? 0) - Number(shelter.usableBlankets ?? 0))
      : Math.max(0, Number(shelter.requestedJackets ?? 0) - Number(shelter.usableJackets ?? 0));

  if (quantity > shelterShortage) {
    throw new Error(
      `CONFLICT: Cannot allocate ${quantity} units; ${shelter.name} only needs ${shelterShortage} more ${args.targetNeedType}.`
    );
  }

  const now = new Date().toISOString();
  const allocationId = args.idempotencyKey ? `ALC-${args.idempotencyKey}` : `ALC-${randomUUID()}`;
  const taskId = `TSK-${randomUUID()}`;
  const activityId = `ACT-${randomUUID()}`;
  const nextAvailable = effectiveAvailable - quantity;
  const nextDonationStatus =
    nextAvailable <= 0
      ? 'allocated'
      : nextAvailable < Number(donation.totalQuantity)
      ? 'partially_allocated'
      : 'available';

  const approvedByUserId = event.identity?.sub ?? event.identity?.username ?? 'unknown';
  const approvedByName = String(event.identity?.claims?.name ?? event.identity?.claims?.email ?? 'Administrator');

  const usableAttr = args.targetNeedType === 'blankets' ? 'usableBlankets' : 'usableJackets';
  const currentUsable = Number(shelter[usableAttr] ?? 0);

  await ddb.send(
    new TransactWriteCommand({
      TransactItems: [
        {
          Update: {
            TableName: donationTable,
            Key: { id: args.donationId },
            UpdateExpression:
              'SET availableQuantity = :nextAvail, #status = :nextStatus, updatedAt = :now',
            ConditionExpression: 'availableQuantity >= :qty',
            ExpressionAttributeNames: { '#status': 'status' },
            ExpressionAttributeValues: {
              ':nextAvail': nextAvailable,
              ':nextStatus': nextDonationStatus,
              ':qty': quantity,
              ':now': now,
            },
          },
        },
        {
          Update: {
            TableName: shelterTable,
            Key: { id: args.shelterId },
            UpdateExpression: `SET ${usableAttr} = :nextUsable, lastUpdated = :now, updatedAt = :now`,
            ConditionExpression: `${usableAttr} = :expectedUsable`,
            ExpressionAttributeValues: {
              ':nextUsable': currentUsable + quantity,
              ':expectedUsable': currentUsable,
              ':now': now,
            },
          },
        },
        {
          Put: {
            TableName: allocationTable,
            Item: {
              id: allocationId,
              approvedAt: now,
              approvedBy: approvedByName,
              approvedByUserId,
              idempotencyKey: args.idempotencyKey ?? allocationId,
              shelterId: args.shelterId,
              shelterName: shelter.name,
              donationId: args.donationId,
              donorName: donation.donorOrganization || donation.donorName,
              itemType: donation.itemType,
              targetNeedType: args.targetNeedType,
              compatibility: args.compatibility,
              quantity,
              warmthGapScoreAtApproval: args.warmthGapScoreAtApproval,
              reason: args.reason,
              pickupTaskId: taskId,
              createdAt: now,
              updatedAt: now,
            },
            ConditionExpression: 'attribute_not_exists(id)',
          },
        },
        {
          Put: {
            TableName: taskTable,
            Item: {
              id: taskId,
              donationId: args.donationId,
              itemType: donation.itemType,
              donorName: donation.donorOrganization || donation.donorName,
              pickupLocation: `${donation.pickupLocation}, ${donation.pickupDistrict}`,
              shelterId: args.shelterId,
              shelterName: shelter.name,
              shelterAddress: shelter.address,
              quantity,
              assignedVolunteer: null,
              assignedVolunteerId: null,
              status: 'Available',
              version: 1,
              allocationId,
              createdAt: now,
              updatedAt: now,
              notes: `${args.compatibility === 'supplemental' ? 'Supplemental' : 'Direct'} allocation approved by ${approvedByName}.`,
            },
            ConditionExpression: 'attribute_not_exists(id)',
          },
        },
        {
          Put: {
            TableName: activityTable,
            Item: {
              id: activityId,
              timestamp: now,
              category: 'allocation',
              summary: `Allocation ${allocationId} approved`,
              detail: `${quantity} ${donation.itemType} from ${args.donationId} allocated to ${shelter.name}. Pickup task ${taskId} created.`,
              actor: approvedByName,
              actorUserId: approvedByUserId,
              createdAt: now,
              updatedAt: now,
            },
          },
        },
      ],
    })
  );

  return {
    allocationId,
    pickupTaskId: taskId,
    nextAvailableQuantity: nextAvailable,
    donationStatus: nextDonationStatus,
  };
};
