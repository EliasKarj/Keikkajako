// Domain types for the substitute planner.
// Kept free of database/framework imports so the logic is easy to unit test.

export type AccessMethod = "key_office" | "door_code" | "customer_opens";
export type NotifyPreference = "sms" | "email" | "none";
export type VisitType = "regular" | "one_off" | "move_out" | "windows";
export type VisitStatus =
  | "scheduled"
  | "in_progress"
  | "done"
  | "unassigned"
  | "needs_reschedule";

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface Customer extends GeoPoint {
  id: string;
  name: string;
  district: string;
  access: AccessMethod;
  hasPets: boolean;
  /** Household is allergic to pets: the cleaner must not arrive straight from a pet home. */
  petAllergy: boolean;
  regularCleanerId: string | null;
  notifyPreference: NotifyPreference;
}

export interface Cleaner {
  id: string;
  name: string;
  home: GeoPoint;
  /** ISO weekday numbers 1 = Monday ... 5 = Friday */
  workDays: number[];
  shiftStartMin: number;
  shiftEndMin: number;
}

export interface Visit {
  id: string;
  customerId: string;
  cleanerId: string | null;
  /** YYYY-MM-DD */
  date: string;
  /** Minutes from midnight, e.g. 9:30 = 570 */
  startMin: number;
  durationMin: number;
  /** Price billed to the customer, euros */
  price: number;
  type: VisitType;
  status: VisitStatus;
}

/** How many times a cleaner has visited a customer before: key = `${cleanerId}:${customerId}` */
export type VisitHistory = Record<string, number>;

export interface PlannerConfig {
  /** Road distance is roughly straight-line distance times this factor in a city. */
  roadFactor: number;
  avgSpeedKmh: number;
  /** Parking + walking to the door, minutes */
  arrivalOverheadMin: number;
  /** Mileage allowance paid to the cleaner, €/km */
  mileageEurPerKm: number;
  /** Full labour cost per hour incl. side costs, €/h */
  labourEurPerHour: number;
  /** Max how much later a visit may start than originally agreed */
  maxDelayMin: number;
  /** Kotova's terms: if the customer opens the door, confirm when the cleaner is more than this early/late */
  doorConfirmThresholdMin: number;
  /** Soft penalties expressed in euro-equivalents so the total stays explainable */
  delayPenaltyEurPerMin: number;
  familiarityBonusEur: number;
  regularCleanerBonusEur: number;
  /**
   * A cleaner's day consists of their agreed visits. Extending it (starting earlier or finishing
   * later than planned) needs their consent, and costs this much per extra hour in the score, so
   * cleaners already working at that time are preferred.
   */
  dayExtensionEurPerHour: number;
  /**
   * Waiting between visits is bad for the cleaner and wasted working time. Each hour of extra
   * waiting the visit creates costs this much; filling an existing gap earns the same back.
   */
  idleEurPerHour: number;
}

export const DEFAULT_CONFIG: PlannerConfig = {
  roadFactor: 1.3,
  avgSpeedKmh: 25,
  arrivalOverheadMin: 5,
  mileageEurPerKm: 0.3,
  labourEurPerHour: 25,
  maxDelayMin: 120,
  doorConfirmThresholdMin: 30,
  delayPenaltyEurPerMin: 0.15,
  familiarityBonusEur: 6,
  regularCleanerBonusEur: 10,
  dayExtensionEurPerHour: 6,
  idleEurPerHour: 8,
};

export interface ScoreLine {
  label: string;
  /** Positive = cost, negative = benefit (euro-equivalent) */
  eur: number;
  /**
   * "cost": money the company actually pays (mileage, paid travel time).
   * "weight": a soft preference expressed in euro-equivalents so choices stay comparable
   * (delay, longer day, waiting, familiarity). Not a cost and never shown as one.
   */
  kind: "cost" | "weight";
}

export interface Candidate {
  cleanerId: string;
  newStartMin: number;
  delayMin: number;
  extraKm: number;
  /** Real extra cost in euros: the sum of the "cost" lines */
  extraCostEur: number;
  extraTravelMin: number;
  needsDoorConfirmation: boolean;
  /** The visit falls outside the cleaner's planned day: ask before confirming */
  needsCleanerConsent: boolean;
  dayExtensionMin: number;
  totalCost: number;
  lines: ScoreLine[];
}

export interface Rejection {
  cleanerId: string;
  reason: string;
}

export interface Assignment {
  visitId: string;
  chosen: Candidate;
  /** Other feasible options, best first, for the supervisor to override */
  alternatives: Candidate[];
}

export interface RescheduleProposal {
  visitId: string;
  /** Why no substitute was found for the original day */
  reasons: Rejection[];
  /** Earliest workable slot on a later day, if one was found */
  proposal: { date: string; startMin: number; cleanerId: string } | null;
}

export interface PlanSummary {
  affectedVisits: number;
  revenueAtRisk: number;
  revenueKept: number;
  extraKm: number;
  extraTravelMin: number;
  extraCostEur: number;
  doorConfirmations: number;
  cleanerConsents: number;
  reschedules: number;
}

export interface Plan {
  absentCleanerId: string;
  date: string;
  assignments: Assignment[];
  reschedules: RescheduleProposal[];
  summary: PlanSummary;
}
