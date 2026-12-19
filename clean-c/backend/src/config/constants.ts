export const ROLES = {
  ADMIN: 'ADMIN',
  CUSTOMER: 'CUSTOMER',
  DRIVER: 'DRIVER',
  WASHER: 'WASHER',
} as const;

export type UserRole = (typeof ROLES)[keyof typeof ROLES];

export const SERVICE_TYPES = {
  ONLY_WASH: 'ONLY_WASH',
  ONLY_IRON: 'ONLY_IRON',
  WASH_IRON_COMBO: 'WASH_IRON_COMBO',
  INSTANT_IRON: 'INSTANT_IRON',
} as const;

export type ServiceType = (typeof SERVICE_TYPES)[keyof typeof SERVICE_TYPES];

export const WASHING_METHODS = {
  MACHINE: 'MACHINE',
  HAND: 'HAND',
  NONE: 'NONE',
} as const;

export type WashingMethod = (typeof WASHING_METHODS)[keyof typeof WASHING_METHODS];

export const EMPLOYEE_STATUSES = {
  AVAILABLE: 'AVAILABLE',
  BUSY: 'BUSY',
  OFFLINE: 'OFFLINE',
  ON_BREAK: 'ON_BREAK',
  UNAVAILABLE: 'UNAVAILABLE',
  EMERGENCY: 'EMERGENCY',
} as const;

export type EmployeeStatus = (typeof EMPLOYEE_STATUSES)[keyof typeof EMPLOYEE_STATUSES];

export const ORDER_STATUSES = {
  PAYMENT_PENDING: 'PAYMENT_PENDING',
  CONFIRMED: 'CONFIRMED',
  AWAITING_ASSIGNMENT: 'AWAITING_ASSIGNMENT',
  ASSIGNED: 'ASSIGNED',
  EN_ROUTE: 'EN_ROUTE',
  ARRIVED: 'ARRIVED',
  OTP_VERIFIED: 'OTP_VERIFIED',
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
  ISSUE_REPORTED: 'ISSUE_REPORTED',
  INCOMPLETE: 'INCOMPLETE',
  CUSTOMER_UNAVAILABLE: 'CUSTOMER_UNAVAILABLE',
  CANCELLED: 'CANCELLED',
  REFUND_PENDING: 'REFUND_PENDING',
  REFUNDED: 'REFUNDED',
} as const;

export type OrderStatus = (typeof ORDER_STATUSES)[keyof typeof ORDER_STATUSES];

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PAYMENT_PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['AWAITING_ASSIGNMENT', 'ASSIGNED', 'CANCELLED', 'REFUND_PENDING'],
  AWAITING_ASSIGNMENT: ['ASSIGNED', 'CANCELLED', 'REFUND_PENDING'],
  ASSIGNED: ['EN_ROUTE', 'AWAITING_ASSIGNMENT', 'CANCELLED', 'ISSUE_REPORTED', 'REFUND_PENDING'],
  EN_ROUTE: ['ARRIVED', 'ISSUE_REPORTED', 'CANCELLED', 'REFUND_PENDING'],
  ARRIVED: ['OTP_VERIFIED', 'CUSTOMER_UNAVAILABLE', 'ISSUE_REPORTED', 'INCOMPLETE'],
  OTP_VERIFIED: ['IN_PROGRESS', 'ISSUE_REPORTED', 'INCOMPLETE'],
  IN_PROGRESS: ['COMPLETED', 'ISSUE_REPORTED', 'INCOMPLETE'],
  COMPLETED: ['ISSUE_REPORTED', 'REFUND_PENDING'],
  ISSUE_REPORTED: ['IN_PROGRESS', 'COMPLETED', 'INCOMPLETE', 'REFUND_PENDING', 'CANCELLED'],
  INCOMPLETE: ['ASSIGNED', 'REFUND_PENDING', 'CANCELLED'],
  CUSTOMER_UNAVAILABLE: ['ASSIGNED', 'INCOMPLETE', 'REFUND_PENDING', 'CANCELLED'],
  CANCELLED: ['REFUND_PENDING', 'REFUNDED'],
  REFUND_PENDING: ['REFUNDED'],
  REFUNDED: [],
};

