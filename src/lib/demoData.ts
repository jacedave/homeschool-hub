import { Contribution, Countdown, Kid, MealItem, RewardItem, ShoppingItem, TaskItem } from "./types";

export const DEMO_KIDS: Kid[] = [
  { id: "k1", name: "Alex", stars: 14, color: "blue" },
  { id: "k2", name: "Sam", stars: 11, color: "emerald" },
  { id: "k3", name: "Jordan", stars: 9, color: "amber" },
  { id: "k4", name: "Taylor", stars: 7, color: "purple" },
];

const KID_IDS: Record<string, string> = { Alex: "k1", Sam: "k2", Jordan: "k3", Taylor: "k4" };

const t = (
  id: string,
  title: string,
  assignee: string,
  category: TaskItem["category"],
  points: number,
  repeat: TaskItem["repeat"] = "daily"
): TaskItem => ({
  id,
  title,
  assigneeId: KID_IDS[assignee],
  assignee,
  category,
  points,
  completed: false,
  repeat,
  repeatDays: [],
  dueToday: true,
});

export const DEMO_PARENTS: Kid[] = [
  { id: "p1", name: "Mom", stars: 0, color: "pink", kind: "parent" },
  { id: "p2", name: "Dad", stars: 0, color: "purple", kind: "parent" },
];

export const DEMO_PHOTOS = [
  "https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=1600&q=80",
  "https://images.unsplash.com/photo-1469474968028-56623f02e42e?w=1600&q=80",
  "https://images.unsplash.com/photo-1447752875215-b2761acb3c5d?w=1600&q=80",
];

const extra = (id: string, title: string, assigneeId: string, extras: Partial<TaskItem>): TaskItem => ({
  id,
  title,
  assigneeId,
  assignee: assigneeId === "p1" ? "Mom" : assigneeId === "p2" ? "Dad" : "",
  category: "chore",
  points: 0,
  completed: false,
  repeat: "none",
  repeatDays: [],
  dueToday: true,
  ...extras,
});

export const DEMO_TASKS: TaskItem[] = [
  t("t1", "Math Lesson", "Alex", "school", 2, "weekdays"),
  t("t2", "Reading (20 mins)", "Alex", "school", 1),
  t("t3", "Make Bed & Tidy Room", "Alex", "chore", 1),
  t("t4", "Phonics & Spelling", "Sam", "school", 2, "weekdays"),
  t("t5", "Feed Backyard Chickens", "Sam", "chore", 2),
  t("t6", "Science Experiment", "Jordan", "school", 2, "none"),
  t("t7", "Clear Dinner Dishes", "Jordan", "chore", 1),
  t("t8", "Colors & Numbers", "Taylor", "school", 1, "weekdays"),
  t("t9", "Put Toys in Bin", "Taylor", "chore", 1),
  extra("g1", "Wash the car", "", { grab: true, points: 5, icon: "🚗" }),
  extra("g2", "Pull the weeds", "", { grab: true, points: 3, icon: "🌿" }),
  extra("g3", "Tidy the playroom", "", { grab: true, points: 2, icon: "🧸", repeat: "daily" }),
  extra("r1", "Call the dentist", "p1", { icon: "🦷" }),
  extra("r2", "Take the trash out", "p2", { repeat: "weekdays", icon: "🗑️" }),
];

export const DEMO_REWARDS: RewardItem[] = [
  { id: "r1", title: "30 Mins Screen Time", cost: 10, icon: "🎮", combinable: false },
  { id: "r2", title: "Ice Cream Sundae Night", cost: 20, icon: "🍨", combinable: true },
  { id: "r3", title: "Pick Friday Family Movie", cost: 25, icon: "🍿", combinable: false },
  { id: "r4", title: "Stay Up 30 Mins Late", cost: 15, icon: "🌙", combinable: false },
  { id: "r5", title: "Special Trip with Dad", cost: 40, icon: "🥏", combinable: true },
];

export const DEMO_CONTRIBUTIONS: Contribution[] = [
  { id: "c1", rewardId: "r5", kidId: "k1", amount: 6 },
  { id: "c2", rewardId: "r5", kidId: "k3", amount: 4 },
  { id: "c3", rewardId: "r3", kidId: "k1", amount: 8 },
  { id: "c4", rewardId: "r3", kidId: "k2", amount: 3 },
];

export const DEMO_MEALS: MealItem[] = [
  { id: "m1", date: "", day: "Monday", breakfast: "Oatmeal & Berries", lunch: "Turkey Wraps", dinner: "Taco Night" },
  { id: "m2", date: "", day: "Tuesday", breakfast: "Scrambled Eggs", lunch: "Quesadillas", dinner: "Baked Ziti & Salad" },
  { id: "m3", date: "", day: "Wednesday", breakfast: "Fresh Milled Pancakes", lunch: "Leftovers", dinner: "Slow Cooker Roast" },
  { id: "m4", date: "", day: "Thursday", breakfast: "Yogurt & Granola", lunch: "Grilled Cheese", dinner: "Teriyaki Chicken Bowls" },
  { id: "m5", date: "", day: "Friday", breakfast: "Bagels & Cream Cheese", lunch: "Picnic at the Park", dinner: "Homemade Pizza Night" },
  { id: "m6", date: "", day: "Saturday", breakfast: "Waffles & Bacon", lunch: "Sandwiches", dinner: "Burgers on the Grill" },
  { id: "m7", date: "", day: "Sunday", breakfast: "Cinnamon Rolls", lunch: "Sunday Roast", dinner: "Soup & Fresh Bread" },
];

export const DEMO_SHOPPING: ShoppingItem[] = [
  { id: "s1", item: "Whole Wheat Berries", category: "Pantry", checked: false },
  { id: "s2", item: "Raw Milk & Heavy Cream", category: "Dairy", checked: false },
  { id: "s3", item: "Apples & Bananas", category: "Produce", checked: false },
  { id: "s4", item: "Mozzarella Cheese", category: "Dairy", checked: true },
];

export const DEMO_COUNTDOWNS: Countdown[] = [
  { id: "cd1", name: "Alex's Birthday", date: "2016-12-14", yearly: true, icon: "🎂" },
  { id: "cd2", name: "Beach Trip", date: "2027-06-20", yearly: false, icon: "🏖️" },
];
