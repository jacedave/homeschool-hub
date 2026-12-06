"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  CheckCircle2,
  Calendar as CalendarIcon,
  Utensils,
  Trophy,
  ShoppingCart,
  Image as ImageIcon,
  Plus,
  Lock,
  Unlock,
  CloudSun,
  Settings,
  HandHelping,
  ShieldCheck,
  LogIn,
} from "lucide-react";
import Celebration from "@/components/Celebration";
import TasksTab from "@/components/TasksTab";
import RewardsTab from "@/components/RewardsTab";
import GrabTab from "@/components/GrabTab";
import Welcome from "@/components/Welcome";
import { PhotoFrame, SleepScreen } from "@/components/Screensaver";
import SettingsModal from "@/components/SettingsModal";
import KidsManager from "@/components/KidsManager";
import { CalendarTab, ShoppingTab, shoppingCategories } from "@/components/OtherTabs";
import MealsTab from "@/components/MealsTab";
import CountdownModal, { NewCountdown } from "@/components/CountdownModal";
import ShoppingModal, { ShoppingDetails } from "@/components/ShoppingModal";
import { MealEditor, MealPlanner, MealDay } from "@/components/MealModals";
import { GRAB, NewReward, NewTask, ParentPinModal, RewardModal, TaskModal } from "@/components/Modals";
import {
  DEMO_CONTRIBUTIONS,
  DEMO_COUNTDOWNS,
  DEMO_KIDS,
  DEMO_MEALS,
  DEMO_PARENTS,
  DEMO_PHOTOS,
  DEMO_REWARDS,
  DEMO_SHOPPING,
  DEMO_TASKS,
} from "@/lib/demoData";
import { mealFor } from "@/lib/dates";
import { buildCountdowns } from "@/lib/holidays";
import { inSleepWindow, nextPriority, planTaskMove, poolTotal, remainingCost, todayIn, validateDeposit, type TaskPlacement } from "@/lib/rules";
import { playVictorySound } from "@/lib/sound";
import type {
  CalendarEvent,
  CelebrationData,
  Contribution,
  Countdown,
  HubPayload,
  Kid,
  Level,
  MealItem,
  Redemption,
  RewardItem,
  SleepSettings,
  ShoppingItem,
  TabType,
  TaskItem,
  WeatherData,
} from "@/lib/types";

const NAV_TABS: { id: TabType; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "tasks", label: "Today", icon: CheckCircle2 },
  { id: "grab", label: "Up for grabs", icon: HandHelping },
  { id: "calendar", label: "Calendar", icon: CalendarIcon },
  { id: "rewards", label: "Rewards", icon: Trophy },
  { id: "meals", label: "Meals", icon: Utensils },
  { id: "shopping", label: "Groceries", icon: ShoppingCart },
];

/** loading: checking who this is. signedOut: show the welcome screen. live: a family's real data. demo: sample data. */
type Status = "loading" | "signedOut" | "live" | "demo";

const localDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Puts an item back where it was in a list (used to undo a removal). */
const reinsert = <T,>(list: T[], item: T, index: number) => {
  const next = [...list];
  next.splice(Math.min(index, next.length), 0, item);
  return next;
};

