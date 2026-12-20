import { a, defineData, type ClientSchema } from '@aws-amplify/backend';
import { allocateSupply } from '../functions/allocate-supply/resource';
import { claimPickup } from '../functions/claim-pickup/resource';
import { sendNotification } from '../functions/send-notification/resource';
import { weatherContext } from '../functions/weather-context/resource';

/**
 * BlanketRun AWS Amplify Data (AppSync + DynamoDB) schema.
 *
 * Authorization rules enforce role-based access directly on the backend:
 * - Administrator: full management of shelters, donations, allocations, tasks, and users.
 * - ShelterManager: read/update assigned shelter, read allocations & tasks.
 * - Donor: create & manage own donations, read shelters (for demand), read allocations & tasks.
 * - Volunteer: read shelters & tasks, atomically claim and update assigned tasks via Lambda.
 */
const schema = a.schema({
  UserRole: a.enum(['administrator', 'shelter_manager', 'donor', 'volunteer']),
  ItemType: a.enum(['blankets', 'jackets', 'warm_clothing', 'sleeping_materials']),
  DonationCondition: a.enum(['new', 'gently_used', 'refurbished']),
  UrgencyLevel: a.enum(['critical', 'high', 'moderate', 'low']),
  DonationStatus: a.enum(['available', 'partially_allocated', 'allocated']),
  PickupStatus: a.enum(['Available', 'Claimed', 'PickedUp', 'Delivered']),
  CompatibilityType: a.enum(['direct', 'supplemental']),

  UserProfile: a
    .model({
      email: a.string().required(),
      fullName: a.string().required(),
      role: a.ref('UserRole').required(),
      assignedShelterId: a.string(),
      phone: a.string(),
      emailVerified: a.boolean().default(false),
    })
    .authorization((allow) => [
      allow.ownerDefinedIn('id').to(['read']),
      allow.groups(['Administrator']),
    ]),

  WeatherContextType: a.customType({
    district: a.string().required(),
    overnightLowC: a.integer().required(),
    windChillC: a.integer().required(),
    condition: a.string().required(),
    humidityPct: a.integer().required(),
    advisory: a.string().required(),
    sourceLabel: a.string().required(),
    observedDate: a.string().required(),
    isSimulated: a.boolean().required(),
  }),

  Shelter: a
    .model({
      name: a.string().required(),
      district: a.string().required(),
      address: a.string().required(),
      totalResidents: a.integer().required(),
      residentsRequiringProtection: a.integer().required(),
      usableBlankets: a.integer().required(),
      usableJackets: a.integer().required(),
      requestedBlankets: a.integer().required(),
      requestedJackets: a.integer().required(),
      urgency: a.ref('UrgencyLevel').required(),
      contactName: a.string().required(),
      contactPhone: a.string().required(),
      contactEmail: a.string().required(),
      managerUserId: a.string(),
      lastUpdated: a.datetime().required(),
      notes: a.string(),
      weather: a.ref('WeatherContextType').required(),
    })
    .authorization((allow) => [
      allow.groups(['Administrator']),
      allow.ownerDefinedIn('managerUserId').to(['read', 'update']),
      allow.authenticated().to(['read']),
    ]),

  Donation: a
    .model({
      donorName: a.string().required(),
      donorOrganization: a.string(),
      donorContact: a.string().required(),
      ownerUserId: a.string().required(),
      itemType: a.ref('ItemType').required(),
      totalQuantity: a.integer().required(),
      availableQuantity: a.integer().required(),
      condition: a.ref('DonationCondition').required(),
      pickupLocation: a.string().required(),
      pickupDistrict: a.string().required(),
      status: a.ref('DonationStatus').required(),
      registeredDate: a.datetime().required(),
      notes: a.string(),
    })
    .authorization((allow) => [
      allow.groups(['Administrator']),
      allow.ownerDefinedIn('ownerUserId').to(['create', 'read', 'update']),
      allow.groups(['ShelterManager', 'Volunteer']).to(['read']),
    ]),

  Allocation: a
    .model({
      approvedAt: a.datetime().required(),
      approvedBy: a.string().required(),
      approvedByUserId: a.string().required(),
      idempotencyKey: a.string(),
      shelterId: a.string().required(),
      shelterName: a.string().required(),
      donationId: a.string().required(),
      donorName: a.string().required(),
      itemType: a.ref('ItemType').required(),
      targetNeedType: a.string().required(),
      compatibility: a.ref('CompatibilityType').required(),
      quantity: a.integer().required(),
      warmthGapScoreAtApproval: a.integer().required(),
      reason: a.string().required(),
      pickupTaskId: a.string().required(),
    })
    .secondaryIndexes((index) => [
      index('donationId').name('byDonationId'),
      index('shelterId').name('byShelterId'),
    ])
    .authorization((allow) => [
      // Immutable records written by Administrator/allocateSupply Lambda only
      allow.groups(['Administrator']).to(['read']),
      allow.authenticated().to(['read']),
    ]),

  PickupTask: a
    .model({
      donationId: a.string().required(),
      itemType: a.ref('ItemType').required(),
      donorName: a.string().required(),
      pickupLocation: a.string().required(),
      shelterId: a.string().required(),
      shelterName: a.string().required(),
      shelterAddress: a.string().required(),
      quantity: a.integer().required(),
      assignedVolunteer: a.string(),
      assignedVolunteerId: a.string(),
      volunteerPhone: a.string(),
      status: a.ref('PickupStatus').required(),
      version: a.integer().required(),
      claimedAt: a.datetime(),
      pickedUpAt: a.datetime(),
      deliveredAt: a.datetime(),
      allocationId: a.string(),
      notes: a.string(),
    })
    .authorization((allow) => [
      allow.groups(['Administrator']).to(['read', 'create', 'update']),
      allow.authenticated().to(['read']),
    ]),

  ActivityEvent: a
    .model({
      timestamp: a.datetime().required(),
      category: a.string().required(),
      summary: a.string().required(),
      detail: a.string().required(),
      actor: a.string().required(),
      actorUserId: a.string(),
    })
    .authorization((allow) => [
      allow.groups(['Administrator']).to(['read', 'create']),
      allow.authenticated().to(['read']),
    ]),

  AppNotification: a
    .model({
      timestamp: a.datetime().required(),
      title: a.string().required(),
      description: a.string().required(),
      severity: a.string().required(),
      read: a.boolean().default(false),
      recipientUserId: a.string(),
      targetSection: a.string(),
    })
    .authorization((allow) => [
      allow.groups(['Administrator']),
      allow.ownerDefinedIn('recipientUserId').to(['read', 'update']),
    ]),

  // Custom server-side Lambda actions
  ApproveAllocationResult: a.customType({
    allocationId: a.string().required(),
    pickupTaskId: a.string().required(),
    nextAvailableQuantity: a.integer().required(),
    donationStatus: a.string().required(),
  }),

  approveAllocationAction: a
    .mutation()
    .arguments({
      shelterId: a.string().required(),
      donationId: a.string().required(),
      targetNeedType: a.string().required(),
      compatibility: a.string().required(),
      quantity: a.integer().required(),
      warmthGapScoreAtApproval: a.integer().required(),
      reason: a.string().required(),
      idempotencyKey: a.string(),
    })
    .returns(a.ref('ApproveAllocationResult'))
    .authorization((allow) => [allow.groups(['Administrator'])])
    .handler(a.handler.function(allocateSupply)),

  claimPickupTaskAction: a
    .mutation()
    .arguments({
      taskId: a.string().required(),
      expectedVersion: a.integer(),
      volunteerPhone: a.string(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.groups(['Administrator', 'Volunteer'])])
    .handler(a.handler.function(claimPickup)),

  updatePickupStatusAction: a
    .mutation()
    .arguments({
      taskId: a.string().required(),
      nextStatus: a.string().required(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.groups(['Administrator', 'Volunteer'])])
    .handler(a.handler.function(claimPickup)),

  NotificationSendResult: a.customType({
    sent: a.boolean().required(),
    configured: a.boolean().required(),
    messageId: a.string(),
    reason: a.string(),
  }),

  sendReliefNotificationAction: a
    .mutation()
    .arguments({
      recipientEmail: a.string().required(),
      eventType: a.string().required(),
      subject: a.string().required(),
      messageBody: a.string().required(),
    })
    .returns(a.ref('NotificationSendResult'))
    .authorization((allow) => [allow.groups(['Administrator'])])
    .handler(a.handler.function(sendNotification)),

  getWeatherContextAction: a
    .query()
    .arguments({
      district: a.string().required(),
    })
    .returns(a.ref('WeatherContextType'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(weatherContext)),
});

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: 'userPool',
  },
});
