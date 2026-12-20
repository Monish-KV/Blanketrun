import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { randomUUID } from 'node:crypto';

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

interface AppSyncIdentity {
  sub?: string;
  username?: string;
  groups?: string[];
  claims?: Record<string, unknown>;
}

type PickupStatus = 'Available' | 'Claimed' | 'Picked Up' | 'Delivered';

const VALID_TRANSITIONS: Record<PickupStatus, PickupStatus[]> = {
  Available: ['Claimed'],
  Claimed: ['Available', 'Picked Up'],
  'Picked Up': ['Delivered'],
  Delivered: [],
};

function getGroups(identity?: AppSyncIdentity): string[] {
  if (Array.isArray(identity?.groups)) return identity.groups;
  const claimGroups = identity?.claims?.['cognito:groups'];
  if (Array.isArray(claimGroups)) return claimGroups.map(String);
  return [];
}

/**
 * Atomic volunteer pickup claiming and status transition handler.
 * Uses DynamoDB conditional expressions so two concurrent volunteers
 * cannot claim the same task under any race condition.
 */
export const handler = async (event: {
  info?: { fieldName?: string };
  arguments: {
    taskId: string;
    expectedVersion?: number;
    nextStatus?: PickupStatus;
    volunteerPhone?: string;
  };
  identity?: AppSyncIdentity;
}) => {
  const groups = getGroups(event.identity);
  const isAdmin = groups.includes('Administrator');
  const isVolunteer = groups.includes('Volunteer');
  if (!isAdmin && !isVolunteer) {
    throw new Error('FORBIDDEN: Only volunteers and administrators can claim or update pickup tasks.');
  }

  const userId = event.identity?.sub ?? event.identity?.username;
  if (!userId) throw new Error('UNAUTHORIZED: Missing authenticated user identity.');
  const userName = String(event.identity?.claims?.name ?? event.identity?.claims?.email ?? userId);

  const taskTable = process.env.PICKUP_TASK_TABLE_NAME!;
  const activityTable = process.env.ACTIVITY_TABLE_NAME!;
  const now = new Date().toISOString();
  const fieldName = event.info?.fieldName ?? 'claimPickupTaskAction';

  if (fieldName === 'claimPickupTaskAction') {
    const condExpr =
      event.arguments.expectedVersion !== undefined
        ? '#status = :avail AND attribute_not_exists(assignedVolunteerId) AND #ver = :expVer'
        : '#status = :avail AND attribute_not_exists(assignedVolunteerId)';

    const exprValues: Record<string, unknown> = {
      ':avail': 'Available',
      ':claimed': 'Claimed',
      ':uid': userId,
      ':uname': userName,
      ':phone': event.arguments.volunteerPhone ?? null,
      ':now': now,
      ':inc': 1,
    };
    if (event.arguments.expectedVersion !== undefined) {
      exprValues[':expVer'] = event.arguments.expectedVersion;
    }

    const res = await ddb
      .send(
        new UpdateCommand({
          TableName: taskTable,
          Key: { id: event.arguments.taskId },
          UpdateExpression:
            'SET #status = :claimed, assignedVolunteerId = :uid, assignedVolunteer = :uname, volunteerPhone = :phone, claimedAt = :now, updatedAt = :now, #ver = if_not_exists(#ver, :inc) + :inc',
          ConditionExpression: condExpr,
          ExpressionAttributeNames: { '#status': 'status', '#ver': 'version' },
          ExpressionAttributeValues: exprValues,
          ReturnValues: 'ALL_NEW',
        })
      )
      .catch((err: unknown) => {
        if (err && typeof err === 'object' && 'name' in err && err.name === 'ConditionalCheckFailedException') {
          throw new Error('CONFLICT: This pickup task was already claimed or modified by another user.');
        }
        throw err;
      });

    await ddb.send(
      new PutCommand({
        TableName: activityTable,
        Item: {
          id: `ACT-${randomUUID()}`,
          timestamp: now,
          category: 'volunteer',
          summary: `Task ${event.arguments.taskId} claimed`,
          detail: `${userName} atomically claimed task ${event.arguments.taskId}.`,
          actor: userName,
          actorUserId: userId,
          createdAt: now,
          updatedAt: now,
        },
      })
    );

    return res.Attributes;
  }

  // Status transition update
  const nextStatus = event.arguments.nextStatus;
  if (!nextStatus) {
    throw new Error('VALIDATION_ERROR: nextStatus is required.');
  }

  const existingRes = await ddb.send(
    new GetCommand({ TableName: taskTable, Key: { id: event.arguments.taskId } })
  );
  const existing = existingRes.Item;
  if (!existing) throw new Error('NOT_FOUND: Pickup task not found.');

  if (!isAdmin && existing.assignedVolunteerId !== userId) {
    throw new Error('FORBIDDEN: Only the assigned volunteer or an administrator can update this task.');
  }

  const currentStatus = existing.status as PickupStatus;
  if (!VALID_TRANSITIONS[currentStatus]?.includes(nextStatus)) {
    throw new Error(`VALIDATION_ERROR: Cannot transition task from ${currentStatus} to ${nextStatus}.`);
  }

  const updateExpr =
    nextStatus === 'Available'
      ? 'SET #status = :next, updatedAt = :now, #ver = if_not_exists(#ver, :inc) + :inc REMOVE assignedVolunteerId, assignedVolunteer, volunteerPhone, claimedAt'
      : nextStatus === 'Picked Up'
      ? 'SET #status = :next, pickedUpAt = :now, updatedAt = :now, #ver = if_not_exists(#ver, :inc) + :inc'
      : 'SET #status = :next, deliveredAt = :now, updatedAt = :now, #ver = if_not_exists(#ver, :inc) + :inc';

  const updated = await ddb.send(
    new UpdateCommand({
      TableName: taskTable,
      Key: { id: event.arguments.taskId },
      UpdateExpression: updateExpr,
      ConditionExpression: '#status = :expectedStatus',
      ExpressionAttributeNames: { '#status': 'status', '#ver': 'version' },
      ExpressionAttributeValues: {
        ':next': nextStatus,
        ':expectedStatus': currentStatus,
        ':now': now,
        ':inc': 1,
      },
      ReturnValues: 'ALL_NEW',
    })
  );

  await ddb.send(
    new PutCommand({
      TableName: activityTable,
      Item: {
        id: `ACT-${randomUUID()}`,
        timestamp: now,
        category: 'volunteer',
        summary: `Task ${event.arguments.taskId} marked ${nextStatus}`,
        detail: `${userName} updated status from ${currentStatus} to ${nextStatus}.`,
        actor: userName,
        actorUserId: userId,
        createdAt: now,
        updatedAt: now,
      },
    })
  );

  return updated.Attributes;
};