export default function FamilyWallPlanner() {
  const [status, setStatus] = useState<Status>("loading");
  const isLiveMode = status === "live";
  const statusRef = useRef<Status>("loading");
  statusRef.current = status;

  const [activeTab, setActiveTab] = useState<TabType>("tasks");
  const [level, setLevel] = useState<Level>("device");
  const [serverParentUntil, setServerParentUntil] = useState<number | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [familyName, setFamilyName] = useState("");
  const [pendingParent, setPendingParent] = useState<(() => void) | null>(null);

  const [taskModal, setTaskModal] = useState<{ defaultTarget?: string } | null>(null);
  const [showAddReward, setShowAddReward] = useState(false);
  const [editTask, setEditTask] = useState<TaskItem | null>(null);
  const [editReward, setEditReward] = useState<RewardItem | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showKids, setShowKids] = useState(false);
  const [countdownModal, setCountdownModal] = useState<{ countdown?: Countdown } | null>(null);
  const [editShopping, setEditShopping] = useState<ShoppingItem | null>(null);
  const [editMealDate, setEditMealDate] = useState<string | null>(null);
  const [planMonth, setPlanMonth] = useState<string | null>(null);

  const [timeZone, setTimeZone] = useState("");
  const [sleep, setSleep] = useState<SleepSettings>({ enabled: false, sleepAt: "21:00", wakeAt: "06:30" });
  const [awakeUntil, setAwakeUntil] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [kids, setKids] = useState<Kid[]>([]);
  const [parents, setParents] = useState<Kid[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [rewards, setRewards] = useState<RewardItem[]>([]);
  const [contributions, setContributions] = useState<Contribution[]>([]);
  const [redemptions, setRedemptions] = useState<Redemption[]>([]);
  const [countdowns, setCountdowns] = useState<Countdown[]>([]);
  const [meals, setMeals] = useState<MealItem[]>([]);
  const [shopping, setShopping] = useState<ShoppingItem[]>([]);
  const [frame, setFrame] = useState<string[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [newShoppingItem, setNewShoppingItem] = useState("");

  const [celebration, setCelebration] = useState<CelebrationData | null>(null);
  const [notice, setNotice] = useState("");
  const [loadError, setLoadError] = useState("");

  const [screensaverActive, setScreensaverActive] = useState(false);
  const [shield, setShield] = useState(false);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [currentTime, setCurrentTime] = useState("");
  const [currentDate, setCurrentDate] = useState("");
  const [today, setToday] = useState("");

  // Optimistic-update bookkeeping: screens change instantly, saves run in order in the background.
  const seqRef = useRef(0); // bumps on every local change
  const pendingRef = useRef(0); // saves still in flight
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const idMapRef = useRef<Record<string, string>>({}); // temporary id -> real id
  const resolveId = (id: string) => idMapRef.current[id] ?? id;

  const people = [...kids, ...parents];

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(""), 8000);
  }, []);

  /** A cleared slate for when there's no family data to show. */
  const clearData = useCallback(() => {
    setKids([]);
    setParents([]);
    setTasks([]);
    setRewards([]);
    setContributions([]);
    setRedemptions([]);
    setCountdowns([]);
    setMeals([]);
    setShopping([]);
    setFrame([]);
    setEvents([]);
    setWeather(null);
    setLevel("device");
    setServerParentUntil(null);
    setSignedIn(false);
  }, []);

  const enterDemo = () => {
    setKids(DEMO_KIDS);
    setParents(DEMO_PARENTS);
    setTasks(DEMO_TASKS);
    setRewards(DEMO_REWARDS);
    setContributions(DEMO_CONTRIBUTIONS);
    setRedemptions([]);
    setCountdowns(DEMO_COUNTDOWNS);
    setMeals(DEMO_MEALS);
    setShopping(DEMO_SHOPPING);
    setFrame([]);
    setEvents([
      { id: "d1", title: "Homeschool Co-op", start: new Date().toISOString(), allDay: false },
      { id: "d2", title: "Music Practice", start: new Date(Date.now() + 86400000).toISOString(), allDay: false },
    ]);
    setWeather(null);
    setTimeZone("");
    setStatus("demo");
  };

  /** Sends a change to the server. Throws with the server's message on failure. */
  const hubPost = useCallback(
    async (body: Record<string, unknown>) => {
      const res = await fetch("/api/hub", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401 && data.reason === "signed-out") setStatus("signedOut");
        throw new Error(data.error || "Something went wrong.");
      }
      return data as { id?: string; claimed?: boolean; contributionId?: string; redemptionId?: string; created?: Record<string, string> };
    },
    []
  );

  const fetchAllData = useCallback(async () => {
    const startSeq = seqRef.current;
    try {
      const [hubRes, extRes] = await Promise.all([fetch("/api/hub"), fetch("/api/external")]);

      if (hubRes.ok) {
        const hub = (await hubRes.json()) as HubPayload;
        setStatus((s) => (s === "demo" ? s : "live"));
        setTimeZone(hub.timeZone);
        setFamilyName(hub.familyName);
        setLevel(hub.level);
        setServerParentUntil(hub.parentUntil);
        setSignedIn(hub.signedIn);
        // Don't let a refresh that started before (or during) a local change overwrite it with stale data.
        if (seqRef.current === startSeq && pendingRef.current === 0) {
          setKids(hub.kids);
          setParents(hub.parents);
          setTasks(hub.tasks);
          setRewards(hub.rewards);
          setContributions(hub.contributions);
          setRedemptions(hub.redemptions);
          setMeals(hub.meals);
          setShopping(hub.shopping);
          setCountdowns(hub.countdowns);
          setFrame(hub.frame);
        }
      } else if (hubRes.status === 401) {
        if (statusRef.current !== "demo") {
          clearData();
          setStatus("signedOut");
        }
      } else if (statusRef.current === "loading") {
        // The server answered, but with an error (for example the database isn't reachable). Say so instead of spinning forever.
        setLoadError("The server couldn't load your hub. Check the database settings, then try again.");
      }

      if (extRes.ok && hubRes.ok) {
        const ext = await extRes.json();
        setWeather(ext.weather ?? null);
        setEvents(ext.events ?? []);
      }
    } catch (err) {
      console.error("Sync error:", err);
      if (statusRef.current === "loading") setLoadError("Couldn't reach the server. Check your connection, then try again.");
    }
  }, [clearData]);

  // Opened from the iPad home screen? Then there is no browser toolbar, so drop the extra bottom spacing.
  useEffect(() => {
    const standalone =
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true ||
      window.matchMedia("(display-mode: standalone)").matches;
    document.documentElement.classList.toggle("standalone", standalone);
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("family_hub_sleep");
      if (saved) setSleep(JSON.parse(saved));
    } catch {
      // ignore corrupt or unavailable storage
    }
    fetchAllData();
    const syncTimer = setInterval(() => {
      if (statusRef.current === "live") fetchAllData();
    }, 60000);
    return () => clearInterval(syncTimer);
  }, [fetchAllData]);

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      const tz = timeZone ? { timeZone } : {};
      setCurrentTime(now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", ...tz }));
      setCurrentDate(now.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", ...tz }));
      setToday(timeZone ? todayIn(timeZone, now).date : localDate());
      setNowMs(now.getTime());
    };
    updateClock();
    const t = setInterval(updateClock, 10000);
    return () => clearInterval(t);
  }, [timeZone]);

  // When the day rolls over on the device, re-sync so repeating tasks reset right away.
  const lastDayRef = useRef("");
  useEffect(() => {
    if (!today) return;
    if (lastDayRef.current && lastDayRef.current !== today) {
      if (isLiveMode) fetchAllData();
      else if (status === "demo") setTasks((prev) => prev.map((t) => (t.repeat !== "none" ? { ...t, completed: false } : t)));
    }
    lastDayRef.current = today;
  }, [today, isLiveMode, status, fetchAllData]);

  const screensaverRef = useRef(false);
  useEffect(() => {
    screensaverRef.current = screensaverActive;
  }, [screensaverActive]);

  /**
   * Restarts the idle countdown. It deliberately does NOT close the photo screen: that screen closes itself
   * when it is tapped. (Closing it as soon as a finger touched down let the tap land on whatever was underneath.)
   */
  const resetIdleTimer = useCallback(() => {
    if (screensaverRef.current) return;
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = setTimeout(() => setScreensaverActive(true), 180000);
  }, []);

  /** For a moment after the photo or sleep screen closes, swallow taps so nothing underneath is pressed by accident. */
  const startShield = useCallback(() => {
    setShield(true);
    window.setTimeout(() => setShield(false), 700);
  }, []);

  const closeScreensaver = useCallback(() => {
    screensaverRef.current = false;
    setScreensaverActive(false);
    startShield();
    resetIdleTimer();
  }, [resetIdleTimer, startShield]);

  useEffect(() => {
    resetIdleTimer();
    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    };
  }, [resetIdleTimer]);

  /* ---------------- Parent mode ---------------- */

  // In demo mode there is nothing to protect, so everything stays open.
  const parentMode = !isLiveMode || level === "parent";

  /** Runs `fn` now if a parent is unlocked, otherwise asks for the family PIN first. */
  const requireParent = (fn: () => void) => {
    if (parentMode) return fn();
    setPendingParent(() => fn);
  };

  /** Checks the PIN with the server. Returns null when it's right, or a message to show. */
  const unlockWithPin = async (pin: string): Promise<string | null> => {
    try {
      const res = await fetch("/api/parent/unlock", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return data.error || "That PIN isn't right.";
      setLevel("parent");
      setServerParentUntil(typeof data.parentUntil === "number" ? data.parentUntil : null);
      const fn = pendingParent;
      setPendingParent(null);
      fetchAllData(); // picks up anything only parents can see
      fn?.();
      return null;
    } catch {
      return "Couldn't reach the server. Try again.";
    }
  };

  const lockParent = useCallback(async () => {
    setLevel("device");
    setServerParentUntil(null);
    await fetch("/api/parent/lock", { method: "POST" }).catch(() => {});
    fetchAllData();
  }, [fetchAllData]);

  // Parent mode on a shared screen ends by itself; the server notices on the next refresh, and this keeps the screen in step.
  useEffect(() => {
    if (isLiveMode && level === "parent" && !signedIn && serverParentUntil && nowMs > serverParentUntil) {
      setLevel("device");
      setServerParentUntil(null);
      fetchAllData();
    }
  }, [nowMs, isLiveMode, level, signedIn, serverParentUntil, fetchAllData]);

  // Lock again whenever the photo frame or sleep screen takes over.
  useEffect(() => {
    if (screensaverActive && isLiveMode && level === "parent" && !signedIn) lockParent();
  }, [screensaverActive, isLiveMode, level, signedIn, lockParent]);

  const signOut = async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    setShowSettings(false);
    clearData();
    setStatus("signedOut");
  };

  const closeCelebration = useCallback(() => setCelebration(null), []);
  const celebrate = (data: CelebrationData) => {
    playVictorySound();
    setCelebration(data);
  };

  /**
   * Queues a background save. Saves run one at a time, in the order tapped, so quick taps can't
   * overwrite each other. If one fails, `revert` undoes just that change and an error is shown.
   */
  const save = <T,>(remote: () => Promise<T>, opts: { revert: () => void; error: string; onDone?: (r: T) => void }) => {
    seqRef.current++;
    pendingRef.current++;
    queueRef.current = queueRef.current.then(async () => {
      try {
        // Run the save first. (Writing `opts.onDone?.(await remote())` would skip the save whenever
        // onDone is missing, because optional calls don't evaluate their arguments.)
        const result = await remote();
        opts.onDone?.(result);
      } catch (e) {
        console.error("Save failed:", opts.error, e);
        opts.revert();
        showNotice(`${opts.error} ${e instanceof Error && e.message ? e.message : ""}`.trim());
      } finally {
        pendingRef.current--;
        if (pendingRef.current === 0 && statusRef.current === "live") fetchAllData(); // quietly swap temporary ids for real ones
      }
    });
  };

  /* ---------------- Tasks ---------------- */

  const toggleTask = (task: TaskItem) => {
    const completed = !task.completed;
    // For an up-for-grabs chore, the person who did it is the one who gets (or loses) the stars.
    const personId = task.grab ? task.completedById ?? "" : task.assigneeId;
    const person = people.find((p) => p.id === personId);
    const earns = person?.kind === "parent" || !person ? 0 : task.points;
    const delta = completed ? earns : -earns;
    const date = today || localDate();
    const prevDate = task.lastCompletedDate;
    const prevBy = task.completedById;

    setTasks((p) =>
      p.map((t) => (t.id === task.id ? { ...t, completed, completedById: completed ? personId || undefined : undefined, lastCompletedDate: completed ? date : undefined } : t))
    );
    if (earns) setKids((p) => p.map((k) => (k.id === personId ? { ...k, stars: k.stars + delta } : k)));

    if (completed && person?.kind !== "parent") {
      celebrate({ name: task.assignee, headline: "Awesome job!", title: task.title, points: task.points, icon: task.icon || "⭐", imageUrl: task.imageUrl });
    }
    if (!isLiveMode) return;

    save(() => hubPost({ action: "completeTask", taskId: resolveId(task.id), completed }), {
      error: "Couldn't save that change.",
      revert: () => {
        setTasks((p) => p.map((t) => (t.id === task.id ? { ...t, completed: !completed, completedById: prevBy, lastCompletedDate: prevDate } : t)));
        if (earns) setKids((p) => p.map((k) => (k.id === personId ? { ...k, stars: k.stars - delta } : k)));
        if (completed) setCelebration(null);
      },
    });
  };

  /** Someone picks an up-for-grabs chore: it's theirs and it's done. */
  const claimChore = (task: TaskItem, personId: string) => {
    const person = people.find((p) => p.id === personId);
    if (!person || task.completed) return;
    const earns = person.kind === "kid" ? task.points : 0;
    const date = today || localDate();
    setTasks((p) => p.map((t) => (t.id === task.id ? { ...t, completed: true, completedById: personId, lastCompletedDate: date } : t)));
    if (earns) setKids((p) => p.map((k) => (k.id === personId ? { ...k, stars: k.stars + earns } : k)));
    celebrate({ name: person.name, headline: "Great job!", title: task.title, points: earns || undefined, icon: task.icon || "⭐", imageUrl: task.imageUrl });
    if (!isLiveMode) return;

    save(() => hubPost({ action: "claimChore", taskId: resolveId(task.id), kidId: resolveId(personId) }), {
      error: "Couldn't save that chore.",
      revert: () => {
        setTasks((p) => p.map((t) => (t.id === task.id ? task : t)));
        if (earns) setKids((p) => p.map((k) => (k.id === personId ? { ...k, stars: k.stars - earns } : k)));
        setCelebration(null);
      },
    });
  };

  /** Moves a task within a person's list or to another kid. Press-and-hold a task to use it. */
  const placeTask = (task: TaskItem, toKidId: string, where: TaskPlacement) => {
    const moves = planTaskMove(tasks, task.id, toKidId, where);
    if (!moves.length) return;
    const byId = new Map(moves.map((m) => [m.id, m]));
    const before = new Map(tasks.filter((t) => byId.has(t.id)).map((t) => [t.id, { priority: t.priority, assigneeId: t.assigneeId, assignee: t.assignee }]));
    const toName = people.find((k) => k.id === toKidId)?.name ?? "";

    setTasks((p) =>
      p.map((t) => {
        const m = byId.get(t.id);
        if (!m) return t;
        return { ...t, priority: m.priority, ...(m.assigneeId ? { assigneeId: m.assigneeId, assignee: toName } : {}) };
      })
    );
    if (toKidId !== task.assigneeId) showNotice(`${task.title} moved to ${toName}.`);
    if (!isLiveMode) return;

    save(
      () => hubPost({ action: "reorderTasks", items: moves.map((m) => ({ id: resolveId(m.id), priority: m.priority, ...(m.assigneeId ? { memberId: resolveId(m.assigneeId) } : {}) })) }),
      {
        error: "Couldn't move that task.",
        revert: () => setTasks((p) => p.map((t) => (before.has(t.id) ? { ...t, ...before.get(t.id)! } : t))),
      }
    );
  };

  /** Adds the task for each chosen person (one copy each), or once for "up for grabs". */
  const handleAddTask = (t: NewTask, targets: string[]) => {
    setTaskModal(null);
    targets.forEach((target, i) => addTaskFor(t, target === GRAB ? null : people.find((p) => p.id === target) ?? null, i));
    const names = targets.map((x) => (x === GRAB ? "everyone" : people.find((p) => p.id === x)?.name ?? "")).filter(Boolean);
    if (targets.length > 1) showNotice(`Added "${t.title}" for ${names.join(", ")}.`);
  };

  const addTaskFor = (t: NewTask, person: Kid | null, copyIndex: number) => {
    const tempId = (isLiveMode ? "tmp-" : "demo-") + Date.now() + "-" + copyIndex;
    const ownerId = person?.id ?? "";
    // New tasks go to the bottom of that person's list, both now and after the next sync.
    const priority = nextPriority(tasks, ownerId);
    const earns = !person || person.kind === "kid";
    setTasks((p) => [
      ...p,
      {
        id: tempId,
        title: t.title,
        assigneeId: ownerId,
        assignee: person?.name ?? "",
        grab: person ? undefined : true,
        category: t.category,
        points: earns ? t.points : 0,
        completed: false,
        repeat: t.repeat,
        repeatDays: t.repeatDays,
        imageUrl: t.imageUrl,
        icon: t.icon,
        dueDate: t.dueDate,
        isPrivate: person?.kind === "parent" ? t.isPrivate : undefined,
        dueToday: !(t.dueDate && t.dueDate > (today || localDate())),
        priority,
      },
    ]);
    if (!isLiveMode) return;

    save(
      () =>
        hubPost({
          action: "createTask",
          title: t.title,
          memberId: person ? resolveId(person.id) : undefined,
          grab: !person,
          category: t.category,
          points: t.points,
          repeat: t.repeat,
          repeatDays: t.repeatDays,
          icon: t.icon,
          imageUrl: t.imageUrl,
          dueDate: t.dueDate,
          isPrivate: t.isPrivate,
          priority,
        }),
      {
        error: "Couldn't add the task.",
        onDone: (r) => r.id && (idMapRef.current[tempId] = r.id),
        revert: () => setTasks((p) => p.filter((x) => x.id !== tempId)),
      }
    );
  };

  const handleEditTask = (task: TaskItem, t: NewTask, imageChanged: boolean, target: string) => {
    setEditTask(null);
    const grab = target === GRAB;
    const person = grab ? null : people.find((p) => p.id === target) ?? null;
    const ownerId = person?.id ?? "";
    const ownerChanged = ownerId !== task.assigneeId;
    // Giving a task to someone else puts it at the bottom of their list.
    const priority = ownerChanged ? nextPriority(tasks, ownerId) : task.priority;
    const earns = !person || person.kind === "kid";
    setTasks((p) =>
      p.map((x) =>
        x.id === task.id
          ? {
              ...x,
              title: t.title,
              assigneeId: ownerId,
              assignee: person?.name ?? "",
              grab: grab || undefined,
              category: t.category,
              points: earns ? t.points : 0,
              repeat: t.repeat,
              repeatDays: t.repeatDays,
              icon: t.icon,
              imageUrl: imageChanged ? t.imageUrl : x.imageUrl,
              dueDate: t.dueDate,
              isPrivate: person?.kind === "parent" ? t.isPrivate : undefined,
              priority,
            }
          : x
      )
    );
    if (!isLiveMode) return;

    save(
      () =>
        hubPost({
          action: "updateTask",
          id: resolveId(task.id),
          title: t.title,
          grab,
          memberId: person ? resolveId(person.id) : null,
          category: t.category,
          points: t.points,
          repeat: t.repeat,
          repeatDays: t.repeatDays,
          icon: t.icon ?? null,
          dueDate: t.dueDate ?? null,
          isPrivate: t.isPrivate ?? false,
          ...(ownerChanged ? { priority } : {}),
          ...(imageChanged ? { imageUrl: t.imageUrl ?? null } : {}),
        }),
      { error: "Couldn't save the task.", revert: () => setTasks((p) => p.map((x) => (x.id === task.id ? task : x))) }
    );
  };

  const handleDeleteTask = (task: TaskItem) => {
    setEditTask(null);
    const index = tasks.findIndex((x) => x.id === task.id);
    setTasks((p) => p.filter((x) => x.id !== task.id));
    if (!isLiveMode) return;
    save(() => hubPost({ action: "deleteTask", id: resolveId(task.id) }), {
      error: "Couldn't delete the task.",
      revert: () => setTasks((p) => reinsert(p, task, index)),
    });
  };

  /* ---------------- Rewards ---------------- */

  const handleAddReward = (r: NewReward) => {
    setShowAddReward(false);
    const tempId = (isLiveMode ? "tmp-r" : "demo-r") + Date.now();
    setRewards((p) => [...p, { ...r, id: tempId }]);
    if (!isLiveMode) return;

    save(() => hubPost({ action: "createReward", title: r.title, cost: r.cost, icon: r.icon, combinable: r.combinable, imageUrl: r.imageUrl }), {
      error: "Couldn't add the reward.",
      onDone: (res) => res.id && (idMapRef.current[tempId] = res.id),
      revert: () => setRewards((p) => p.filter((x) => x.id !== tempId)),
    });
  };

  /** Stars already saved toward a reward: everyone's together for shared ones, the biggest single jar for solo ones. */
  const savedToward = (reward: RewardItem, asCombinable: boolean) => {
    const jar = contributions.filter((c) => c.rewardId === reward.id);
    if (asCombinable) return jar.reduce((s, c) => s + c.amount, 0);
    return Math.max(0, ...kids.map((k) => poolTotal(reward.id, jar, k.id)));
  };

  const handleEditReward = (reward: RewardItem, r: NewReward, imageChanged: boolean) => {
    const hasSaved = contributions.some((c) => c.rewardId === reward.id);
    if (hasSaved && r.combinable !== reward.combinable) {
      return showNotice("Take back the stars saved toward this reward before switching between Shared and Solo.");
    }
    if (hasSaved && savedToward(reward, r.combinable) > r.cost) {
      return showNotice(`${savedToward(reward, r.combinable)} stars are already saved toward this. Take some back before lowering the cost.`);
    }
    setEditReward(null);
    setRewards((p) => p.map((x) => (x.id === reward.id ? { ...x, ...r, imageUrl: imageChanged ? r.imageUrl : x.imageUrl } : x)));
    if (!isLiveMode) return;

    save(
      () =>
        hubPost({
          action: "updateReward",
          id: resolveId(reward.id),
          title: r.title,
          cost: r.cost,
          icon: r.icon,
          combinable: r.combinable,
          ...(imageChanged ? { imageUrl: r.imageUrl ?? null } : {}),
        }),
      { error: "Couldn't save the reward.", revert: () => setRewards((p) => p.map((x) => (x.id === reward.id ? reward : x))) }
    );
  };

  const handleDeleteReward = (reward: RewardItem) => {
    if (contributions.some((c) => c.rewardId === reward.id)) {
      return showNotice("Someone has stars saved toward this reward. Take those back before deleting it.");
    }
    setEditReward(null);
    const index = rewards.findIndex((x) => x.id === reward.id);
    setRewards((p) => p.filter((x) => x.id !== reward.id));
    if (!isLiveMode) return;
    save(() => hubPost({ action: "deleteReward", id: resolveId(reward.id) }), {
      error: "Couldn't delete the reward.",
      revert: () => setRewards((p) => reinsert(p, reward, index)),
    });
  };

  const deposit = (kid: Kid, reward: RewardItem, amount: number) => {
    const error = validateDeposit(kid, reward, contributions, amount);
    if (error) return showNotice(error);

    const fills = amount >= remainingCost(reward, contributions, kid.id);
    // Solo rewards are claimed per kid; shared rewards claim everyone's contributions together.
    const inJar = (c: { rewardId: string; kidId: string }) => c.rewardId === reward.id && (reward.combinable || c.kidId === kid.id);
    const jarBefore = contributions.filter(inJar);
    const names = kids.filter((k) => k.id === kid.id || jarBefore.some((c) => c.kidId === k.id)).map((k) => k.name);
    const party = new Intl.ListFormat("en", { style: "long", type: "conjunction" }).format(names);
    const prefix = isLiveMode ? "tmp-" : "demo-";
    const contribId = `${prefix}c${Date.now()}`;
    const redId = `${prefix}red${Date.now()}`;

    // 1. Update the screen right away.
    setKids((p) => p.map((k) => (k.id === kid.id ? { ...k, stars: k.stars - amount } : k)));
    if (fills) {
      const jar = [...jarBefore, { kidId: kid.id, amount }];
      setContributions((p) => p.filter((c) => !inJar(c)));
      setRedemptions((p) => [
        {
          id: redId,
          reward: reward.title,
          kids: names.join(", "),
          details: jar.map((c) => `${kids.find((k) => k.id === c.kidId)?.name} ${c.amount}★`).join(", "),
          cost: reward.cost,
          date: today || localDate(),
          fulfilled: false,
        },
        ...p,
      ]);
      celebrate({ name: party, headline: "Reward unlocked!", title: reward.title, icon: reward.icon, imageUrl: reward.imageUrl });
    } else {
      setContributions((p) => [...p, { id: contribId, rewardId: reward.id, kidId: kid.id, amount }]);
      showNotice(`${kid.name} added ${amount}★ to ${reward.title}.`);
    }
    if (!isLiveMode) return;

    // 2. Save in the background; undo this one change if it fails.
    save(() => hubPost({ action: "deposit", rewardId: resolveId(reward.id), kidId: resolveId(kid.id), amount }), {
      error: "Couldn't add those stars.",
      onDone: (r) => {
        if (r.contributionId) idMapRef.current[contribId] = r.contributionId;
        if (r.redemptionId) idMapRef.current[redId] = r.redemptionId;
      },
      revert: () => {
        setKids((p) => p.map((k) => (k.id === kid.id ? { ...k, stars: k.stars + amount } : k)));
        if (fills) {
          setContributions((p) => [...p, ...jarBefore]);
          setRedemptions((p) => p.filter((x) => x.id !== redId));
          setCelebration(null);
        } else {
          setContributions((p) => p.filter((c) => c.id !== contribId));
        }
      },
    });
  };

  const fulfill = (r: Redemption) => {
    const given = today || localDate();
    setRedemptions((p) => p.map((x) => (x.id === r.id ? { ...x, fulfilled: true, fulfilledDate: given } : x)));
    if (!isLiveMode) return;
    save(() => hubPost({ action: "fulfill", redemptionId: resolveId(r.id) }), {
      error: "Couldn't save that change.",
      revert: () => setRedemptions((p) => p.map((x) => (x.id === r.id ? { ...x, fulfilled: false, fulfilledDate: undefined } : x))),
    });
  };

  const withdraw = (c: Contribution) => {
    setContributions((p) => p.filter((x) => x.id !== c.id));
    setKids((p) => p.map((k) => (k.id === c.kidId ? { ...k, stars: k.stars + c.amount } : k)));
    if (!isLiveMode) return;
    save(() => hubPost({ action: "withdraw", contributionId: resolveId(c.id) }), {
      error: "Couldn't take those stars back.",
      revert: () => {
        setContributions((p) => [...p, c]);
        setKids((p) => p.map((k) => (k.id === c.kidId ? { ...k, stars: k.stars - c.amount } : k)));
      },
    });
  };

  /* ---------------- Family members ---------------- */

  const addMember = async (k: { name: string; color: string; photo?: string; kind: "kid" | "parent" }) => {
    const tempId = (isLiveMode ? "tmp-k" : "demo-k") + Date.now();
    const person: Kid = { id: tempId, name: k.name, color: k.color, photo: k.photo, stars: 0, kind: k.kind };
    const setList = k.kind === "parent" ? setParents : setKids;
    setList((p) => [...p, person]);
    if (!isLiveMode) return;
    save(() => hubPost({ action: "addMember", name: k.name, color: k.color, photo: k.photo, kind: k.kind }), {
      error: "Couldn't add that person.",
      onDone: (r) => r.id && (idMapRef.current[tempId] = r.id),
      revert: () => setList((p) => p.filter((x) => x.id !== tempId)),
    });
  };

  const patchMember = (kid: Kid, patch: Partial<Kid>, fields: Record<string, unknown>, error: string) => {
    const setList = kid.kind === "parent" ? setParents : setKids;
    const before = { photo: kid.photo, color: kid.color };
    setList((p) => p.map((k) => (k.id === kid.id ? { ...k, ...patch } : k)));
    if (!isLiveMode) return;
    save(() => hubPost({ action: "updateMember", id: resolveId(kid.id), ...fields }), {
      error,
      revert: () => setList((p) => p.map((k) => (k.id === kid.id ? { ...k, ...before } : k))),
    });
  };

  const setKidPhoto = async (kid: Kid, photo: string) => patchMember(kid, { photo }, { photo }, "Couldn't save that photo.");
  const setKidColor = async (kid: Kid, color: string) => patchMember(kid, { color }, { color }, "Couldn't save that color.");

  const moveKid = async (kid: Kid, dir: -1 | 1) => {
    const i = kids.findIndex((k) => k.id === kid.id);
    const j = i + dir;
    if (j < 0 || j >= kids.length) return;
    const swap = (list: Kid[], a: string, b: string) => {
      const next = [...list];
      const x = next.findIndex((k) => k.id === a);
      const y = next.findIndex((k) => k.id === b);
      if (x < 0 || y < 0) return list;
      [next[x], next[y]] = [next[y], next[x]];
      return next;
    };
    const otherId = kids[j].id;
    const nextOrder = swap(kids, kid.id, otherId);
    setKids(nextOrder);
    if (!isLiveMode) return;
    save(() => hubPost({ action: "reorderMembers", ids: nextOrder.map((k) => resolveId(k.id)) }), {
      error: "Couldn't save the new order.",
      revert: () => setKids((p) => swap(p, kid.id, otherId)),
    });
  };

  const removeMember = async (kid: Kid) => {
    const list = kid.kind === "parent" ? parents : kids;
    const setList = kid.kind === "parent" ? setParents : setKids;
    const index = list.findIndex((k) => k.id === kid.id);
    setList((p) => p.filter((k) => k.id !== kid.id));
    if (!isLiveMode) return;
    save(() => hubPost({ action: "removeMember", id: resolveId(kid.id) }), {
      error: "Couldn't remove that person.",
      revert: () => setList((p) => reinsert(p, kid, index)),
    });
  };

  /* ---------------- Meals ---------------- */

  /** Saves one or many days of meals. An all-blank day removes that day's meals. */
  const saveMealDays = (items: MealDay[]) => {
    setEditMealDate(null);
    setPlanMonth(null);
    const dates = new Set(items.map((i) => i.date));
    const affected = (m: MealItem) => !!m.date && dates.has(m.date);
    const previous = meals.filter(affected);
    const isEmpty = (i: MealDay) => !i.breakfast.trim() && !i.lunch.trim() && !i.dinner.trim();
    const idPrefix = isLiveMode ? "tmp-m-" : "demo-m-";

    setMeals((p) => [
      ...p.filter((m) => !affected(m)),
      ...items
        .filter((i) => !isEmpty(i))
        .map((i) => ({
          id: previous.find((m) => m.date === i.date)?.id ?? idPrefix + i.date,
          date: i.date,
          day: "",
          breakfast: i.breakfast.trim(),
          lunch: i.lunch.trim(),
          dinner: i.dinner.trim(),
        })),
    ]);
    if (!isLiveMode) return;

    save(() => hubPost({ action: "saveMeals", items: items.map((i) => ({ date: i.date, breakfast: i.breakfast, lunch: i.lunch, dinner: i.dinner })) }), {
      error: "Couldn't save the meals.",
      onDone: (r) => Object.entries(r.created || {}).forEach(([date, id]) => (idMapRef.current[idPrefix + date] = id)),
      revert: () => setMeals((p) => [...p.filter((m) => !affected(m)), ...previous]),
    });
  };

  /* ---------------- Countdown dates ---------------- */

  const handleAddCountdown = (c: NewCountdown) => {
    setCountdownModal(null);
    const tempId = (isLiveMode ? "tmp-cd" : "demo-cd") + Date.now();
    setCountdowns((p) => [...p, { ...c, id: tempId }]);
    if (!isLiveMode) return;
    save(() => hubPost({ action: "createCountdown", name: c.name, date: c.date, yearly: c.yearly, icon: c.icon }), {
      error: "Couldn't add that date.",
      onDone: (r) => r.id && (idMapRef.current[tempId] = r.id),
      revert: () => setCountdowns((p) => p.filter((x) => x.id !== tempId)),
    });
  };

  const handleEditCountdown = (cd: Countdown, c: NewCountdown) => {
    setCountdownModal(null);
    setCountdowns((p) => p.map((x) => (x.id === cd.id ? { ...x, ...c } : x)));
    if (!isLiveMode) return;
    save(() => hubPost({ action: "updateCountdown", id: resolveId(cd.id), name: c.name, date: c.date, yearly: c.yearly, icon: c.icon }), {
      error: "Couldn't save that date.",
      revert: () => setCountdowns((p) => p.map((x) => (x.id === cd.id ? cd : x))),
    });
  };

  const handleDeleteCountdown = (cd: Countdown) => {
    setCountdownModal(null);
    const index = countdowns.findIndex((x) => x.id === cd.id);
    setCountdowns((p) => p.filter((x) => x.id !== cd.id));
    if (!isLiveMode) return;
    save(() => hubPost({ action: "deleteCountdown", id: resolveId(cd.id) }), {
      error: "Couldn't delete that date.",
      revert: () => setCountdowns((p) => reinsert(p, cd, index)),
    });
  };

  /* ---------------- Shopping ---------------- */

  const handleAddShopping = (category: string) => {
    const item = newShoppingItem.trim();
    if (!item) return;
    setNewShoppingItem("");
    const tempId = (isLiveMode ? "tmp-s" : "s-") + Date.now();
    setShopping((p) => [{ id: tempId, item, category, checked: false }, ...p]);
    if (!isLiveMode) return;
    save(() => hubPost({ action: "addShopping", item, category }), {
      error: "Couldn't add the item.",
      onDone: (r) => r.id && (idMapRef.current[tempId] = r.id),
      revert: () => setShopping((p) => p.filter((x) => x.id !== tempId)),
    });
  };

  const handleEditShopping = (it: ShoppingItem, d: ShoppingDetails) => {
    setEditShopping(null);
    setShopping((p) => p.map((x) => (x.id === it.id ? { ...x, item: d.item, category: d.category, quantity: d.quantity, note: d.note } : x)));
    if (!isLiveMode) return;
    save(() => hubPost({ action: "updateShopping", id: resolveId(it.id), item: d.item, category: d.category, quantity: d.quantity ?? null, note: d.note ?? null }), {
      error: "Couldn't save the item.",
      revert: () => setShopping((p) => p.map((x) => (x.id === it.id ? it : x))),
    });
  };

  const handleDeleteShopping = (it: ShoppingItem) => {
    setEditShopping(null);
    const index = shopping.findIndex((x) => x.id === it.id);
    setShopping((p) => p.filter((x) => x.id !== it.id));
    if (!isLiveMode) return;
    save(() => hubPost({ action: "deleteShopping", id: resolveId(it.id) }), {
      error: "Couldn't remove the item.",
      revert: () => setShopping((p) => reinsert(p, it, index)),
    });
  };

  const toggleShoppingItem = (item: ShoppingItem) => {
    const checked = !item.checked;
    const date = today || localDate();
    setShopping((p) => p.map((s) => (s.id === item.id ? { ...s, checked, checkedDate: checked ? date : undefined } : s)));
    if (!isLiveMode) return;
    save(() => hubPost({ action: "toggleShopping", id: resolveId(item.id), checked }), {
      error: "Couldn't save that change.",
      revert: () => setShopping((p) => p.map((s) => (s.id === item.id ? { ...s, checked: !checked, checkedDate: item.checkedDate } : s))),
    });
  };

  const todaysMeal = mealFor(meals, today);
  const sleeping = sleep.enabled && nowMs >= awakeUntil && inSleepWindow(sleep.sleepAt, sleep.wakeAt, new Date(nowMs));
  const currentTemp = weather?.current_weather?.temperature ? `${Math.round(weather.current_weather.temperature)}°F` : "";
  const framePhotos = isLiveMode ? frame.map((id) => `/api/photos/${id}`) : DEMO_PHOTOS;

  /* ---------------- Screens before the app ---------------- */

  if (status === "loading") {
    return (
      <div className="app-shell flex w-screen items-center justify-center bg-sky-50">
        <div className="text-center text-slate-500">
          <div className={`mb-3 text-5xl ${loadError ? "" : "animate-bounce"}`}>🏡</div>
          {loadError ? (
            <>
              <p className="mb-3 max-w-xs font-semibold text-red-600">{loadError}</p>
              <button
                onClick={() => {
                  setLoadError("");
                  fetchAllData();
                }}
                className="rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-bold text-white active:scale-95"
              >
                Try again
              </button>
            </>
          ) : (
            <p className="font-semibold">Loading your family hub…</p>
          )}
        </div>
      </div>
    );
  }

  if (status === "signedOut") {
    return (
      <div className="app-shell w-screen overflow-hidden bg-sky-50">
        <Welcome onSignedIn={() => { setStatus("loading"); fetchAllData(); }} onDemo={enterDemo} />
      </div>
    );
  }

  return (
    <div
      onClick={resetIdleTimer}
      onTouchStart={resetIdleTimer}
      className="app-shell relative flex w-screen select-none flex-col overflow-hidden bg-sky-50 px-3 pt-3 text-slate-800"
    >
      {screensaverActive && (
        <PhotoFrame photos={framePhotos} time={currentTime} date={currentDate} temp={currentTemp} plain={!!sleep.plainFrame} onClose={closeScreensaver} />
      )}

      {sleeping && (
        <SleepScreen
          onWake={() => {
            setAwakeUntil(Date.now() + 5 * 60 * 1000);
            startShield();
          }}
        />
      )}

      {shield && (
        <div
          className="fixed inset-0 z-[49]"
          onClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        />
      )}

      {celebration && <Celebration data={celebration} onClose={closeCelebration} />}

      {notice && (
        <div className="pointer-events-none fixed left-0 right-0 top-4 z-[70] flex justify-center">
          <div className="rounded-full bg-slate-100 px-5 py-2.5 text-sm font-semibold text-slate-900 shadow-xl">{notice}</div>
        </div>
      )}

      {/* Header */}
      <header className="mb-3 flex shrink-0 items-center justify-between rounded-2xl bg-white shadow-sm px-4 py-2.5">
        <div className="flex items-center gap-3">
          {!isLiveMode ? (
            <button onClick={() => setStatus("signedOut")} className="flex items-center gap-1.5 rounded-xl bg-amber-500/15 p-2 text-amber-600" title="This is a demo. Tap to sign in or connect.">
              <LogIn className="h-5 w-5" />
              <span className="pr-1 text-xs font-bold">Sign in</span>
            </button>
          ) : signedIn ? (
            <a href="/admin" className="flex items-center gap-1.5 rounded-xl bg-emerald-500/15 p-2 text-emerald-600" title="You're signed in as a parent. Open the Admin page.">
              <ShieldCheck className="h-5 w-5" />
              <span className="pr-1 text-xs font-bold">Admin</span>
            </a>
          ) : (
            <button
              onClick={() => (parentMode ? lockParent() : setPendingParent(() => () => {}))}
              className={`flex items-center gap-1.5 rounded-xl p-2 ${parentMode ? "bg-emerald-500/15 text-emerald-600" : "bg-amber-500/15 text-amber-600"}`}
              title={parentMode ? "Parent mode is on. Tap to lock." : "Locked. Tap to enter the PIN."}
            >
              {parentMode ? <Unlock className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
              <span className="pr-1 text-xs font-bold">{parentMode ? "Parent mode" : "Parents"}</span>
            </button>
          )}
          <div>
            <h1 className="text-lg font-bold leading-tight">{isLiveMode ? familyName || "Family Hub" : "Family Hub (Demo)"}</h1>
            <p className="text-xs text-slate-500">{currentDate}</p>
          </div>
        </div>

        <button onClick={() => setActiveTab("meals")} className="flex items-center gap-2 rounded-xl bg-sky-50 px-3.5 py-1.5">
          <Utensils className="h-4 w-4 text-emerald-600" />
          <span className="text-xs text-slate-500">Dinner</span>
          <span className="text-sm font-semibold text-slate-800">{todaysMeal?.dinner || "Tap to plan"}</span>
        </button>

        <div className="flex items-center gap-4">
          {currentTemp && (
            <div className="flex items-center gap-1.5 text-sm font-semibold text-sky-600">
              <CloudSun className="h-5 w-5" />
              {currentTemp}
            </div>
          )}
          <button
            onClick={(e) => {
              e.stopPropagation();
              setScreensaverActive(true);
            }}
            className="flex items-center gap-1.5 rounded-xl bg-sky-100 px-3 py-1.5 text-xs font-medium text-slate-700 active:bg-sky-200">
            <ImageIcon className="h-4 w-4 text-pink-600" /> Photos
          </button>
          <button onClick={() => requireParent(() => setShowSettings(true))} aria-label="Settings" className="rounded-xl bg-sky-100 p-2 text-slate-700 active:bg-sky-200">
            <Settings className="h-5 w-5" />
          </button>
          <div className="text-xl font-bold tabular-nums text-slate-800">{currentTime}</div>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-hidden">
        {activeTab === "tasks" && (
          <TasksTab
            kids={kids}
            parents={parents}
            tasks={tasks}
            today={today}
            onToggle={toggleTask}
            onPlace={(task, toKid, where) => requireParent(() => placeTask(task, toKid, where))}
            parentMode={parentMode}
            onEdit={(task) => requireParent(() => setEditTask(task))}
            onAddForParent={(parentId) => requireParent(() => setTaskModal({ defaultTarget: parentId }))}
            onAddKid={() => requireParent(() => setShowKids(true))}
          />
        )}
        {activeTab === "grab" && (
          <GrabTab
            tasks={tasks}
            people={people}
            today={today}
            parentMode={parentMode}
            onClaim={claimChore}
            onUndo={toggleTask}
            onAdd={() => requireParent(() => setTaskModal({ defaultTarget: GRAB }))}
            onEdit={(task) => requireParent(() => setEditTask(task))}
          />
        )}
        {activeTab === "calendar" && (
          <CalendarTab
            events={events}
            weather={weather}
            countdowns={today ? buildCountdowns(countdowns, today) : []}
            parentMode={parentMode}
            onAddCountdown={() => requireParent(() => setCountdownModal({}))}
            onEditCountdown={(c) => requireParent(() => setCountdownModal({ countdown: c }))}
          />
        )}
        {activeTab === "rewards" && (
          <RewardsTab
            kids={kids}
            rewards={rewards}
            contributions={contributions}
            onDeposit={deposit}
            onWithdraw={withdraw}
            onAddReward={() => requireParent(() => setShowAddReward(true))}
            redemptions={redemptions}
            onFulfill={(r) => requireParent(() => fulfill(r))}
            parentMode={parentMode}
            onEditReward={(r) => requireParent(() => setEditReward(r))}
            today={today}
          />
        )}
        {activeTab === "meals" && <MealsTab meals={meals} today={today} onEditDay={(d) => requireParent(() => setEditMealDate(d))} onPlan={(m) => requireParent(() => setPlanMonth(m))} />}
        {activeTab === "shopping" && (
          <ShoppingTab items={shopping} newItem={newShoppingItem} setNewItem={setNewShoppingItem} onAdd={handleAddShopping} onToggle={toggleShoppingItem} onEdit={setEditShopping} today={today} />
        )}
      </main>

      {/* Bottom dock */}
      <footer className="dock mb-8 mt-3 flex shrink-0 items-center justify-between rounded-2xl bg-white shadow-sm px-3 py-2">
        <nav className="flex items-center gap-1.5">
          {NAV_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                aria-label={tab.label}
                className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
                  active ? "bg-indigo-500 text-white shadow-lg" : "text-slate-600 active:bg-sky-100"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className={active ? "" : "hidden lg:inline"}>{tab.label}</span>
              </button>
            );
          })}
        </nav>
        <button onClick={() => requireParent(() => setTaskModal({}))} className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 active:scale-95">
          <Plus className="h-4 w-4" /> Add Task
        </button>
      </footer>

      {taskModal && <TaskModal kids={kids} parents={parents} defaultTarget={taskModal.defaultTarget} onSave={(t, _imageChanged, targets) => handleAddTask(t, targets)} onClose={() => setTaskModal(null)} />}
      {editTask && (
        <TaskModal
          kids={kids}
          parents={parents}
          task={editTask}
          onSave={(t, imageChanged, targets) => handleEditTask(editTask, t, imageChanged, targets[0])}
          onDelete={() => handleDeleteTask(editTask)}
          onClose={() => setEditTask(null)}
        />
      )}
      {editShopping && (
        <ShoppingModal
          item={editShopping}
          categories={shoppingCategories(shopping)}
          onSave={(d) => handleEditShopping(editShopping, d)}
          onDelete={() => handleDeleteShopping(editShopping)}
          onClose={() => setEditShopping(null)}
        />
      )}
      {countdownModal && (
        <CountdownModal
          countdown={countdownModal.countdown}
          onSave={(c) => (countdownModal.countdown ? handleEditCountdown(countdownModal.countdown, c) : handleAddCountdown(c))}
          onDelete={countdownModal.countdown ? () => handleDeleteCountdown(countdownModal.countdown as Countdown) : undefined}
          onClose={() => setCountdownModal(null)}
        />
      )}
      {editMealDate && <MealEditor date={editMealDate} meals={meals} onSave={(d) => saveMealDays([d])} onClose={() => setEditMealDate(null)} />}
      {planMonth && <MealPlanner month={planMonth} meals={meals} onSave={saveMealDays} onClose={() => setPlanMonth(null)} />}
      {showAddReward && <RewardModal onSave={(r) => handleAddReward(r)} onClose={() => setShowAddReward(false)} />}
      {editReward && (
        <RewardModal
          reward={editReward}
          onSave={(r, imageChanged) => handleEditReward(editReward, r, imageChanged)}
          onDelete={() => handleDeleteReward(editReward)}
          onClose={() => setEditReward(null)}
        />
      )}
      {pendingParent && <ParentPinModal expectedLength={0} onSubmit={unlockWithPin} onClose={() => setPendingParent(null)} />}
      {showKids && (
        <KidsManager
          kids={kids}
          parents={parents}
          contributions={contributions}
          onAdd={addMember}
          onPhoto={setKidPhoto}
          onMove={moveKid}
          onColor={setKidColor}
          onRemove={removeMember}
          onClose={() => setShowKids(false)}
        />
      )}
      {showSettings && (
        <SettingsModal
          value={sleep}
          onManageKids={() => {
            setShowSettings(false);
            setShowKids(true);
          }}
          onAdmin={() => {
            window.location.href = "/admin";
          }}
          onSignOut={signedIn ? signOut : undefined}
          onClose={() => setShowSettings(false)}
          onSave={(v) => {
            setSleep(v);
            try {
              localStorage.setItem("family_hub_sleep", JSON.stringify(v));
            } catch {
              // storage unavailable; setting lasts until reload
            }
            setShowSettings(false);
          }}
        />
      )}
    </div>
  );
}
