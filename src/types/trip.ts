export type TravelModeKey = 'DRIVING' | 'TWO_WHEELER' | 'WALKING' | 'BICYCLING';

export type DaySlot = 'morning' | 'afternoon' | 'evening' | 'stay';

export type StopStatus = 'must_visit' | 'planned' | 'booked' | 'visited' | 'optional';

export type StopKind = 'origin' | 'waypoint' | 'destination' | 'activity';

export type SplitMode = 'equal' | 'exact' | 'percent' | 'shares';

export type ExpenseCategory =
  | 'transport'
  | 'fuel_tolls'
  | 'stay'
  | 'food'
  | 'activities'
  | 'shopping'
  | 'misc';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

/**
 * Persisted minimal stop record (ToS-compliant: stores user label, coordinates,
 * placeId, and user-authored trip metadata only — never cached Place photos/ratings).
 */
export interface TripStop {
  id: string;
  kind: StopKind;
  name: string;
  subtitle?: string;
  placeId?: string;
  location?: LatLngPoint;
  day: number; // 1..totalDays
  slot: DaySlot;
  order: number; // route sequence for origin -> waypoints -> destination
  status: StopStatus;
  estimatedCost: number;
  durationMins?: number;
  bookingRef?: string;
  notes?: string;
}

/**
 * In-memory live Google Places API (New) metadata fetched on demand.
 * Never persisted to localStorage.
 */
export interface LivePhotoItem {
  uri: string;
  attributions: Array<{ displayName: string; uri?: string }>;
}

export interface LivePlaceDetails {
  placeId: string;
  displayName?: string;
  formattedAddress?: string;
  rating?: number;
  userRatingCount?: number;
  priceLevel?: string | number;
  googleMapsURI?: string;
  websiteURI?: string;
  nationalPhoneNumber?: string;
  weekdayDescriptions?: string[];
  primaryTypeDisplayName?: string;
  location?: LatLngPoint;
  photos: LivePhotoItem[];
  fetchedAt: number;
}

export interface Traveller {
  id: string;
  name: string;
  color: string;
  role: 'organizer' | 'member';
  upiOrHandle?: string;
}

export interface ExpenseSplitEntry {
  travellerId: string;
  value: number; // amount (exact), % (percent), or weight (shares); ignored for equal
}

export interface ExpenseReceipt {
  name: string;
  type: string;
  dataUrl: string;
  size: number;
}

export interface Expense {
  id: string;
  title: string;
  category: ExpenseCategory;
  amount: number;
  paidById: string;
  date: string; // YYYY-MM-DD
  day?: number;
  stopId?: string;
  splitMode: SplitMode;
  participants: string[]; // traveller IDs involved in this expense
  splits: ExpenseSplitEntry[];
  notes?: string;
  receipt?: ExpenseReceipt;
  createdAt: string;
}

export interface SettlementRecord {
  id: string;
  fromId: string;
  toId: string;
  amount: number;
  date: string;
  method?: string;
  note?: string;
}

export interface PollItem {
  id: string;
  title: string;
  placeId?: string;
  location?: LatLngPoint;
  subtitle?: string;
  suggestedBy: string;
  suggestedDay?: number;
  upvotes: string[]; // traveller IDs
  downvotes: string[]; // traveller IDs
  promotedToStopId?: string;
  createdAt: string;
}

export interface ChecklistItem {
  id: string;
  label: string;
  category: 'documents' | 'clothing' | 'gear' | 'medical' | 'bookings';
  scope: 'group' | 'personal';
  assignedToId?: string;
  done: boolean;
}

export interface BookingDoc {
  id: string;
  title: string;
  type: 'flight' | 'train' | 'bus' | 'hotel' | 'permit' | 'rental' | 'emergency' | 'other';
  referenceCode: string;
  provider?: string;
  day?: number;
  dateTime?: string;
  link?: string;
  notes?: string;
}

export interface JournalEntry {
  id: string;
  day: number;
  authorId: string;
  title: string;
  body: string;
  pinned?: boolean;
  createdAt: string;
}

export interface ActivityEntry {
  id: string;
  actor: string;
  summary: string;
  createdAt: string;
}

export interface RouteLegSummary {
  fromName: string;
  toName: string;
  distanceMeters: number;
  durationMillis: number;
}

export interface NavigationStep {
  id: string;
  legIndex: number;
  legToName: string;
  instructions: string;
  maneuver?: string;
  distanceMeters: number;
  durationMillis: number;
  startLocation?: LatLngPoint;
  endLocation?: LatLngPoint;
}

export interface Trip {
  id: string;
  name: string;
  description?: string;
  startDate: string; // YYYY-MM-DD
  totalDays: number;
  currency: string;
  totalBudget: number;
  categoryBudgets: Record<ExpenseCategory, number>;
  travelMode: TravelModeKey;
  stops: TripStop[];
  travellers: Traveller[];
  expenses: Expense[];
  settlements: SettlementRecord[];
  polls: PollItem[];
  checklist: ChecklistItem[];
  bookings: BookingDoc[];
  journal: JournalEntry[];
  activity: ActivityEntry[];
  createdAt: string;
  updatedAt: string;
}

export type AppTab = 'route' | 'expenses' | 'crew' | 'vault';

export const CURRENCIES: Array<{ code: string; symbol: string; label: string }> = [
  { code: 'INR', symbol: '₹', label: 'INR — Indian Rupee' },
  { code: 'USD', symbol: '$', label: 'USD — US Dollar' },
  { code: 'EUR', symbol: '€', label: 'EUR — Euro' },
  { code: 'GBP', symbol: '£', label: 'GBP — British Pound' },
  { code: 'JPY', symbol: '¥', label: 'JPY — Japanese Yen' },
  { code: 'AED', symbol: 'د.إ', label: 'AED — UAE Dirham' },
  { code: 'SGD', symbol: 'S$', label: 'SGD — Singapore Dollar' },
  { code: 'THB', symbol: '฿', label: 'THB — Thai Baht' },
  { code: 'AUD', symbol: 'A$', label: 'AUD — Australian Dollar' },
];

export const TRAVELLER_COLORS = [
  '#0F766E',
  '#0369A1',
  '#B45309',
  '#9333EA',
  '#BE123C',
  '#4338CA',
  '#15803D',
  '#C2410C',
  '#0E7490',
  '#6D28D9',
];

export const EXPENSE_CATEGORIES: Array<{ key: ExpenseCategory; label: string }> = [
  { key: 'transport', label: 'Transport & Transit' },
  { key: 'fuel_tolls', label: 'Fuel & Tolls' },
  { key: 'stay', label: 'Stays & Hotels' },
  { key: 'food', label: 'Food & Cafes' },
  { key: 'activities', label: 'Sightseeing & Tickets' },
  { key: 'shopping', label: 'Shopping' },
  { key: 'misc', label: 'Miscellaneous' },
];

export const STOP_STATUS_META: Record<StopStatus, { label: string; tone: string }> = {
  must_visit: { label: 'Must visit', tone: 'text-teal-700' },
  planned: { label: 'Planned', tone: 'text-slate-600' },
  booked: { label: 'Booked', tone: 'text-sky-700' },
  visited: { label: 'Visited', tone: 'text-emerald-700' },
  optional: { label: 'Optional', tone: 'text-amber-700' },
};

export const DAY_SLOTS: Array<{ key: DaySlot; label: string }> = [
  { key: 'morning', label: 'Morning' },
  { key: 'afternoon', label: 'Afternoon' },
  { key: 'evening', label: 'Evening' },
  { key: 'stay', label: 'Night / Stay' },
];