export const CUSTOMER_TIMELINE_MILESTONES = [
  { key: 'CONFIRMED', label: 'Confirmed' },
  { key: 'ASSIGNED', label: 'Pair Assigned' },
  { key: 'EN_ROUTE', label: 'On the Way' },
  { key: 'ARRIVED', label: 'Arrived' },
  { key: 'OTP_VERIFIED', label: 'OTP Verified' },
  { key: 'IN_PROGRESS', label: 'Service Started' },
  { key: 'COMPLETED', label: 'Service Completed' },
] as const;

export interface PricingConfig {
  comboMultiplier: number;
  extraWashPriceInr: number;
  extraIronPriceInr: number;
  bookingFeeWaiveThreshold: number;
  bookingFeeTiers: Array<{ maxMinutes: number; feeInr: number }>;
  /**
   * Owner-approved on 2026-12-02: ₹150 booking fee applies above 30 minutes.
   * Kept configurable; see DEPLOYMENT.md §4.
   */
  etaAbove30FeeInr: number | null;
  handWashEnabled: boolean;
  extraGarmentComboDiscount: boolean;
  /**
   * Unresolved. Do not treat 0 as an approved surcharge: no distance surcharge is
   * applied today. See DEPLOYMENT.md §4.
   */
  distanceSurchargePerKm: number | null;
  complaintWindowHours: number;
  refundWindowHours: number;
  /**
   * Unresolved. The value is currently inert; refund service never auto-applies a
   * compensation percentage. See DEPLOYMENT.md §4.
   */
  lostClothesCompensationPolicy: 'ADMIN_REVIEW' | 'CLOTH_VALUE_100_PERCENT';
  instantIronReservationMinutes: number;
  instantIronCooldownMinutes: number;
}

export const DEFAULT_PRICING_CONFIG: PricingConfig = {
  comboMultiplier: 0.8,
  extraWashPriceInr: 18,
  extraIronPriceInr: 18,
  bookingFeeWaiveThreshold: 20, // > 20 clothes waives booking fee
  bookingFeeTiers: [
    { maxMinutes: 10, feeInr: 40 },
    { maxMinutes: 20, feeInr: 80 },
    { maxMinutes: 30, feeInr: 120 },
  ],
  etaAbove30FeeInr: 150,
  handWashEnabled: false, // Pending exact per-garment hand-wash rates
  extraGarmentComboDiscount: false,
  distanceSurchargePerKm: null,
  complaintWindowHours: 6,
  refundWindowHours: 24,
  lostClothesCompensationPolicy: 'ADMIN_REVIEW',
  instantIronReservationMinutes: 7,
  instantIronCooldownMinutes: 10,
};

/**
 * The 6-hour complaint window and 24-hour refund window are both documented but
 * have not been reconciled. Refund initiation is not currently window-enforced.
 */
export const POLICY_WINDOW_RECONCILIATION = 'PENDING_OWNER_APPROVAL' as const;

/**
 * Canonical list of business decisions that remain unapproved. Admin surfaces
 * should render these as pending rather than as settled values.
 */
export const UNRESOLVED_OWNER_DECISIONS = [
  { id: 'hand_wash_prices', reference: 'DEPLOYMENT.md#4' },
  { id: 'extra_garment_combo_discount', reference: 'DEPLOYMENT.md#4' },
  { id: 'distance_surcharge', reference: 'DEPLOYMENT.md#4' },
  { id: 'service_area_boundaries', reference: 'DEPLOYMENT.md#4' },
  { id: 'complaint_refund_window_reconciliation', reference: 'DEPLOYMENT.md#4' },
  { id: 'lost_clothes_compensation', reference: 'DEPLOYMENT.md#4' },
  { id: 'employee_emergency_workflow', reference: 'DEPLOYMENT.md#4' },
  { id: 'pair_daily_capacity_semantics', reference: 'DEPLOYMENT.md#4' },
  { id: 'refund_window_enforcement', reference: 'DEPLOYMENT.md#4' },
] as const;
