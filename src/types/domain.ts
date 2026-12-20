export type UserRole = 'donor' | 'shelter_manager' | 'volunteer' | 'administrator';

/**
 * Roles permitted during self-service public registration.
 * Privileged roles (administrator, shelter_manager) must be assigned by an administrator.
 */
export type SelfRegisterRole = 'donor' | 'volunteer';

export type DataConnectionMode = 'aws' | 'demo';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  assignedShelterId?: string;
  phone?: string;
  emailVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export type NavSection =
  | 'dashboard'
  | 'shelters'
  | 'donations'
  | 'warmth_gap'
  | 'allocation'
  | 'volunteers'
  | 'email_notifications';

export type ItemType = 'blankets' | 'jackets' | 'warm_clothing' | 'sleeping_materials';

export type DonationCondition = 'new' | 'gently_used' | 'refurbished';

export type UrgencyLevel = 'critical' | 'high' | 'moderate' | 'low';

export type PriorityCategory = 'Critical' | 'High' | 'Moderate' | 'Low';

export type DonationStatus = 'available' | 'partially_allocated' | 'allocated';

export type PickupStatus = 'Available' | 'Claimed' | 'Picked Up' | 'Delivered';

export interface WeatherContext {
  district: string;
  overnightLowC: number;
  windChillC: number;
  condition: string;
  humidityPct: number;
  advisory: 'Severe cold' | 'Cold advisory' | 'Frost risk' | 'Seasonable cold';
  sourceLabel: string;
  observedDate: string;
  isSimulated?: boolean;
}

export interface Shelter {
  id: string;
  name: string;
  district: string;
  address: string;
  totalResidents: number;
  residentsRequiringProtection: number;
  usableBlankets: number;
  usableJackets: number;
  requestedBlankets: number;
  requestedJackets: number;
  urgency: UrgencyLevel;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  managerUserId?: string;
  lastUpdated: string;
  notes?: string;
  weather: WeatherContext;
}

export interface Donation {
  id: string;
  donorName: string;
  donorOrganization?: string;
  donorContact: string;
  ownerUserId?: string;
  itemType: ItemType;
  totalQuantity: number;
  availableQuantity: number;
  condition: DonationCondition;
  pickupLocation: string;
  pickupDistrict: string;
  status: DonationStatus;
  registeredDate: string;
  notes?: string;
}

export interface WarmthGapBreakdown {
  unprotectedRatioScore: number;
  unprotectedRatioRaw: number;
  supplyDeficitScore: number;
  supplyDeficitRaw: number;
  urgencyScore: number;
  weatherScore: number;
}

export interface WarmthGapResult {
  shelterId: string;
  shelterName: string;
  district: string;
  score: number;
  priority: PriorityCategory;
  residentsRequiringProtection: number;
  estimatedUnprotectedResidents: number;
  availableUsableSupplies: number;
  blanketShortage: number;
  jacketShortage: number;
  totalShortage: number;
  weather: WeatherContext;
  breakdown: WarmthGapBreakdown;
  explanation: string;
  factors: string[];
}

export type CompatibilityType = 'direct' | 'supplemental';

export interface AllocationRecommendation {
  id: string;
  shelterId: string;
  shelterName: string;
  shelterDistrict: string;
  warmthGapScore: number;
  priority: PriorityCategory;
  shelterUrgency: UrgencyLevel;
  donationId: string;
  donorName: string;
  itemType: ItemType;
  targetNeedType: 'blankets' | 'jackets';
  compatibility: CompatibilityType;
  recommendedQuantity: number;
  donationAvailableBefore: number;
  shelterShortageBefore: number;
  shelterShortageAfter: number;
  isPartial: boolean;
  reason: string;
}

export interface AllocationRecord {
  id: string;
  approvedAt: string;
  approvedBy: string;
  approvedByUserId?: string;
  idempotencyKey?: string;
  shelterId: string;
  shelterName: string;
  donationId: string;
  donorName: string;
  itemType: ItemType;
  targetNeedType: 'blankets' | 'jackets';
  compatibility: CompatibilityType;
  quantity: number;
  warmthGapScoreAtApproval: number;
  reason: string;
  pickupTaskId: string;
}

export interface PickupTask {
  id: string;
  donationId: string;
  itemType: ItemType;
  donorName: string;
  pickupLocation: string;
  shelterId: string;
  shelterName: string;
  shelterAddress: string;
  quantity: number;
  assignedVolunteer: string | null;
  assignedVolunteerId?: string | null;
  volunteerPhone?: string;
  status: PickupStatus;
  version?: number;
  createdAt: string;
  updatedAt: string;
  claimedAt?: string;
  pickedUpAt?: string;
  deliveredAt?: string;
  allocationId?: string;
  notes?: string;
}

export interface ActivityEvent {
  id: string;
  timestamp: string;
  category: 'donation' | 'shelter' | 'allocation' | 'volunteer';
  summary: string;
  detail: string;
  actor: string;
}

export interface AppNotification {
  id: string;
  timestamp: string;
  title: string;
  description: string;
  severity: 'critical' | 'moderate' | 'info' | 'success';
  read: boolean;
  targetSection?: NavSection;
}

export type EmailNotificationType =
  | 'donation_registered'
  | 'allocation_approved'
  | 'volunteer_assigned'
  | 'pickup_completed'
  | 'delivery_completed';

export interface EmailNotificationPreview {
  id: string;
  type: EmailNotificationType;
  typeLabel: string;
  recipientName: string;
  recipientEmail: string;
  subject: string;
  body: string;
  relatedEntityType: 'donation' | 'allocation' | 'pickup_task' | 'shelter';
  relatedEntityId: string;
  relatedEntityLabel: string;
  timestamp: string;
  deliveryStatus: 'Preview only — email not sent';
}

export interface AppState {
  shelters: Shelter[];
  donations: Donation[];
  allocations: AllocationRecord[];
  pickupTasks: PickupTask[];
  activities: ActivityEvent[];
  notifications: AppNotification[];
  emailNotifications?: EmailNotificationPreview[];
  users?: UserProfile[];
  activeRole: UserRole;
  currentVolunteerName: string;
  currentUserId?: string | null;
  lastModified: string;
}

export interface ShelterFormInput {
  name: string;
  district: string;
  address: string;
  totalResidents: number;
  residentsRequiringProtection: number;
  usableBlankets: number;
  usableJackets: number;
  requestedBlankets: number;
  requestedJackets: number;
  urgency: UrgencyLevel;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  notes?: string;
  overnightLowC?: number;
  windChillC?: number;
  weatherCondition?: string;
}

export interface DonationFormInput {
  donorName: string;
  donorOrganization?: string;
  donorContact: string;
  itemType: ItemType;
  totalQuantity: number;
  availableQuantity?: number;
  condition: DonationCondition;
  pickupLocation: string;
  pickupDistrict: string;
  notes?: string;
}

export interface ServiceResult<T = void> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface DailyActivityPoint {
  dateLabel: string;
  donationsUnits: number;
  deliveredUnits: number;
}
