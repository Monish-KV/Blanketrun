import {
  AllocationRecord,
  Donation,
  EmailNotificationPreview,
  EmailNotificationType,
  NavSection,
  PickupTask,
  Shelter,
} from '../types/domain';
import { generateId, ITEM_TYPE_LABELS } from '../utils/formatters';

export const EMAIL_PREVIEW_STATUS = 'Preview only — email not sent' as const;

export const EMAIL_NOTIFICATION_TYPE_LABELS: Record<EmailNotificationType, string> = {
  donation_registered: 'Donation registration',
  allocation_approved: 'Allocation approval',
  volunteer_assigned: 'Volunteer assignment',
  pickup_completed: 'Pickup completion',
  delivery_completed: 'Delivery completion',
};

export const EMAIL_TYPE_TARGET_SECTION: Record<EmailNotificationType, NavSection> = {
  donation_registered: 'donations',
  allocation_approved: 'allocation',
  volunteer_assigned: 'volunteers',
  pickup_completed: 'volunteers',
  delivery_completed: 'volunteers',
};

const VOLUNTEER_DEMO_EMAILS: Record<string, string> = {
  'Aarav Sharma': 'aarav.sharma@demo.blanketrun.local',
  'Priya Nair': 'priya.nair@demo.blanketrun.local',
  'Rohan Deshmukh': 'rohan.deshmukh@demo.blanketrun.local',
  'Ananya Verma': 'ananya.verma@demo.blanketrun.local',
  'Vikram Singh': 'vikram.singh@demo.blanketrun.local',
  'Meera Iyer': 'meera.iyer@demo.blanketrun.local',
};

function resolveRecipientEmail(contact: string | undefined, fallbackName: string): string {
  if (contact && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.trim())) {
    return contact.trim();
  }
  const slug = fallbackName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '') || 'member';
  return `${slug}@demo.blanketrun.local`;
}

export function resolveVolunteerEmail(volunteerName: string): string {
  return (
    VOLUNTEER_DEMO_EMAILS[volunteerName] ??
    resolveRecipientEmail(undefined, volunteerName)
  );
}

export function buildDonationRegisteredEmail(
  donation: Donation,
  timestamp = donation.registeredDate
): EmailNotificationPreview {
  const donorLabel = donation.donorOrganization || donation.donorName;
  const itemLabel = ITEM_TYPE_LABELS[donation.itemType].toLowerCase();
  const recipientEmail = resolveRecipientEmail(donation.donorContact, donorLabel);

  return {
    id: generateId('EML'),
    type: 'donation_registered',
    typeLabel: EMAIL_NOTIFICATION_TYPE_LABELS.donation_registered,
    recipientName: donorLabel,
    recipientEmail,
    subject: `BlanketRun donation received: ${donation.id} (${donation.totalQuantity} ${itemLabel})`,
    body: [
      `Hello ${donation.donorName},`,
      '',
      `Thank you for registering winter-relief supplies with BlanketRun.`,
      '',
      `Donation ID: ${donation.id}`,
      `Organization: ${donorLabel}`,
      `Item type: ${ITEM_TYPE_LABELS[donation.itemType]}`,
      `Quantity registered: ${donation.totalQuantity} units`,
      `Available for allocation: ${donation.availableQuantity} units`,
      `Pickup location: ${donation.pickupLocation}, ${donation.pickupDistrict}`,
      '',
      `Our coordination team will match this batch with priority shelters using the Warmth Gap Engine and share updates once an allocation is approved.`,
      '',
      `— BlanketRun Prototype Coordination Desk`,
      `(Note: Prototype Mode preview only — no email was sent.)`,
    ].join('\n'),
    relatedEntityType: 'donation',
    relatedEntityId: donation.id,
    relatedEntityLabel: `${donation.id} · ${donorLabel}`,
    timestamp,
    deliveryStatus: EMAIL_PREVIEW_STATUS,
  };
}

