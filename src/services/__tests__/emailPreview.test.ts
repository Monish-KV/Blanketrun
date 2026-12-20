import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createSeedState, DEMO_USERS } from '../../data/seedData';
import { calculateAllWarmthGaps } from '../warmthGapEngine';
import { generateAllocationPlan } from '../allocationEngine';
import { createDonation } from '../donationService';
import { approveAllocation } from '../allocationService';
import {
  assignVolunteerToTask,
  claimPickupTask,
  updatePickupStatus,
} from '../volunteerService';
import {
  buildMailtoHref,
  EMAIL_PREVIEW_STATUS,
  formatEmailForClipboard,
} from '../emailPreviewService';
import { AuthActor } from '../rbac';

const ADMIN_ACTOR: AuthActor = {
  userId: DEMO_USERS.administrator.id,
  role: 'administrator',
  name: DEMO_USERS.administrator.fullName,
};

const DONOR_ACTOR: AuthActor = {
  userId: DEMO_USERS.donor.id,
  role: 'donor',
  name: DEMO_USERS.donor.fullName,
};

const VOLUNTEER_ACTOR: AuthActor = {
  userId: DEMO_USERS.volunteer.id,
  role: 'volunteer',
  name: DEMO_USERS.volunteer.fullName,
};

describe('email notification previews & full prototype workflow', () => {
  it('seeds all five honest email preview scenarios', () => {
    const seed = createSeedState();
    const previews = seed.emailNotifications ?? [];
    const types = new Set(previews.map((p) => p.type));

    assert.ok(types.has('donation_registered'));
    assert.ok(types.has('allocation_approved'));
    assert.ok(types.has('volunteer_assigned'));
    assert.ok(types.has('pickup_completed'));
    assert.ok(types.has('delivery_completed'));

    for (const p of previews) {
      assert.equal(p.deliveryStatus, EMAIL_PREVIEW_STATUS);
      assert.match(p.body, /no email was sent/i);
    }
  });

  it('generates matching in-app notifications and email previews through the full lifecycle', () => {
    let state = createSeedState();
    const initialEmails = state.emailNotifications?.length ?? 0;
    const initialNotifs = state.notifications.length;

    // 1. Register a donation as Donor
    const reg = createDonation(
      state,
      {
        donorName: 'Rajesh Khanna',
        donorOrganization: 'North India Warmth Trust',
        donorContact: 'warmth.trust@example.in',
        itemType: 'blankets',
        totalQuantity: 25,
        condition: 'new',
        pickupLocation: 'Warehouse 2, Noida Sector 18',
        pickupDistrict: 'Central Delhi',
        notes: 'Wrapped for urgent dispatch',
      },
      DONOR_ACTOR.name,
      DONOR_ACTOR
    );
    assert.equal(reg.ok, true);
    state = reg.data!.state;
    const donation = reg.data!.donation;
    assert.equal(state.emailNotifications?.length, initialEmails + 1);
    assert.equal(state.notifications.length, initialNotifs + 1);
    assert.equal(state.emailNotifications![0].type, 'donation_registered');
    assert.equal(state.emailNotifications![0].recipientEmail, 'warmth.trust@example.in');
    assert.equal(state.emailNotifications![0].relatedEntityId, donation.id);
    assert.equal(state.emailNotifications![0].deliveryStatus, EMAIL_PREVIEW_STATUS);

    // 2. Run Warmth Gap + Allocation Engine and approve one recommendation
    const gaps = calculateAllWarmthGaps(state.shelters);
    const plan = generateAllocationPlan(state.shelters, state.donations, gaps);
    const rec = plan.recommendations.find((r) => r.donationId === donation.id);
    assert.ok(rec, 'Expected allocation recommendation for newly registered donation');

    const alloc = approveAllocation(
      state,
      rec,
      Math.min(10, rec.recommendedQuantity),
      ADMIN_ACTOR.name,
      ADMIN_ACTOR
    );
    assert.equal(alloc.ok, true);
    state = alloc.data!.state;
    const taskId = alloc.data!.task.id;
    assert.equal(state.emailNotifications![0].type, 'allocation_approved');
    assert.equal(state.emailNotifications![0].relatedEntityId, alloc.data!.allocation.id);
    assert.match(state.notifications[0].title, /Allocation approved/i);

    // 3. Claim pickup task as Volunteer
    const claim = claimPickupTask(
      state,
      taskId,
      VOLUNTEER_ACTOR.name,
      undefined,
      VOLUNTEER_ACTOR,
      alloc.data!.task.version
    );
    assert.equal(claim.ok, true);
    state = claim.data!.state;
    assert.equal(state.emailNotifications![0].type, 'volunteer_assigned');
    assert.equal(state.emailNotifications![0].relatedEntityId, taskId);
    assert.match(state.notifications[0].title, /Task claimed/i);

    // 4. Update status to Picked Up
    const picked = updatePickupStatus(
      state,
      taskId,
      'Picked Up',
      VOLUNTEER_ACTOR.name,
      VOLUNTEER_ACTOR
    );
    assert.equal(picked.ok, true);
    state = picked.data!.state;
    assert.equal(state.emailNotifications![0].type, 'pickup_completed');
    assert.equal(state.emailNotifications![0].relatedEntityId, taskId);
    assert.match(state.notifications[0].title, /Pickup completed/i);

    // 5. Update status to Delivered
    const delivered = updatePickupStatus(
      state,
      taskId,
      'Delivered',
      VOLUNTEER_ACTOR.name,
      VOLUNTEER_ACTOR
    );
    assert.equal(delivered.ok, true);
    state = delivered.data!.state;
    assert.equal(state.emailNotifications![0].type, 'delivery_completed');
    assert.equal(state.emailNotifications![0].relatedEntityId, taskId);
    assert.match(state.notifications[0].title, /Delivery confirmed/i);

    // 6. Verify admin assignment also creates volunteer_assigned email preview
    const assign = assignVolunteerToTask(
      state,
      'TSK-706',
      'Priya Nair',
      ADMIN_ACTOR.name,
      undefined,
      ADMIN_ACTOR
    );
    assert.equal(assign.ok, true);
    assert.equal(assign.data!.state.emailNotifications![0].type, 'volunteer_assigned');
    assert.equal(
      assign.data!.state.emailNotifications![0].recipientEmail,
      'priya.nair@demo.blanketrun.local'
    );

    // 7. Verify clipboard formatter and mailto URL encoding
    const latest = state.emailNotifications![0];
    const copiedText = formatEmailForClipboard(latest);
    assert.match(copiedText, new RegExp(EMAIL_PREVIEW_STATUS));
    assert.match(copiedText, new RegExp(latest.recipientEmail));

    const mailto = buildMailtoHref(latest);
    assert.ok(mailto.startsWith('mailto:'));
    assert.ok(mailto.includes('?subject='));
    assert.ok(mailto.includes('&body='));
    assert.ok(!mailto.includes(' '));
  });
});
