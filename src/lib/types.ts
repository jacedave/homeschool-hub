export type TabType = "tasks" | "grab" | "calendar" | "rewards" | "meals" | "shopping";
export type TaskCategory = "school" | "chore";
export type RepeatMode = "none" | "daily" | "weekdays" | "custom";

export const DAY_ABBRS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export interface Kid {
  id: string;
  name: string;
  stars: number;
  color: string;
  /** Small profile picture as a data URL. */
  photo?: string;
  /** Parents appear on the board with their own reminders and chores, but never earn stars. */
  kind?: "kid" | "parent";
}

export interface TaskItem {
  id: string;
  title: string;
  /** Who this task belongs to, by ID (empty for chores that are up for grabs). Everything matches on this. */
  assigneeId: string;
  /** The person's name, for display. It follows them if they are renamed. */
  assignee: string;
  /** An up-for-grabs chore: anyone can pick it, which gives it to them and completes it. */
  grab?: boolean;
  /** Who completed it (matters for up-for-grabs chores). */
  completedById?: string;
  /** For reminders: shows on this day (and stays until done). */
  dueDate?: string;
  /** Hidden on shared devices until a parent unlocks. */
  isPrivate?: boolean;
  category: TaskCategory;
  points: number;
  completed: boolean;
  repeat: RepeatMode;
  repeatDays: string[];
  lastCompletedDate?: string;
  imageUrl?: string;
  /** Position in the kid's list: lower numbers come first. Tasks without one come before numbered ones. */
  priority?: number;
  /** Emoji shown for the task and in its celebration when there is no picture. */
  icon?: string;
  /** False when a repeating task is not scheduled for today (hidden from the chart). */
  dueToday: boolean;
}

export interface RewardItem {
  id: string;
  title: string;
  cost: number;
  icon: string;
  imageUrl?: string;
  /** True: kids can pool points together. False: only one kid may fund it at a time. */
  combinable: boolean;
}

/** Unclaimed points a kid has put into a reward's "jar". */
export interface Contribution {
  id: string;
  rewardId: string;
  kidId: string;
  amount: number;
}

export interface MealItem {
  id: string;
  /** "YYYY-MM-DD". Empty for an old weekday-only row, which acts as a weekly default. */
  date: string;
  /** Weekday name, only used by old weekday-only rows. */
  day: string;
  breakfast: string;
  lunch: string;
  dinner: string;
}

export interface ShoppingItem {
  id: string;
  item: string;
  category: string;
  checked: boolean;
  /** The day it was checked off. Checked items are only listed for a week after this. */
  checkedDate?: string;
  /** How many to get. Left empty when it doesn't matter. */
  quantity?: number;
  /** A short note: brand, size, anything to remember. */
  note?: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  start: string;
  end?: string | null;
  location?: string;
  allDay?: boolean;
}

/** A reward the kids have earned, for the parents' tracker. */
export interface Redemption {
  id: string;
  reward: string;
  kids: string;
  details: string;
  cost: number;
  date: string;
  fulfilled: boolean;
  /** The day it was marked as given. Given rewards are only listed for a few days after this. */
  fulfilledDate?: string;
}

export interface SleepSettings {
  enabled: boolean;
  /** 24h "HH:MM" device-local times. */
  sleepAt: string;
  wakeAt: string;
  /** Photo frame: plain dark behind photos that don't fill the screen, instead of a blurred copy. */
  plainFrame?: boolean;
}

export interface WeatherData {
  current_weather?: { temperature: number };
  daily?: {
    time: string[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    weathercode?: number[];
  };
  hourly?: {
    time: string[];
    weathercode: number[];
  };
}

/** A date the family wants a countdown to (a birthday, a trip). Holidays are built in, not stored. */
export interface Countdown {
  id: string;
  name: string;
  /** "YYYY-MM-DD". For yearly dates only the month and day matter. */
  date: string;
  /** Repeats every year, like a birthday. */
  yearly: boolean;
  icon: string;
}

export interface CelebrationData {
  name: string;
  headline: string;
  title: string;
  points?: number;
  icon: string;
  imageUrl?: string;
}

export type Level = "device" | "parent";

/** Everything the app needs to draw the screens, sent by the server in one go. */
export interface HubPayload {
  mode: "live";
  /** "parent" for signed-in parents and for shared screens in parent mode. */
  level: Level;
  /** For a shared screen in parent mode: when that ends. */
  parentUntil: number | null;
  /** True for a signed-in parent (not a shared screen). */
  signedIn: boolean;
  familyName: string;
  today: string;
  timeZone: string;
  kids: Kid[];
  parents: Kid[];
  tasks: TaskItem[];
  rewards: RewardItem[];
  contributions: Contribution[];
  redemptions: Redemption[];
  meals: MealItem[];
  shopping: ShoppingItem[];
  countdowns: Countdown[];
  /** IDs of the photo frame pictures. */
  frame: string[];
}