export function buildAllocationApprovedEmail(
  allocation: AllocationRecord,
  shelter?: Pick<Shelter, 'contactName' | 'contactEmail' | 'district'>,
  timestamp = allocation.approvedAt
): EmailNotificationPreview {
  const itemLabel = ITEM_TYPE_LABELS[allocation.itemType].toLowerCase();
  const recipientName = shelter?.contactName || allocation.shelterName;
  const recipientEmail = resolveRecipientEmail(shelter?.contactEmail, allocation.shelterName);

  return {
    id: generateId('EML'),
    type: 'allocation_approved',
    typeLabel: EMAIL_NOTIFICATION_TYPE_LABELS.allocation_approved,
    recipientName,
    recipientEmail,
    subject: `Allocation approved for ${allocation.shelterName}: ${allocation.quantity} ${itemLabel} (${allocation.id})`,
    body: [
      `Hello ${recipientName},`,
      '',
      `An allocation has been approved for ${allocation.shelterName}.`,
      '',
      `Allocation ID: ${allocation.id}`,
      `Pickup task ID: ${allocation.pickupTaskId}`,
      `Source donation: ${allocation.donationId} (${allocation.donorName})`,
      `Supply type: ${ITEM_TYPE_LABELS[allocation.itemType]} (${allocation.compatibility} match for ${allocation.targetNeedType})`,
      `Quantity assigned: ${allocation.quantity} units`,
      `Warmth Gap Score at approval: ${allocation.warmthGapScoreAtApproval}/100`,
      `Approved by: ${allocation.approvedBy}`,
      `Rationale: ${allocation.reason}`,
      '',
      `A pickup task has been queued in Volunteer Coordination for dispatch.`,
      '',
      `— BlanketRun Prototype Coordination Desk`,
      `(Note: Prototype Mode preview only — no email was sent.)`,
    ].join('\n'),
    relatedEntityType: 'allocation',
    relatedEntityId: allocation.id,
    relatedEntityLabel: `${allocation.id} → ${allocation.shelterName}`,
    timestamp,
    deliveryStatus: EMAIL_PREVIEW_STATUS,
  };
}

export function buildVolunteerAssignedEmail(
  task: PickupTask,
  actionKind: 'claimed' | 'assigned',
  timestamp = task.claimedAt || task.updatedAt
): EmailNotificationPreview {
  const volunteerName = task.assignedVolunteer || 'Volunteer';
  const itemLabel = ITEM_TYPE_LABELS[task.itemType].toLowerCase();
  const recipientEmail = resolveVolunteerEmail(volunteerName);
  const introLine =
    actionKind === 'claimed'
      ? `You claimed pickup task ${task.id} in BlanketRun.`
      : `You have been assigned pickup task ${task.id} by the BlanketRun coordinator.`;

  return {
    id: generateId('EML'),
    type: 'volunteer_assigned',
    typeLabel: EMAIL_NOTIFICATION_TYPE_LABELS.volunteer_assigned,
    recipientName: volunteerName,
    recipientEmail,
    subject: `Pickup task ${actionKind}: ${task.id} (${task.quantity} ${itemLabel})`,
    body: [
      `Hello ${volunteerName},`,
      '',
      introLine,
      '',
      `Task ID: ${task.id}`,
      `Donation ID: ${task.donationId} (${task.donorName})`,
      `Items: ${task.quantity} ${itemLabel}`,
      `Pickup address: ${task.pickupLocation}`,
      `Destination shelter: ${task.shelterName}`,
      `Delivery address: ${task.shelterAddress}`,
      `Contact phone on file: ${task.volunteerPhone || 'Not provided'}`,
      '',
      `Please update the task status to "Picked Up" once you collect the supplies, and "Delivered" after handoff at the shelter.`,
      '',
      `— BlanketRun Prototype Coordination Desk`,
      `(Note: Prototype Mode preview only — no email was sent.)`,
    ].join('\n'),
    relatedEntityType: 'pickup_task',
    relatedEntityId: task.id,
    relatedEntityLabel: `${task.id} → ${task.shelterName}`,
    timestamp,
    deliveryStatus: EMAIL_PREVIEW_STATUS,
  };
}

export function buildPickupCompletedEmail(
  task: PickupTask,
  shelter?: Pick<Shelter, 'contactName' | 'contactEmail'>,
  timestamp = task.pickedUpAt || task.updatedAt
): EmailNotificationPreview {
  const itemLabel = ITEM_TYPE_LABELS[task.itemType].toLowerCase();
  const recipientName = shelter?.contactName || task.shelterName;
  const recipientEmail = resolveRecipientEmail(shelter?.contactEmail, task.shelterName);

  return {
    id: generateId('EML'),
    type: 'pickup_completed',
    typeLabel: EMAIL_NOTIFICATION_TYPE_LABELS.pickup_completed,
    recipientName,
    recipientEmail,
    subject: `Supplies picked up (in transit): ${task.id} heading to ${task.shelterName}`,
    body: [
      `Hello ${recipientName},`,
      '',
      `Winter-relief supplies assigned to ${task.shelterName} have been picked up and are now in transit.`,
      '',
      `Task ID: ${task.id}`,
      `Donation ID: ${task.donationId} (${task.donorName})`,
      `Items in transit: ${task.quantity} ${itemLabel}`,
      `Volunteer: ${task.assignedVolunteer || 'Unassigned'} (${task.volunteerPhone || 'No phone listed'})`,
      `Picked up from: ${task.pickupLocation}`,
      `Delivery address: ${task.shelterAddress}`,
      '',
      `We will record another update once delivery is confirmed at your shelter.`,
      '',
      `— BlanketRun Prototype Coordination Desk`,
      `(Note: Prototype Mode preview only — no email was sent.)`,
    ].join('\n'),
    relatedEntityType: 'pickup_task',
    relatedEntityId: task.id,
    relatedEntityLabel: `${task.id} · In transit`,
    timestamp,
    deliveryStatus: EMAIL_PREVIEW_STATUS,
  };
}

export function buildDeliveryCompletedEmail(
  task: PickupTask,
  shelter?: Pick<Shelter, 'contactName' | 'contactEmail'>,
  timestamp = task.deliveredAt || task.updatedAt
): EmailNotificationPreview {
  const itemLabel = ITEM_TYPE_LABELS[task.itemType].toLowerCase();
  const recipientName = shelter?.contactName || task.shelterName;
  const recipientEmail = resolveRecipientEmail(shelter?.contactEmail, task.shelterName);

  return {
    id: generateId('EML'),
    type: 'delivery_completed',
    typeLabel: EMAIL_NOTIFICATION_TYPE_LABELS.delivery_completed,
    recipientName,
    recipientEmail,
    subject: `Delivery confirmed: ${task.quantity} ${itemLabel} arrived at ${task.shelterName} (${task.id})`,
    body: [
      `Hello ${recipientName},`,
      '',
      `Delivery has been marked complete for pickup task ${task.id}.`,
      '',
      `Task ID: ${task.id}`,
      `Donation ID: ${task.donationId} (${task.donorName})`,
      `Items delivered: ${task.quantity} ${itemLabel}`,
      `Delivered to: ${task.shelterName}`,
      `Address: ${task.shelterAddress}`,
      `Delivered by: ${task.assignedVolunteer || 'Volunteer'}`,
      '',
      `Thank you for coordinating winter-relief distribution through BlanketRun.`,
      '',
      `— BlanketRun Prototype Coordination Desk`,
      `(Note: Prototype Mode preview only — no email was sent.)`,
    ].join('\n'),
    relatedEntityType: 'pickup_task',
    relatedEntityId: task.id,
    relatedEntityLabel: `${task.id} · Delivered`,
    timestamp,
    deliveryStatus: EMAIL_PREVIEW_STATUS,
  };
}

export function formatEmailForClipboard(preview: EmailNotificationPreview): string {
  return [
    `To: ${preview.recipientName} <${preview.recipientEmail}>`,
    `Subject: ${preview.subject}`,
    `Related: ${preview.relatedEntityLabel}`,
    `Status: ${preview.deliveryStatus}`,
    '',
    preview.body,
  ].join('\n');
}

export function buildMailtoHref(preview: EmailNotificationPreview): string {
  const recipient = encodeURIComponent(preview.recipientEmail);
  const subject = encodeURIComponent(preview.subject);
  const body = encodeURIComponent(preview.body);
  return `mailto:${recipient}?subject=${subject}&body=${body}`;
}
