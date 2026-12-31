"use client";

import {
  Archive, ArrowDown, ArrowRight, ArrowUp, Bell, CalendarDays, Check, CheckCircle2,
  ChevronDown, ChevronLeft, ChevronRight, Circle, Clock3, Download, Ellipsis, Filter,
  FileText, Flag, Heart, ImagePlus, LayoutDashboard, ListChecks, LogIn, LogOut,
  Menu, Moon, Pin, Plus, Search, Settings, Sparkles, Sun, Target,
  Trash2, Upload, X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import Image from "next/image";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  emptyWorkspace, formatDate, isPriority, progressFor, quotes, shiftDate, todayISO,
  isWorkspaceData, uid, type DocumentRecord, type Plan, type PlanGoal, type Priority, type Task, type VisionCard,
  type VisionStatus, type WorkspaceData,
} from "@/lib/data";
import { authPersistenceKey, getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { deleteLocalDocument, getLocalDocument, saveLocalDocument } from "@/lib/document-store";

type Section = "Overview" | "My planner" | "Daily to-do" | "Vision board" | "Documents" | "Calendar" | "Settings";
type Editor =
  | { kind: "task"; item?: Task }
  | { kind: "plan"; item?: Plan }
  | { kind: "vision"; item?: VisionCard }
  | { kind: "goal"; planId: string; item?: PlanGoal };

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

const navigation: { name: Section; icon: typeof LayoutDashboard }[] = [
  { name: "Overview", icon: LayoutDashboard },
  { name: "My planner", icon: Target },
  { name: "Daily to-do", icon: ListChecks },
  { name: "Vision board", icon: Heart },
  { name: "Documents", icon: FileText },
  { name: "Calendar", icon: CalendarDays },
];

const cn = (...classes: (string | false | undefined)[]) => classes.filter(Boolean).join(" ");
const greeting = () => {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
};
const friendlyDate = (date: string) =>
  new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" }).format(new Date(`${date}T12:00:00`));
const planAlarmKey = (plan: Plan) => `${plan.id}:${plan.endDate}`;
const planAlarmTime = (endDate: string) => {
  const alarm = new Date(`${endDate}T09:00:00`);
  return Number.isNaN(alarm.getTime()) ? null : alarm.getTime();
};
const fileSizeLabel = (size: number) => size >= 1024 * 1024
  ? `${(size / (1024 * 1024)).toFixed(1)} MB`
  : `${Math.max(1, Math.round(size / 1024))} KB`;
const timelineProgress = (plan: Plan) => {
  if (plan.startDate > todayISO()) return 0;
  if (plan.endDate < todayISO() || plan.startDate === plan.endDate) return 100;
  const start = new Date(`${plan.startDate}T12:00:00`).getTime();
  const end = new Date(`${plan.endDate}T12:00:00`).getTime();
  const current = new Date(`${todayISO()}T12:00:00`).getTime();
  return Math.min(98, Math.max(2, ((current - start) / (end - start)) * 100));
};
const priorityRank: Record<Priority, number> = { High: 0, Medium: 1, Low: 2 };
const isLegacyReadSample = (task: Task) =>
  task.title === "Read for twenty minutes" &&
  task.description === "" &&
  task.date === task.dueDate &&
  task.priority === "Low" &&
  task.category === "Growth" &&
  task.order === 0;

const uploadDocumentToAccount = async (
  supabase: SupabaseClient,
  userId: string,
  document: DocumentRecord,
  file: Blob,
) => {
  const path = `${userId}/${document.id}-${document.fileName.replace(/[^a-zA-Z0-9._-]/g, "-")}`;
  const { error: uploadError } = await supabase.storage.from("personal-documents").upload(path, file, {
    contentType: document.mimeType,
    upsert: false,
  });
  if (uploadError) throw uploadError;

  const { error: recordError } = await supabase.from("personal_documents").insert({
    id: document.id,
    user_id: userId,
    title: document.title,
    file_name: document.fileName,
    category: document.category || "Personal",
    notes: document.notes,
    file_size: document.size,
    mime_type: document.mimeType,
    priority: document.priority ?? "Medium",
    uploaded_at: document.uploadedAt,
    storage_key: path,
  });
  if (recordError) {
    const { error: cleanupError } = await supabase.storage.from("personal-documents").remove([path]);
    if (cleanupError) {
      console.error("Could not remove a document after its account record failed to save", cleanupError);
      throw new Error(`Could not save document details: ${recordError.message}. The uploaded file could not be cleaned up: ${cleanupError.message}`);
    }
    throw recordError;
  }
  return path;
};

const loadInitialWorkspace = () => {
  if (typeof window === "undefined") return { workspace: emptyWorkspace(), corrupted: false };
  try {
    const saved = window.localStorage.getItem("northstar.workspace.v1");
    if (!saved) return { workspace: emptyWorkspace(), corrupted: false };
    const parsed: unknown = JSON.parse(saved);
    if (!isWorkspaceData(parsed)) throw new Error("Invalid saved workspace structure.");
    return {
      workspace: {
        ...parsed,
        tasks: parsed.tasks.filter((task) => !isLegacyReadSample(task)),
        documents: parsed.documents ?? [],
      },
      corrupted: false,
    };
  } catch {
    return { workspace: emptyWorkspace(), corrupted: true };
  }
};

export default function Home() {
  const [section, setSection] = useState<Section>("Overview");
  const [initialWorkspace] = useState(loadInitialWorkspace);
  const [workspace, setWorkspace] = useState<WorkspaceData>(initialWorkspace.workspace);
  const [selectedDate, setSelectedDate] = useState(todayISO());
  const [editor, setEditor] = useState<Editor | null>(null);
  const [search, setSearch] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("All priorities");
  const [categoryFilter, setCategoryFilter] = useState("All categories");
  const [taskFilter, setTaskFilter] = useState("All tasks");
  const [planFilter, setPlanFilter] = useState("All plans");
  const [quickTask, setQuickTask] = useState("");
  const [calendarDate, setCalendarDate] = useState(() => new Date());
  const [mobileMenu, setMobileMenu] = useState(false);
  const [ready, setReady] = useState(false);
  const [accountIdentifier, setAccountIdentifier] = useState("");
  const [accountUserId, setAccountUserId] = useState("");
  const [documentTitle, setDocumentTitle] = useState("");
  const [documentCategory, setDocumentCategory] = useState("Personal");
  const [documentPriority, setDocumentPriority] = useState<Priority>("Medium");
  const [documentNotes, setDocumentNotes] = useState("");
  const [documentSearch, setDocumentSearch] = useState("");
  const [documentPrioritySort, setDocumentPrioritySort] = useState<"High to low" | "Low to high">("High to low");
  const [documentUploadBusy, setDocumentUploadBusy] = useState(false);
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [authMessageIsError, setAuthMessageIsError] = useState(false);
  const [authIntent, setAuthIntent] = useState<"signup" | "signin">("signup");
  const [emailForOtp, setEmailForOtp] = useState("");
  const [emailOtpRequested, setEmailOtpRequested] = useState(false);
  const [keepSignedIn, setKeepSignedIn] = useState(() =>
    typeof window === "undefined" || window.localStorage.getItem(authPersistenceKey) !== "false");
  const [authBusy, setAuthBusy] = useState(false);
  const [authInitialized, setAuthInitialized] = useState(!isSupabaseConfigured());
  const [authPromptDismissed, setAuthPromptDismissed] = useState(() =>
    typeof window !== "undefined" && window.localStorage.getItem("northstar.auth-prompt-dismissed.v1") === "true");
  const [syncMessage, setSyncMessage] = useState("");
  const [cloudInitialized, setCloudInitialized] = useState(false);
  const [visionImages, setVisionImages] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [showNotifications, setShowNotifications] = useState(false);
  const [planAlarmNotices, setPlanAlarmNotices] = useState<Plan[]>([]);
  const processedPlanAlarmsRef = useRef(new Set<string>());
  const alarmStorageWarningRef = useRef(false);
  const documentSyncInFlightRef = useRef(new Set<string>());
  const importRef = useRef<HTMLInputElement>(null);
  const dbEnabled = isSupabaseConfigured();
  const supabase = useMemo(() => getSupabase(), []);

  const announce = useCallback((message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 3000);
  }, []);

  useEffect(() => {
    const storedTheme = window.localStorage.getItem("northstar.theme");
    if (storedTheme === "dark") document.documentElement.dataset.theme = "dark";
    else document.documentElement.dataset.theme = "light";
    const timer = window.setTimeout(() => {
      if (initialWorkspace.corrupted) announce("Saved workspace data could not be read. A fresh, empty workspace is ready.");
      const standalone = window.matchMedia("(display-mode: standalone)").matches ||
        ("standalone" in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
      setIsInstalled(standalone);
      setIsIOS(/iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
      setReady(true);
    }, 0);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/sw.js`).catch(() => undefined);
    }
    const installHandler = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const installedHandler = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", installHandler);
    window.addEventListener("appinstalled", installedHandler);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("beforeinstallprompt", installHandler);
      window.removeEventListener("appinstalled", installedHandler);
    };
  }, [announce, initialWorkspace.corrupted]);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem("northstar.workspace.v1", JSON.stringify(workspace));
      window.localStorage.setItem("northstar.theme", workspace.theme);
    } catch (error) {
      console.error("Could not save the Northstar workspace locally", error);
      window.setTimeout(() => announce("Could not save locally. Export a backup or free up browser storage."), 0);
    }
    document.documentElement.dataset.theme = workspace.theme;
  }, [announce, ready, workspace]);

  useEffect(() => {
    if (!ready) return;

    const checkPlanAlarms = () => {
      const sentAlarmKeys = new Set(processedPlanAlarmsRef.current);
      try {
        const saved = window.localStorage.getItem("northstar.plan-alarms.v1");
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          if (!Array.isArray(parsed) || !parsed.every((key) => typeof key === "string")) {
            throw new Error("Saved plan alarm state is invalid.");
          }
          parsed.forEach((key: string) => sentAlarmKeys.add(key));
        }
      } catch (error) {
        console.error("Could not load saved plan alarm state", error);
        if (!alarmStorageWarningRef.current) {
          alarmStorageWarningRef.current = true;
          announce("Could not load saved plan alarm status. Plan reminders may repeat.");
        }
      }

      const now = Date.now();
      const duePlans = workspace.plans.filter((plan) => {
        if (plan.archived || sentAlarmKeys.has(planAlarmKey(plan))) return false;
        const alarmAt = planAlarmTime(plan.endDate);
        return alarmAt !== null && alarmAt <= now;
      });
      if (!duePlans.length) return;

      const nextKeys = new Set([...sentAlarmKeys, ...duePlans.map(planAlarmKey)]);
      processedPlanAlarmsRef.current = nextKeys;
      try {
        window.localStorage.setItem("northstar.plan-alarms.v1", JSON.stringify([...nextKeys]));
      } catch (error) {
        console.error("Could not save plan alarm state", error);
        if (!alarmStorageWarningRef.current) {
          alarmStorageWarningRef.current = true;
          announce("Could not save plan alarm status. A reminder may appear again.");
        }
      }

      setPlanAlarmNotices((current) => {
        const currentKeys = new Set(current.map(planAlarmKey));
        return [...current, ...duePlans.filter((plan) => !currentKeys.has(planAlarmKey(plan)))];
      });

      if ("Notification" in window && Notification.permission === "granted") {
        duePlans.forEach((plan) => {
          try {
            new Notification(`Plan reminder: ${plan.title}`, {
              body: plan.endDate < todayISO()
                ? "This plan’s end date passed while Northstar was closed."
                : "This plan reaches its end date today.",
              icon: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/northstar.svg`,
              tag: `northstar-plan-${planAlarmKey(plan)}`,
            });
          } catch (error) {
            console.error("Could not show a plan alarm notification", error);
            announce("Northstar could not show a browser alarm. Check notification permissions in Settings.");
          }
        });
      }
    };

    checkPlanAlarms();
    const interval = window.setInterval(checkPlanAlarms, 30_000);
    return () => window.clearInterval(interval);
  }, [announce, ready, workspace.plans]);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase.auth.getSession().then(async ({ data, error }) => {
      if (error) throw error;
      if (!active) return;
      if (data.session) {
        setAccountIdentifier(data.session.user.email ?? "");
        setAccountUserId(data.session.user.id);
        setSyncMessage("Loading your workspace…");
      } else {
        setAccountIdentifier("");
        setAccountUserId("");
      }
    }).catch((error: unknown) => {
      console.error("Could not check the Northstar account session", error);
      setSyncMessage("Account status unavailable");
      announce("Could not check your account session. Refresh and try again.");
    }).finally(() => {
      if (active) setAuthInitialized(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active && session) {
        const previousAccount = window.localStorage.getItem("northstar.account.id");
        if (previousAccount && previousAccount !== session.user.id) {
          setWorkspace(emptyWorkspace());
          setCloudInitialized(false);
        }
        setAccountIdentifier(session.user.email ?? "");
        setAccountUserId(session.user.id);
        if (!previousAccount || previousAccount !== session.user.id) setSyncMessage("Loading your workspace…");
        window.localStorage.removeItem("northstar.auth-prompt-dismissed.v1");
      } else if (active) {
        setAccountIdentifier("");
        setAccountUserId("");
        setSyncMessage("");
        setCloudInitialized(false);
      }
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [announce, supabase]);

  useEffect(() => {
    if (!supabase || !accountUserId) return;
    let active = true;
    const loadWorkspace = async () => {
      try {
        const [profile, tasks, plans, goals, visions, documents] = await Promise.all([
          supabase.from("user_profiles").select("display_name, theme").eq("user_id", accountUserId).maybeSingle(),
          supabase.from("daily_tasks").select("*").eq("user_id", accountUserId),
          supabase.from("planning_periods").select("*").eq("user_id", accountUserId),
          supabase.from("planning_goals").select("*").eq("user_id", accountUserId),
          supabase.from("vision_cards").select("*").eq("user_id", accountUserId),
          supabase.from("personal_documents").select("*").eq("user_id", accountUserId),
        ]);
        const error = profile.error ?? tasks.error ?? plans.error ?? goals.error ?? visions.error ?? documents.error;
        if (error) throw error;
        if (!active) return;

        const hasCloudData = Boolean(tasks.data?.length || plans.data?.length || visions.data?.length || documents.data?.length || profile.data);
        const previousAccount = window.localStorage.getItem("northstar.account.id");
        if (hasCloudData) {
          const accountTasks: Task[] = (tasks.data ?? []).map((task) => ({
            id: task.id, title: task.title, description: task.description ?? "", date: task.task_date,
            dueDate: task.due_date ?? "", priority: task.priority, category: task.category ?? "",
            done: task.done, order: task.sort_order ?? 0,
          }));
          const legacyTaskIds = accountTasks.filter(isLegacyReadSample).map((task) => task.id);
          if (legacyTaskIds.length) {
            const { error: deleteError } = await supabase.from("daily_tasks").delete()
              .eq("user_id", accountUserId).in("id", legacyTaskIds);
            if (deleteError) throw deleteError;
          }
          const goalsByPlan = new Map<string, PlanGoal[]>();
          for (const goal of goals.data ?? []) {
            const list = goalsByPlan.get(goal.plan_id) ?? [];
            list.push({ id: goal.id, title: goal.title, dueDate: goal.due_date ?? "", done: goal.done });
            goalsByPlan.set(goal.plan_id, list);
          }
          const cloudDocuments: DocumentRecord[] = (documents.data ?? []).map((document) => ({
            id: document.id, title: document.title, fileName: document.file_name,
            priority: isPriority(document.priority) ? document.priority : "Medium",
            category: document.category ?? "Personal", notes: document.notes ?? "",
            size: document.file_size, mimeType: document.mime_type,
            uploadedAt: document.uploaded_at, storageKey: `storage:${document.storage_key}`,
          }));
          const cloudDocumentIds = new Set(cloudDocuments.map((document) => document.id));
          setWorkspace((current) => {
            const localDocuments = previousAccount && previousAccount !== accountUserId
              ? []
              : current.documents.filter((document) => document.storageKey.startsWith("local:"));
            return {
              name: profile.data?.display_name ?? "",
              theme: profile.data?.theme === "dark" ? "dark" : "light",
              tasks: accountTasks.filter((task) => !isLegacyReadSample(task)),
              plans: (plans.data ?? []).map((plan) => ({
                id: plan.id, title: plan.title, startDate: plan.start_date, endDate: plan.end_date,
                objective: plan.objective ?? "", notes: plan.notes ?? "", archived: plan.archived,
                goals: goalsByPlan.get(plan.id) ?? [],
              })),
              visions: (visions.data ?? []).map((card) => ({
                id: card.id, title: card.title, image: card.image_url ?? "", description: card.description ?? "",
                category: card.category, targetDate: card.target_date ?? "", affirmation: card.affirmation ?? "",
                status: card.status, pinned: card.pinned,
              })),
              documents: [
                ...cloudDocuments,
                ...localDocuments.filter((document) => !cloudDocumentIds.has(document.id)),
              ],
            };
          });
        } else if (previousAccount && previousAccount !== accountUserId) {
          setWorkspace(emptyWorkspace());
        }
        window.localStorage.setItem("northstar.account.id", accountUserId);
        setSyncMessage("Synced to your account");
        setCloudInitialized(true);
      } catch (error) {
        console.error("Could not load your Northstar workspace", error);
        if (active) {
          setSyncMessage("Sync unavailable — using this device");
          setCloudInitialized(false);
          announce("Could not load your account data. Your local workspace is unchanged.");
        }
      }
    };
    void loadWorkspace();
    return () => {
      active = false;
    };
  }, [accountUserId, announce, supabase]);

  useEffect(() => {
    if (!supabase || !accountIdentifier || !ready || !cloudInitialized) return;
    let cancelled = false;
    const persist = async () => {
      const { data: authData } = await supabase.auth.getUser();
      const user = authData.user;
      if (!user || cancelled) return;
      setSyncMessage("Syncing…");
      const toRows = async <T extends { id: string }>(
        table: string,
        rows: T[],
        shape: (row: T) => Record<string, unknown>,
      ) => {
        if (rows.length) {
          const saved = await supabase.from(table).upsert(rows.map(shape), { onConflict: "id" });
          if (saved.error) throw saved.error;
        }
      };
      try {
        const profile = await supabase.from("user_profiles").upsert(
          { user_id: user.id, display_name: workspace.name || null, theme: workspace.theme },
          { onConflict: "user_id" },
        );
        if (profile.error) throw profile.error;
        await toRows("daily_tasks", workspace.tasks, (task) => ({
          id: task.id, user_id: user.id, title: task.title, description: task.description || null,
          task_date: task.date, due_date: task.dueDate || null, priority: task.priority,
          category: task.category || null, done: task.done, sort_order: task.order,
        }));
        await toRows("planning_periods", workspace.plans, (plan) => ({
          id: plan.id, user_id: user.id, title: plan.title, start_date: plan.startDate,
          end_date: plan.endDate, objective: plan.objective, notes: plan.notes || null, archived: plan.archived,
        }));
        const goalRows = workspace.plans.flatMap((plan) => plan.goals.map((goal) => ({
          ...goal, planId: plan.id,
        })));
        await toRows("planning_goals", goalRows, (goal) => ({
          id: goal.id, user_id: user.id, plan_id: goal.planId, title: goal.title,
          due_date: goal.dueDate || null, done: goal.done,
        }));
        await toRows("vision_cards", workspace.visions, (card) => ({
          id: card.id, user_id: user.id, title: card.title, image_url: card.image || null,
          description: card.description || null, category: card.category, target_date: card.targetDate || null,
          affirmation: card.affirmation || null, status: card.status, pinned: card.pinned,
        }));
        await toRows("personal_documents", workspace.documents.filter((document) => document.storageKey.startsWith("storage:")), (document) => ({
          id: document.id, user_id: user.id, title: document.title, file_name: document.fileName,
          category: document.category || null, notes: document.notes || null, file_size: document.size,
          mime_type: document.mimeType, priority: document.priority ?? "Medium", uploaded_at: document.uploadedAt,
          storage_key: document.storageKey.replace(/^storage:/, ""),
        }));
        if (!cancelled) setSyncMessage("Synced to your account");
      } catch (error) {
        console.error("Could not sync your Northstar workspace", error);
        if (!cancelled) {
          setSyncMessage("Sync error — saved on this device");
          announce("Your changes are saved locally, but account sync failed.");
        }
      }
    };
    const timer = window.setTimeout(persist, 700);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [accountIdentifier, announce, cloudInitialized, ready, supabase, workspace]);

  useEffect(() => {
    if (!supabase || !accountUserId || !cloudInitialized) return;
    let active = true;
    const localDocuments = workspace.documents.filter((document) => document.storageKey.startsWith("local:"));
    if (!localDocuments.length) return;
    const syncLocalDocuments = async () => {
      for (const document of localDocuments) {
        if (!active || documentSyncInFlightRef.current.has(document.id)) continue;
        documentSyncInFlightRef.current.add(document.id);
        try {
          const file = await getLocalDocument(document.storageKey.slice("local:".length));
          if (!file) throw new Error(`The local file for ${document.fileName} is missing.`);
          const path = await uploadDocumentToAccount(supabase, accountUserId, document, file);
          setWorkspace((current) => ({
            ...current,
            documents: current.documents.map((item) => item.id === document.id
              ? { ...item, storageKey: `storage:${path}` }
              : item),
          }));
          await deleteLocalDocument(document.storageKey.slice("local:".length));
        } catch (error) {
          console.error(`Could not sync local document ${document.fileName}`, error);
          if (active) {
            setSyncMessage("Some documents are saved on this device");
            announce(`Could not sync ${document.fileName}. It is still saved on this device.`);
          }
        } finally {
          documentSyncInFlightRef.current.delete(document.id);
        }
      }
    };
    void syncLocalDocuments();
    return () => {
      active = false;
    };
  }, [accountUserId, announce, cloudInitialized, supabase, workspace.documents]);

  const deleteCloudRecord = async (table: string, id: string) => {
    if (!supabase || !accountIdentifier) return;
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) throw authError ?? new Error("Your session has expired.");
      const { error } = await supabase.from(table).delete().eq("id", id).eq("user_id", authData.user.id);
      if (error) throw error;
    } catch (error) {
      console.error(`Could not delete Northstar record from ${table}`, error);
      setSyncMessage("Sync error — saved on this device");
      announce("Deleted on this device, but the cloud copy could not be removed.");
    }
  };

  const uploadDocument = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const file = documentFile;
    if (!file) {
      announce("Choose a document to upload.");
      return;
    }
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
    const allowedExtensions = ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "md", "rtf"];
    if (!allowedExtensions.includes(extension)) {
      announce("Choose a PDF, Office document, text, CSV, or Markdown file.");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      announce("Documents must be 20 MB or smaller.");
      return;
    }
    setDocumentUploadBusy(true);
    const id = uid();
    const document: DocumentRecord = {
      id,
      title: documentTitle.trim() || file.name.replace(/\.[^.]+$/, ""),
      fileName: file.name,
      priority: documentPriority,
      category: documentCategory,
      notes: documentNotes.trim(),
      size: file.size,
      mimeType: file.type || "application/octet-stream",
      uploadedAt: new Date().toISOString(),
      storageKey: `local:${id}`,
    };
    try {
      if (supabase && accountIdentifier && accountUserId && cloudInitialized) {
        try {
          const { data: authData, error: authError } = await supabase.auth.getUser();
          if (authError || !authData.user) throw authError ?? new Error("Your session has expired. Sign in before uploading.");
          const path = await uploadDocumentToAccount(supabase, authData.user.id, document, file);
          document.storageKey = `storage:${path}`;
        } catch (cloudError) {
          console.error("Could not upload Northstar document to the account", cloudError);
          try {
            await saveLocalDocument(id, file);
          } catch (localError) {
            const cloudMessage = cloudError instanceof Error ? cloudError.message : "Account upload failed.";
            const localMessage = localError instanceof Error ? localError.message : "Local save failed.";
            throw new Error(`${cloudMessage} The local fallback also failed: ${localMessage}`);
          }
        }
      } else {
        await saveLocalDocument(id, file);
      }
      setWorkspace((current) => ({ ...current, documents: [document, ...current.documents] }));
      setDocumentFile(null);
      setDocumentTitle("");
      setDocumentPriority("Medium");
      setDocumentNotes("");
      const input = window.document.getElementById("document-file-input");
      if (input instanceof HTMLInputElement) input.value = "";
      announce(document.storageKey.startsWith("storage:")
        ? "Document uploaded and saved to your account."
        : supabase && accountIdentifier
          ? "Cloud upload failed or is still starting. Document saved on this device and will sync when available."
          : "Document saved on this device.");
    } catch (error) {
      console.error("Could not save Northstar document", error);
      announce(error instanceof Error ? `Upload failed: ${error.message}` : "Could not save this document.");
    } finally {
      setDocumentUploadBusy(false);
    }
  };

  const downloadDocument = async (document: DocumentRecord) => {
    try {
      if (document.storageKey.startsWith("storage:")) {
        if (!supabase || !accountIdentifier) throw new Error("Sign in to download this private document.");
        const path = document.storageKey.slice("storage:".length);
        const { data, error } = await supabase.storage.from("personal-documents")
          .createSignedUrl(path, 60, { download: document.fileName });
        if (error) throw error;
        const anchor = window.document.createElement("a");
        anchor.href = data.signedUrl;
        anchor.target = "_blank";
        anchor.rel = "noopener noreferrer";
        anchor.click();
        return;
      }
      const file = await getLocalDocument(document.storageKey.replace(/^local:/, ""));
      if (!file) throw new Error("This file is missing from this device. Import the original file again.");
      const url = URL.createObjectURL(file);
      const anchor = window.document.createElement("a");
      anchor.href = url;
      anchor.download = document.fileName;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      console.error("Could not download Northstar document", error);
      announce(error instanceof Error ? error.message : "Could not download this document.");
    }
  };

  const deleteDocument = async (document: DocumentRecord) => {
    if (!window.confirm(`Permanently delete “${document.fileName}”?`)) return;
    try {
      if (document.storageKey.startsWith("storage:")) {
        if (!supabase || !accountIdentifier) throw new Error("Sign in to delete this private document.");
        const path = document.storageKey.slice("storage:".length);
        const { error } = await supabase.storage.from("personal-documents").remove([path]);
        if (error) throw error;
        const { data: authData, error: authError } = await supabase.auth.getUser();
        if (authError || !authData.user) throw authError ?? new Error("Your session has expired.");
        const { error: rowError } = await supabase.from("personal_documents").delete()
          .eq("id", document.id).eq("user_id", authData.user.id);
        if (rowError) throw rowError;
      } else {
        await deleteLocalDocument(document.storageKey.replace(/^local:/, ""));
      }
      setWorkspace((current) => ({ ...current, documents: current.documents.filter((item) => item.id !== document.id) }));
      announce("Document deleted.");
    } catch (error) {
      console.error("Could not delete Northstar document", error);
      announce(error instanceof Error ? error.message : "Could not delete this document.");
    }
  };
  const updateDocumentPriority = (id: string, priority: Priority) => {
    setWorkspace((current) => ({
      ...current,
      documents: current.documents.map((document) => document.id === id ? { ...document, priority } : document),
    }));
  };

  useEffect(() => {
    if (!supabase || !accountIdentifier) return;
    let active = true;
    const resolveImages = async () => {
      const storedImages = workspace.visions.filter((card) => card.image.startsWith("storage:"));
      if (!storedImages.length) return;
      const results = await Promise.all(storedImages.map(async (card) => {
        const path = card.image.slice("storage:".length);
        const { data, error } = await supabase.storage.from("vision-images").createSignedUrl(path, 3600);
        if (error) throw error;
        return [card.id, data.signedUrl] as const;
      }));
      if (active) setVisionImages((current) => ({ ...current, ...Object.fromEntries(results) }));
    };
    resolveImages().catch((error: unknown) => {
      console.error("Could not load vision board images", error);
      if (active) announce("Could not load an uploaded vision image. Check your Supabase Storage setup.");
    });
    return () => { active = false; };
  }, [accountIdentifier, announce, supabase, workspace.visions]);

  const todaysTasks = workspace.tasks
    .filter((task) => task.date === todayISO())
    .sort((a, b) => a.order - b.order);
  const completedToday = todaysTasks.filter((task) => task.done).length;
  const progressToday = todaysTasks.length ? Math.round((completedToday / todaysTasks.length) * 100) : 0;
  const allGoals = workspace.plans.flatMap((plan) => plan.goals);
  const totalCommitments = workspace.tasks.length + allGoals.length;
  const completedCommitments = workspace.tasks.filter((task) => task.done).length + allGoals.filter((goal) => goal.done).length;
  const overallProgress = totalCommitments ? Math.round((completedCommitments / totalCommitments) * 100) : 0;
  const activePlans = workspace.plans.filter((plan) => !plan.archived && plan.startDate <= todayISO() && plan.endDate >= todayISO());
  const upcomingTasks = workspace.tasks
    .filter((task) => !task.done && task.dueDate >= todayISO())
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .slice(0, 4);
  const pinnedVisions = [...workspace.visions].sort((a, b) => Number(b.pinned) - Number(a.pinned)).slice(0, 3);
  const dailyQuote = quotes[Math.floor(new Date(`${todayISO()}T12:00:00`).getTime() / 86400000) % quotes.length];

  const addTask = (title: string, date = selectedDate) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    setWorkspace((current) => ({
      ...current,
      tasks: [...current.tasks, {
        id: uid(), title: trimmed, description: "", date, dueDate: date, priority: "Medium",
        category: "Personal", done: false,
        order: current.tasks.filter((task) => task.date === date).length,
      }],
    }));
    setQuickTask("");
    announce("Task added to your day.");
  };

  const toggleTask = (id: string) => setWorkspace((current) => ({
    ...current,
    tasks: current.tasks.map((task) => task.id === id ? { ...task, done: !task.done } : task),
  }));
  const removeTask = (id: string) => {
    if (!window.confirm("Delete this task? This cannot be undone.")) return;
    setWorkspace((current) => ({ ...current, tasks: current.tasks.filter((task) => task.id !== id) }));
    void deleteCloudRecord("daily_tasks", id);
    announce("Task deleted.");
  };
  const saveEditor = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editor) return;
    const form = new FormData(event.currentTarget);
    const value = (key: string) => String(form.get(key) ?? "").trim();
    const isEdit = "item" in editor && Boolean(editor.item);
    if (editor.kind === "task") {
      const title = value("title");
      const date = value("date");
      const dueDate = value("dueDate");
      if (!title || !date || (dueDate && dueDate < date)) {
        announce(dueDate && dueDate < date ? "The due date cannot be before the task date." : "Add a task title and date.");
        return;
      }
      const task: Task = {
        id: editor.item?.id ?? uid(), title, description: value("description"), date, dueDate,
        priority: value("priority") as Priority, category: value("category"), done: editor.item?.done ?? false,
        order: editor.item?.order ?? workspace.tasks.filter((item) => item.date === date).length,
      };
      setWorkspace((current) => ({ ...current, tasks: editor.item ? current.tasks.map((item) => item.id === task.id ? task : item) : [...current.tasks, task] }));
    } else if (editor.kind === "plan") {
      const title = value("title");
      const startDate = value("startDate");
      const endDate = value("endDate");
      if (!title || !startDate || !endDate || endDate < startDate) {
        announce(endDate && startDate && endDate < startDate ? "The plan end date must be on or after its start date." : "Complete the plan title and date range.");
        return;
      }
      const plan: Plan = {
        id: editor.item?.id ?? uid(), title, startDate, endDate,
        objective: value("objective"), notes: value("notes"), archived: editor.item?.archived ?? false,
        goals: editor.item?.goals ?? [],
      };
      setWorkspace((current) => ({ ...current, plans: editor.item ? current.plans.map((item) => item.id === plan.id ? plan : item) : [...current.plans, plan] }));
    } else if (editor.kind === "vision") {
      const title = value("title");
      if (!title) {
        announce("Add a title for this vision.");
        return;
      }
      let image = value("image");
      if (!image && editor.item && (editor.item.image.startsWith("storage:") || editor.item.image.startsWith("data:"))) {
        image = editor.item.image;
      }
      const imageFile = form.get("imageFile");
      if (imageFile instanceof File && imageFile.size > 0) {
        if (!imageFile.type.startsWith("image/") || imageFile.size > 5 * 1024 * 1024) {
          announce("Choose an image under 5 MB.");
          return;
        }
        if (supabase && accountIdentifier) {
          const { data: authData, error: authError } = await supabase.auth.getUser();
          if (authError || !authData.user) {
            announce("Sign in again before uploading a vision image.");
            return;
          }
          const path = `${authData.user.id}/${uid()}-${imageFile.name.replace(/[^a-zA-Z0-9._-]/g, "-")}`;
          const { error } = await supabase.storage.from("vision-images").upload(path, imageFile, {
            contentType: imageFile.type,
            upsert: false,
          });
          if (error) {
            console.error("Could not upload vision image", error);
            announce(`Image upload failed: ${error.message}`);
            return;
          }
          image = `storage:${path}`;
        } else {
          image = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not read the selected image."));
            reader.onerror = () => reject(new Error("Could not read the selected image."));
            reader.readAsDataURL(imageFile);
          }).catch((error: unknown) => {
            announce(error instanceof Error ? error.message : "Could not read the selected image.");
            return "";
          });
          if (!image) return;
        }
      }
      const vision: VisionCard = {
        id: editor.item?.id ?? uid(), title, image, description: value("description"),
        category: value("category"), targetDate: value("targetDate"), affirmation: value("affirmation"),
        status: value("status") as VisionStatus, pinned: editor.item?.pinned ?? false,
      };
      setWorkspace((current) => ({ ...current, visions: editor.item ? current.visions.map((item) => item.id === vision.id ? vision : item) : [...current.visions, vision] }));
    } else {
      const title = value("title");
      if (!title) {
        announce("Add a milestone title.");
        return;
      }
      setWorkspace((current) => ({
        ...current,
        plans: current.plans.map((plan) => plan.id !== editor.planId ? plan : {
          ...plan,
          goals: editor.item
            ? plan.goals.map((goal) => goal.id === editor.item?.id ? { ...goal, title, dueDate: value("dueDate") } : goal)
            : [...plan.goals, { id: uid(), title, dueDate: value("dueDate"), done: false }],
        }),
      }));
    }
    setEditor(null);
    announce(isEdit ? "Changes saved." : "Added to your workspace.");
  };

  const deletePlan = (plan: Plan) => {
    if (!window.confirm(`Permanently delete “${plan.title}” and its milestones?`)) return;
    setWorkspace((current) => ({ ...current, plans: current.plans.filter((item) => item.id !== plan.id) }));
    void deleteCloudRecord("planning_periods", plan.id);
    announce("Planning period deleted.");
  };
  const deleteVision = (card: VisionCard) => {
    if (!window.confirm(`Permanently delete “${card.title}”?`)) return;
    setWorkspace((current) => ({ ...current, visions: current.visions.filter((item) => item.id !== card.id) }));
    void deleteCloudRecord("vision_cards", card.id);
    if (supabase && accountIdentifier && card.image.startsWith("storage:")) {
      const path = card.image.slice("storage:".length);
      void supabase.storage.from("vision-images").remove([path]).then(({ error }) => {
        if (error) {
          console.error("Could not remove vision image from Supabase Storage", error);
          announce("Vision deleted, but its uploaded image could not be removed from storage.");
        }
      }).catch((error: unknown) => {
        console.error("Could not remove vision image from Supabase Storage", error);
        announce("Vision deleted, but its uploaded image could not be removed from storage.");
      });
    }
    announce("Vision removed from your board.");
  };
  const reorderVision = (id: string, delta: number) => setWorkspace((current) => {
    const index = current.visions.findIndex((card) => card.id === id);
    const next = index + delta;
    if (index < 0 || next < 0 || next >= current.visions.length) return current;
    const visions = [...current.visions];
    [visions[index], visions[next]] = [visions[next], visions[index]];
    return { ...current, visions };
  });
  const toggleGoal = (planId: string, goalId: string) => setWorkspace((current) => ({
    ...current,
    plans: current.plans.map((plan) => plan.id !== planId ? plan : {
      ...plan, goals: plan.goals.map((goal) => goal.id === goalId ? { ...goal, done: !goal.done } : goal),
    }),
  }));
  const reorderTask = (task: Task, delta: number) => setWorkspace((current) => {
    const sameDay = current.tasks.filter((item) => item.date === task.date).sort((a, b) => a.order - b.order);
    const from = sameDay.findIndex((item) => item.id === task.id);
    const to = Math.max(0, Math.min(sameDay.length - 1, from + delta));
    if (from === to) return current;
    [sameDay[from], sameDay[to]] = [sameDay[to], sameDay[from]];
    const orderById = new Map(sameDay.map((item, index) => [item.id, index]));
    return { ...current, tasks: current.tasks.map((item) => orderById.has(item.id) ? { ...item, order: orderById.get(item.id)! } : item) };
  });
  const saveQuickTask = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    addTask(quickTask, todayISO());
  };

  const requestEmailOtp = async (email: string, shouldCreateUser = authIntent === "signup") => {
    if (!supabase) return;
    if (!email) return;
    setAuthBusy(true);
    setAuthMessage("");
    setAuthMessageIsError(false);
    try {
      window.localStorage.setItem(authPersistenceKey, String(keepSignedIn));
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { shouldCreateUser },
      });
      if (error) {
        setAuthMessage(error.message);
        setAuthMessageIsError(true);
      } else {
        setEmailForOtp(email);
        setEmailOtpRequested(true);
        setAuthMessage(`A one-time code was sent to ${email}.`);
      }
    } catch (error) {
      setAuthMessage(error instanceof Error ? error.message : "Could not send the email code.");
      setAuthMessageIsError(true);
    } finally {
      setAuthBusy(false);
    }
  };
  const sendEmailOtp = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    if (!email) return;
    void requestEmailOtp(email);
  };
  const verifyEmailOtp = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase || !emailForOtp) return;
    const token = String(new FormData(event.currentTarget).get("token") ?? "").trim();
    if (!/^\d{8}$/.test(token)) {
      setAuthMessage("Enter the 8-digit code from your email.");
      setAuthMessageIsError(true);
      return;
    }
    setAuthBusy(true);
    setAuthMessage("");
    setAuthMessageIsError(false);
    try {
      const { data, error } = await supabase.auth.verifyOtp({ email: emailForOtp, token, type: "email" });
      if (error) {
        setAuthMessage(error.message);
        setAuthMessageIsError(true);
      } else {
        setAccountIdentifier(data.user?.email ?? emailForOtp);
        setEmailOtpRequested(false);
        setEmailForOtp("");
        setAuthMessage("Email verified. Your workspace is syncing.");
        window.localStorage.removeItem("northstar.auth-prompt-dismissed.v1");
      }
    } catch (error) {
      setAuthMessage(error instanceof Error ? error.message : "Could not verify the email code.");
      setAuthMessageIsError(true);
    } finally {
      setAuthBusy(false);
    }
  };
  const changeAuthIntent = (intent: "signup" | "signin") => {
    setAuthIntent(intent);
    setEmailOtpRequested(false);
    setEmailForOtp("");
    setAuthMessage("");
    setAuthMessageIsError(false);
  };
  const changeKeepSignedIn = (keep: boolean) => {
    setKeepSignedIn(keep);
    window.localStorage.setItem(authPersistenceKey, String(keep));
  };
  const continueWithoutAccount = () => {
    window.localStorage.setItem("northstar.auth-prompt-dismissed.v1", "true");
    setAuthPromptDismissed(true);
  };
  const signOut = async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) {
      announce(`Sign out failed: ${error.message}`);
      return;
    }
    setAccountIdentifier("");
    setSyncMessage("");
    setEmailOtpRequested(false);
    setEmailForOtp("");
    setAuthMessage("");
    window.localStorage.removeItem("northstar.auth-prompt-dismissed.v1");
    setAuthPromptDismissed(false);
    setAuthIntent("signin");
    announce("Signed out. This device's saved workspace remains available.");
  };

  const exportWorkspace = () => {
    const blob = new Blob([JSON.stringify(workspace, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `northstar-backup-${todayISO()}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    announce("Workspace backup downloaded.");
  };
  const importWorkspace = async (file?: File) => {
    if (!file) return;
    try {
      const imported: unknown = JSON.parse(await file.text());
      if (!isWorkspaceData(imported)) {
        throw new Error("This file is not a Northstar backup.");
      }
      if (!window.confirm("Replace your current workspace with this backup?")) return;
      if (supabase && accountIdentifier) {
        const { data: authData, error: authError } = await supabase.auth.getUser();
        if (authError || !authData.user) throw authError ?? new Error("Your session has expired.");
        for (const table of ["planning_goals", "planning_periods", "daily_tasks", "vision_cards"]) {
          const { error } = await supabase.from(table).delete().eq("user_id", authData.user.id);
          if (error) throw error;
        }
      }
      setWorkspace({ ...emptyWorkspace(), ...imported });
      announce("Backup imported.");
    } catch (error) {
      announce(error instanceof Error ? error.message : "Could not import that file.");
    } finally {
      if (importRef.current) importRef.current.value = "";
    }
  };
  const requestNotifications = async () => {
    if (!("Notification" in window)) {
      announce("This browser does not support notifications.");
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission === "granted") {
    const dueSoon = upcomingTasks.filter((task) => task.dueDate <= shiftDate(todayISO(), 1));
    new Notification("Northstar reminders enabled", {
      body: dueSoon.length
        ? `${dueSoon.length} task${dueSoon.length === 1 ? "" : "s"} due today or tomorrow. First up: ${dueSoon[0].title}`
        : "You’re all caught up for today. Keep moving toward what matters.",
      icon: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/northstar.svg`,
    });
      announce("Browser notifications enabled.");
    } else {
      announce("Notifications were not enabled.");
    }
  };
  const installApp = async () => {
    if (!installPrompt) {
      announce(isIOS
        ? "In Safari, tap Share, then Add to Home Screen."
        : "Open your browser menu and choose Install app or Add to Home screen.");
      return;
    }
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") {
      setIsInstalled(true);
      setInstallPrompt(null);
      announce("Northstar is ready to install.");
    }
  };

  const displayedTasks = workspace.tasks
    .filter((task) => task.date === selectedDate)
    .filter((task) => taskFilter === "All tasks" || (taskFilter === "Pending" ? !task.done : task.done))
    .filter((task) => priorityFilter === "All priorities" || task.priority === priorityFilter)
    .filter((task) => categoryFilter === "All categories" || task.category === categoryFilter)
    .filter((task) => !search || `${task.title} ${task.description} ${task.category}`.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => a.order - b.order);
  const visibleDocuments = workspace.documents
    .filter((document) => `${document.title} ${document.fileName}`.toLowerCase().includes(documentSearch.trim().toLowerCase()))
    .sort((a, b) => {
      const direction = documentPrioritySort === "High to low" ? 1 : -1;
      const priorityDifference = priorityRank[a.priority ?? "Medium"] - priorityRank[b.priority ?? "Medium"];
      return priorityDifference * direction || a.title.localeCompare(b.title);
    });
  const taskCounts = workspace.tasks.filter((task) => task.date === selectedDate);
  const filteredPlans = workspace.plans
    .filter((plan) => {
      const status = plan.archived ? "Archived" : plan.endDate < todayISO() ? "Completed" : plan.startDate > todayISO() ? "Upcoming" : "Active";
      return planFilter === "All plans" || status === planFilter;
    })
    .filter((plan) => !search || [plan.title, plan.objective, plan.notes, ...plan.goals.map((goal) => goal.title)]
      .join(" ").toLowerCase().includes(search.toLowerCase()));
  const calendarMonth = calendarDate.getMonth();
  const calendarYear = calendarDate.getFullYear();
  const monthStart = new Date(calendarYear, calendarMonth, 1);
  const calendarDays = Array.from({ length: new Date(calendarYear, calendarMonth + 1, 0).getDate() }, (_, index) => index + 1);
  const monthPadding = (monthStart.getDay() + 6) % 7;

  const goTo = (name: Section) => {
    setSection(name);
    setMobileMenu(false);
  };

  const accountAccessForm = <>
    <div className="auth-intents" role="group" aria-label="Choose an account action">
      <button type="button" className={cn("auth-method", authIntent === "signup" && "auth-method-active")} aria-pressed={authIntent === "signup"} disabled={authBusy} onClick={() => changeAuthIntent("signup")}>Create account</button>
      <button type="button" className={cn("auth-method", authIntent === "signin" && "auth-method-active")} aria-pressed={authIntent === "signin"} disabled={authBusy} onClick={() => changeAuthIntent("signin")}>Sign in</button>
    </div>
    {emailOtpRequested
      ? <form className="signin-form" onSubmit={verifyEmailOtp}>
        <p className="auth-form-note">Enter the 8-digit code sent to <strong>{emailForOtp}</strong>.</p>
        <input className="auth-otp-input" name="token" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{8}" maxLength={8} placeholder="12345678" required aria-label="8-digit email verification code" />
        <button className="button button-primary" type="submit" disabled={authBusy}>{authBusy ? "Verifying…" : "Verify code"}</button>
        <div className="auth-action-group">
          <button className="button button-outline" type="button" disabled={authBusy} onClick={() => void requestEmailOtp(emailForOtp)}>{authBusy ? "Sending…" : "Resend code"}</button>
          <button className="button button-outline" type="button" disabled={authBusy} onClick={() => { setEmailOtpRequested(false); setEmailForOtp(""); setAuthMessage(""); setAuthMessageIsError(false); }}>Change email</button>
        </div>
        {authMessage && <p className={cn("form-hint", authMessageIsError && "form-hint-error")} role={authMessageIsError ? "alert" : "status"}>{authMessage}</p>}
      </form>
      : <form className="signin-form" onSubmit={sendEmailOtp}>
        <input name="email" type="email" autoComplete="email" placeholder="you@example.com" required aria-label="Email address" />
        <button className="button button-primary" type="submit" disabled={authBusy}>{authBusy ? "Sending…" : <>Send {authIntent === "signup" ? "verification" : "sign-in"} code <ArrowRight size={15} /></>}</button>
        {authMessage && <p className={cn("form-hint", authMessageIsError && "form-hint-error")} role={authMessageIsError ? "alert" : "status"}>{authMessage}</p>}
      </form>}
    <label className="auth-remember">
      <input type="checkbox" checked={keepSignedIn} onChange={(event) => changeKeepSignedIn(event.target.checked)} />
      <span><strong>Keep me signed in</strong><small>Stay signed in on this device until you log out.</small></span>
    </label>
  </>;

  const authPromptOpen = ready && authInitialized && dbEnabled && !accountIdentifier && !authPromptDismissed;
  if (!ready) return <div className="loading-screen"><Sparkles size={20} /> <span>Getting your day in focus…</span></div>;

  return (
    <div className="app-shell">
      <aside className={cn("sidebar", mobileMenu && "sidebar-open")}>
        <div className="brand">
          <div className="brand-mark"><Sparkles size={18} strokeWidth={2.2} /></div>
          <span>northstar<span className="brand-period">.</span></span>
          <button className="icon-button mobile-close" onClick={() => setMobileMenu(false)} aria-label="Close navigation"><X size={18} /></button>
        </div>
        <div className="workspace-switch"><div className="workspace-avatar">N</div><div><strong>My workspace</strong><small>Personal space</small></div><ChevronDown size={15} /></div>
        <div className="nav-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          {navigation.map(({ name, icon: Icon }) => (
            <button key={name} onClick={() => goTo(name)} className={cn("nav-item", section === name && "nav-active")}>
              <Icon size={18} strokeWidth={1.8} /><span>{name}</span>
              {name === "Daily to-do" && <span className="nav-count">{todaysTasks.filter((task) => !task.done).length}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-quote"><div className="quote-stars"><Sparkles size={14} /> A little reminder</div><p>Small steps every day add up to remarkable things.</p></div>
          <button onClick={() => goTo("Settings")} className={cn("nav-item", section === "Settings" && "nav-active")}><Settings size={18} strokeWidth={1.8} /><span>Settings</span></button>
          <div className="profile-row"><div className="profile-avatar">{workspace.name?.slice(0, 1).toUpperCase() || "A"}</div><div className="profile-copy"><strong>{workspace.name || "Your space"}</strong><small>{accountIdentifier || "Personal workspace"}</small></div><button className="icon-button" onClick={() => goTo("Settings")} aria-label="Account options"><Ellipsis size={17} /></button></div>
        </div>
      </aside>
      {mobileMenu && <button className="mobile-backdrop" onClick={() => setMobileMenu(false)} aria-label="Close navigation" />}

      <main className="main-shell">
        <header className="topbar">
          <button className="icon-button mobile-menu-button" onClick={() => setMobileMenu(true)} aria-label="Open navigation"><Menu size={20} /></button>
          <div className="breadcrumbs"><span>Workspace</span><ChevronRight size={14} /><strong>{section}</strong></div>
          <div className="topbar-actions">
            <span className={cn("sync-pill", !dbEnabled && "local-pill")} title={syncMessage || (dbEnabled ? "Sign in to sync across devices" : "Data is saved in this browser")}>
              <span className="status-dot" />{accountIdentifier ? syncMessage || "Account connected" : "Local mode"}
            </span>
            <div className="notification-wrap">
              <button className="icon-button notification-button" aria-label="Upcoming deadlines" onClick={() => setShowNotifications((show) => !show)}><Bell size={18} />{upcomingTasks.length > 0 && <span className="notification-dot" />}</button>
              {showNotifications && <div className="notification-popover"><div className="popover-head"><strong>Coming up</strong><button className="icon-button" onClick={() => setShowNotifications(false)} aria-label="Close notifications"><X size={15} /></button></div>{upcomingTasks.length ? upcomingTasks.map((task) => <div className="notification-line" key={task.id}><span className="mini-dot" /><span>{task.title}</span><small>{task.dueDate === todayISO() ? "Today" : formatDate(task.dueDate)}</small></div>) : <p className="muted small">You’re all caught up.</p>}</div>}
            </div>
            <button className="icon-button theme-toggle" onClick={() => setWorkspace((current) => ({ ...current, theme: current.theme === "light" ? "dark" : "light" }))} aria-label="Toggle color theme">
              {workspace.theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
            </button>
          </div>
        </header>
        {planAlarmNotices.length > 0 && <aside className="plan-alarm-notice" role="alert">
          <div className="plan-alarm-icon"><Bell size={17} /></div>
          <div className="plan-alarm-copy">
            <strong>{planAlarmNotices.length === 1 ? "Plan end-date reminder" : `${planAlarmNotices.length} plan end-date reminders`}</strong>
            <p>{planAlarmNotices.map((plan) => `${plan.title} — ${plan.endDate < todayISO() ? "end date passed" : "ends today"}`).join(" · ")}</p>
            <small>{"Notification" in window && Notification.permission === "granted"
              ? "Browser alarm sent."
              : "Enable browser notifications in Settings for pop-up alarms."}</small>
          </div>
          <button className="icon-button" onClick={() => setPlanAlarmNotices([])} aria-label="Dismiss plan reminders"><X size={15} /></button>
        </aside>}

        <div className="page-scroll">
          {section === "Overview" && <section className="page-content dashboard-page">
            <div className="welcome-row">
              <div><p className="eyebrow">{friendlyDate(todayISO())}</p><h1>{greeting()}{workspace.name ? `, ${workspace.name}` : ""}<span className="wave"> ✨</span></h1><p className="welcome-subtitle">A new day is a fresh chance to move toward what matters.</p></div>
              <div className="welcome-actions"><button className="button button-outline" onClick={() => setEditor({ kind: "plan" })}><Plus size={16} /> New plan</button><button className="button button-primary" onClick={() => setEditor({ kind: "task" })}><Plus size={16} /> Add a task</button></div>
            </div>
            <div className="daily-hero">
              <div className="daily-copy"><div className="hero-kicker"><span className="hero-kicker-dot" /> YOUR DAILY MOMENTUM</div><h2>Make today<br />count<span>.</span></h2><p>You’ve got this. Focus on the next right thing.</p><button className="hero-link" onClick={() => goTo("Daily to-do")}>Open today’s list <ArrowRight size={15} /></button></div>
              <div className="hero-orbit orbit-one" /><div className="hero-orbit orbit-two" /><div className="hero-orbit orbit-three" />
              <div className="hero-progress"><div className="progress-ring" style={{ "--progress": `${progressToday * 3.6}deg` } as React.CSSProperties}><div className="progress-ring-inner"><span>{progressToday}%</span><small>complete</small></div></div><div className="hero-progress-caption"><span>{completedToday}</span> of {todaysTasks.length} tasks done</div></div>
              <div className="hero-sparkle sparkle-a">✦</div><div className="hero-sparkle sparkle-b">✧</div>
            </div>
            <div className="stat-grid">
              <StatCard icon={<ListChecks size={17} />} label="Tasks today" value={`${completedToday}/${todaysTasks.length}`} foot={`${todaysTasks.length - completedToday} left to go`} tone="lavender" />
              <StatCard icon={<Target size={17} />} label="Active plans" value={String(activePlans.length).padStart(2, "0")} foot="Moving forward, one goal at a time" tone="blue" />
              <StatCard icon={<Heart size={17} />} label="Dreams in view" value={String(workspace.visions.length).padStart(2, "0")} foot="Keep your why close" tone="peach" />
              <StatCard icon={<CheckCircle2 size={17} />} label="Overall progress" value={`${overallProgress}%`} foot={`${completedCommitments} of ${totalCommitments} tasks & milestones complete`} tone="green" />
            </div>
            <div className="dashboard-grid">
              <section className="panel today-panel">
                <div className="panel-heading"><div><p className="eyebrow">YOUR FOCUS</p><h3>Today’s checklist</h3></div><button className="text-button" onClick={() => goTo("Daily to-do")}>View all <ArrowRight size={14} /></button></div>
                <form className="quick-add" onSubmit={saveQuickTask}><Plus size={17} /><input value={quickTask} onChange={(event) => setQuickTask(event.target.value)} placeholder="Add something to your day…" aria-label="Quick add a task" /><button type="submit" disabled={!quickTask.trim()}>Add <span>↵</span></button></form>
                <TaskList tasks={todaysTasks.slice(0, 4)} toggleTask={toggleTask} editTask={(task) => setEditor({ kind: "task", item: task })} emptyText="Nothing on your list yet. Start with one small thing." />
                <div className="task-list-footer"><span>{completedToday} completed <span className="separator-dot">·</span> {todaysTasks.length - completedToday} remaining</span><div className="mini-progress"><i style={{ width: `${progressToday}%` }} /></div></div>
              </section>
              <section className="panel deadlines-panel">
                <div className="panel-heading"><div><p className="eyebrow">STAY ON TRACK</p><h3>Coming up</h3></div></div>
                <div className="deadline-list">{upcomingTasks.slice(0, 3).map((task, index) => <div className="deadline-item" key={task.id}><div className={cn("deadline-icon", `deadline-${index + 1}`)}><CalendarDays size={16} /></div><div className="deadline-copy"><strong>{task.title}</strong><span>{task.category || "Personal"} · {task.dueDate === todayISO() ? "Due today" : `Due ${formatDate(task.dueDate)}`}</span></div><span className={cn("priority-mark", `priority-${task.priority.toLowerCase()}`)}>{task.priority}</span></div>)}
                  {upcomingTasks.length === 0 && <EmptyState icon={<CheckCircle2 size={22} />} title="Clear skies ahead" detail="No deadlines coming up. Enjoy the breathing room." />}
                </div>
                <div className="quote-card"><span className="quote-mark">“</span><p>{dailyQuote}</p><span className="quote-author">A thought for today</span></div>
              </section>
            </div>
            <div className="dashboard-bottom">
              <section className="panel active-plans-panel"><div className="panel-heading"><div><p className="eyebrow">THE BIGGER PICTURE</p><h3>Plans in motion</h3></div><button className="text-button" onClick={() => goTo("My planner")}>All plans <ArrowRight size={14} /></button></div>
                {activePlans.length ? activePlans.slice(0, 2).map((plan) => <PlanSummary key={plan.id} plan={plan} onClick={() => goTo("My planner")} />) : <EmptyState icon={<Target size={21} />} title="Your next chapter starts here" detail="Create a date-range plan for a goal you care about." action="Start a plan" onAction={() => setEditor({ kind: "plan" })} />}
              </section>
              <section className="panel vision-preview"><div className="panel-heading"><div><p className="eyebrow">KEEP YOUR WHY CLOSE</p><h3>Vision board</h3></div><button className="text-button" onClick={() => goTo("Vision board")}>See board <ArrowRight size={14} /></button></div>
                {pinnedVisions.length ?                 <div className="vision-mini-grid">{pinnedVisions.slice(0, 2).map((card) => { const image = visionImages[card.id] ?? (card.image.startsWith("storage:") ? "" : card.image); return <button key={card.id} className="vision-mini-card" onClick={() => goTo("Vision board")} style={{ backgroundImage: `linear-gradient(180deg,transparent 35%,rgba(31,30,39,.78)),url("${image || "https://images.unsplash.com/photo-1497366754035-f200968a6e72?auto=format&fit=crop&w=800&q=80"}")` }}><span>{card.category}</span><strong>{card.title}</strong></button>; })}</div> : <EmptyState icon={<Heart size={21} />} title="Imagine what’s possible" detail="Add a vision to bring the future into focus." action="Add a vision" onAction={() => setEditor({ kind: "vision" })} />}
              </section>
            </div>
          </section>}

          {section === "My planner" && <section className="page-content">
            <PageIntro eyebrow="MAKE ROOM FOR THE LONG GAME" title="My planner" subtitle="Each plan reminds you at 9:00 AM local time on its end date while Northstar is open; missed reminders appear the next time you open it." action={<button className="button button-primary" onClick={() => setEditor({ kind: "plan" })}><Plus size={16} /> Create a plan</button>} />
            <div className="filter-toolbar"><div className="filter-tabs">{["All plans", "Active", "Upcoming", "Completed", "Archived"].map((filter) => <button key={filter} className={cn("filter-tab", planFilter === filter && "selected")} onClick={() => setPlanFilter(filter)}>{filter}</button>)}</div><form className="planner-search" onSubmit={(event) => event.preventDefault()}><Search size={14} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search plans & milestones…" aria-label="Search plans and milestones" />{search && <button type="button" className="icon-button" onClick={() => setSearch("")} aria-label="Clear search"><X size={13} /></button>}</form><span className="muted small">{filteredPlans.length} planning {filteredPlans.length === 1 ? "period" : "periods"}</span></div>
            {filteredPlans.length ? <div className="plans-list">{filteredPlans.sort((a, b) => a.startDate.localeCompare(b.startDate)).map((plan) => {
              const pct = progressFor(plan.goals);
              const daysRemaining = Math.max(0, Math.ceil((new Date(`${plan.endDate}T12:00:00`).getTime() - new Date(`${todayISO()}T12:00:00`).getTime()) / 86400000));
              const status = plan.archived ? "Archived" : plan.endDate < todayISO() ? "Completed" : plan.startDate > todayISO() ? "Upcoming" : "Active";
              return <article className="plan-card" key={plan.id}>
                <div className="plan-card-top"><div className="plan-icon"><Target size={20} /></div><div className="plan-title-area"><div className="plan-title-row"><h3>{plan.title}</h3><span className={cn("status-badge", `status-${status.toLowerCase()}`)}><i />{status}</span></div><p>{formatDate(plan.startDate, { month: "long", day: "numeric", year: "numeric" })} <ArrowRight size={13} /> {formatDate(plan.endDate, { month: "long", day: "numeric", year: "numeric" })}</p></div><div className="card-actions"><button className="icon-button" onClick={() => setWorkspace((current) => ({ ...current, plans: current.plans.map((item) => item.id === plan.id ? { ...item, archived: !item.archived } : item) }))} title={plan.archived ? "Unarchive plan" : "Archive plan"}><Archive size={16} /></button><button className="icon-button" onClick={() => setEditor({ kind: "plan", item: plan })} aria-label="Edit plan"><Ellipsis size={19} /></button></div></div>
                <p className="plan-objective">{plan.objective || "A clear intention is the first step to making it real."}</p>
                {plan.notes && <p className="plan-notes">{plan.notes}</p>}
                <div className="plan-progress-row"><div className="plan-progress-label"><span>Overall progress</span><strong>{pct}%</strong></div><ProgressBar value={pct} /></div>
                <div className="timeline-track"><div className="timeline-start">{formatDate(plan.startDate)}</div><div className="timeline-line"><span style={{ left: `${timelineProgress(plan)}%` }} /></div><div className="timeline-end">{formatDate(plan.endDate)}</div></div>
                <div className="milestones-header"><strong>Milestones <span>{plan.goals.length}</span></strong><button className="text-button" onClick={() => setEditor({ kind: "goal", planId: plan.id })}><Plus size={14} /> Add milestone</button></div>
                {plan.goals.length ? <div className="milestones">{plan.goals.map((goal) => <div className="milestone-row" key={goal.id}><button className={cn("check-button", goal.done && "checked")} onClick={() => toggleGoal(plan.id, goal.id)} aria-label={goal.done ? "Mark milestone incomplete" : "Complete milestone"}>{goal.done && <Check size={12} />}</button><span className={cn(goal.done && "strike")}>{goal.title}</span>{goal.dueDate && <small><CalendarDays size={12} />{formatDate(goal.dueDate)}</small>}<button className="icon-button milestone-edit" onClick={() => setEditor({ kind: "goal", planId: plan.id, item: goal })} aria-label="Edit milestone"><Ellipsis size={16} /></button></div>)}</div> : <p className="milestone-empty">Add milestones to make the journey measurable.</p>}
                <div className="plan-footer"><span><Clock3 size={14} />{status === "Completed" ? "Period complete" : status === "Upcoming" ? "Starts soon" : `${daysRemaining} days remaining`}</span><span>{plan.goals.filter((goal) => goal.done).length} of {plan.goals.length} milestones complete</span><span><Bell size={13} />{plan.archived ? "Alarm paused" : plan.endDate < todayISO() ? "End date passed" : "9:00 AM alarm"}</span><button className="icon-button delete-action" onClick={() => deletePlan(plan)} aria-label="Delete plan"><Trash2 size={15} /></button></div>
              </article>;
            })}</div> : <EmptyState icon={<Target size={24} />} title="A plan gives your goals a home" detail="Choose a date range and turn your next big idea into milestones." action="Create a plan" onAction={() => setEditor({ kind: "plan" })} />}
          </section>}

          {section === "Daily to-do" && <section className="page-content">
            <PageIntro eyebrow="ONE THING AT A TIME" title="Daily to-do" subtitle="A thoughtful list turns intention into action." action={<button className="button button-primary" onClick={() => setEditor({ kind: "task" })}><Plus size={16} /> New task</button>} />
            <div className="date-switcher"><button className="button button-outline date-nav" onClick={() => setSelectedDate(shiftDate(selectedDate, -1))}><ChevronLeft size={16} /> Yesterday</button><label className="date-picker-label"><CalendarDays size={17} /><input type="date" value={selectedDate} onChange={(event) => setSelectedDate(event.target.value)} aria-label="Choose a date" /><strong>{selectedDate === todayISO() ? "Today" : friendlyDate(selectedDate)}</strong><ChevronDown size={15} /></label><button className="button button-outline date-nav" onClick={() => setSelectedDate(shiftDate(selectedDate, 1))}>Tomorrow <ChevronRight size={16} /></button><button className="text-button today-jump" onClick={() => setSelectedDate(todayISO())}>Jump to today</button></div>
            <div className="task-summary-row"><div className="task-summary"><div className="summary-icon summary-lavender"><ListChecks size={18} /></div><div><small>For {selectedDate === todayISO() ? "today" : formatDate(selectedDate, { weekday: "long" })}</small><strong>{taskCounts.filter((task) => task.done).length} <span>of {taskCounts.length} completed</span></strong></div></div><div className="completion-summary"><div className="completion-top"><span>Daily progress</span><strong>{taskCounts.length ? Math.round((taskCounts.filter((task) => task.done).length / taskCounts.length) * 100) : 0}%</strong></div><ProgressBar value={taskCounts.length ? Math.round((taskCounts.filter((task) => task.done).length / taskCounts.length) * 100) : 0} /></div></div>
            <div className="task-workspace"><div className="task-tools"><form className="search-field" onSubmit={(event) => event.preventDefault()}><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search tasks…" aria-label="Search tasks" />{search && <button type="button" className="icon-button" onClick={() => setSearch("")} aria-label="Clear search"><X size={14} /></button>}</form><label className="select-filter"><Filter size={15} /><select value={taskFilter} onChange={(event) => setTaskFilter(event.target.value)}><option>All tasks</option><option>Pending</option><option>Completed</option></select><ChevronDown size={14} /></label><label className="select-filter"><Flag size={14} /><select value={priorityFilter} onChange={(event) => setPriorityFilter(event.target.value)}><option>All priorities</option><option>High</option><option>Medium</option><option>Low</option></select><ChevronDown size={14} /></label><label className="select-filter category-filter"><span>Tag</span><select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}><option>All categories</option>{[...new Set(workspace.tasks.map((task) => task.category).filter(Boolean))].sort().map((category) => <option key={category}>{category}</option>)}</select><ChevronDown size={14} /></label></div>
              <div className="task-list-panel">{displayedTasks.length ? displayedTasks.map((task, index) => <div className={cn("task-row", task.done && "task-done")} key={task.id}><button className={cn("task-check", task.done && "task-check-done")} onClick={() => toggleTask(task.id)} aria-label={task.done ? "Mark incomplete" : "Mark complete"}>{task.done && <Check size={13} />}</button><div className="task-main"><strong>{task.title}</strong>{task.description && <span>{task.description}</span>}<div className="task-meta"><span className={cn("category-chip", `category-${task.category.toLowerCase().replace(/[^a-z]/g, "")}`)}>{task.category || "Uncategorized"}</span><span className={cn("priority-mark", `priority-${task.priority.toLowerCase()}`)}>{task.priority} priority</span>{task.dueDate && <span className="due-chip"><Clock3 size={12} />{task.dueDate === selectedDate ? "Today" : formatDate(task.dueDate)}</span>}</div></div><div className="task-actions"><button className="icon-button" onClick={() => reorderTask(task, -1)} disabled={index === 0} aria-label="Move task up"><ArrowUp size={15} /></button><button className="icon-button" onClick={() => reorderTask(task, 1)} disabled={index === displayedTasks.length - 1} aria-label="Move task down"><ArrowDown size={15} /></button><button className="icon-button" onClick={() => setEditor({ kind: "task", item: task })} aria-label="Edit task"><Ellipsis size={17} /></button><button className="icon-button delete-action" onClick={() => removeTask(task.id)} aria-label="Delete task"><Trash2 size={15} /></button></div></div>) : <EmptyState icon={<CheckCircle2 size={24} />} title={search ? "No matching tasks" : taskFilter === "Completed" ? "No completed tasks yet" : "A little space for what matters"} detail={search ? "Try a different search or clear the filters." : "Add your first task and make today yours."} action={!search ? "Add a task" : undefined} onAction={() => setEditor({ kind: "task" })} />}</div>
              <button className="add-task-row" onClick={() => setEditor({ kind: "task" })}><Plus size={17} /> Add another task</button>
            </div>
          </section>}

          {section === "Vision board" && <section className="page-content">
            <PageIntro eyebrow="PICTURE YOUR POSSIBILITY" title="Vision board" subtitle="A visual reminder of where your small steps can take you." action={<button className="button button-primary" onClick={() => setEditor({ kind: "vision" })}><Plus size={16} /> Add a vision</button>} />
            <div className="vision-intro"><div className="vision-intro-icon"><Sparkles size={19} /></div><p><strong>Keep the big picture close.</strong> Pin the dreams you want to see first, and let them inspire the work you do today.</p><span>{workspace.visions.length} {workspace.visions.length === 1 ? "vision" : "visions"}</span></div>
            {workspace.visions.length ? <div className="vision-grid">{[...workspace.visions].sort((a, b) => Number(b.pinned) - Number(a.pinned)).map((card) => <article className="vision-card" key={card.id}>
              <div className="vision-image-wrap">{(visionImages[card.id] ?? (card.image.startsWith("storage:") ? "" : card.image)) ? <Image src={visionImages[card.id] ?? card.image} alt="" fill sizes="(max-width: 650px) 42vw, (max-width: 1120px) 46vw, 32vw" unoptimized className="vision-image" /> : <div className="vision-image-placeholder"><ImagePlus size={28} /><span>{card.image.startsWith("storage:") ? "Loading your private image…" : "Add an image URL to bring this vision to life"}</span></div>}<div className="vision-image-actions"><button className="vision-action vision-reorder" onClick={() => reorderVision(card.id, -1)} aria-label="Move vision earlier"><ArrowUp size={14} /></button><button className="vision-action vision-reorder" onClick={() => reorderVision(card.id, 1)} aria-label="Move vision later"><ArrowDown size={14} /></button><button className={cn("vision-action", card.pinned && "is-pinned")} title={card.pinned ? "Unpin vision" : "Pin vision"} onClick={() => setWorkspace((current) => ({ ...current, visions: current.visions.map((item) => item.id === card.id ? { ...item, pinned: !item.pinned } : item) }))}><Pin size={15} /></button><button className="vision-action" aria-label="Edit vision" onClick={() => setEditor({ kind: "vision", item: card })}><Ellipsis size={18} /></button></div><span className={cn("vision-status", `vision-${card.status.toLowerCase().replace(" ", "-")}`)}>{card.status}</span></div>
              <div className="vision-card-copy"><div className="vision-category-row"><span>{card.category}</span>{card.targetDate && <small><CalendarDays size={12} />{formatDate(card.targetDate, { month: "short", year: "numeric" })}</small>}</div><h3>{card.title}</h3><p>{card.description}</p>{card.affirmation && <blockquote><span>“</span>{card.affirmation}</blockquote>}<div className="vision-card-footer"><span><Heart size={14} /> Keep believing</span><button className="icon-button delete-action" onClick={() => deleteVision(card)} aria-label="Delete vision"><Trash2 size={15} /></button></div></div>
            </article>)}</div> : <EmptyState icon={<Heart size={25} />} title="Give your future a place to live" detail="Add a goal, a place, or a feeling you want to move toward." action="Add your first vision" onAction={() => setEditor({ kind: "vision" })} />}
          </section>}

          {section === "Documents" && <section className="page-content">
            <PageIntro eyebrow="KEEP YOUR IMPORTANT FILES CLOSE" title="Documents" subtitle="Save the references, notes, and paperwork you need along the way." />
            <section className="panel document-upload-panel">
              <div className="panel-heading"><div><p className="eyebrow">YOUR PRIVATE FILE CABINET</p><h3>Add a document</h3></div><div className="document-security"><span className="status-dot" />{accountIdentifier && cloudInitialized ? "Private cloud storage" : "Saved on this device"}</div></div>
              <form className="document-upload-form" onSubmit={(event) => void uploadDocument(event)}>
                <label className="document-dropzone" htmlFor="document-file-input">
                  <input id="document-file-input" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.md,.rtf,application/pdf,text/plain,text/csv" onChange={(event) => setDocumentFile(event.target.files?.[0] ?? null)} />
                  <span className="document-upload-icon"><Upload size={19} /></span>
                  <strong>{documentFile ? documentFile.name : "Choose a file to add"}</strong>
                  <small>PDF, Word, Excel, PowerPoint, text, CSV or Markdown · up to 20 MB</small>
                  {documentFile && <span className="document-file-size">{fileSizeLabel(documentFile.size)}</span>}
                </label>
                <div className="document-fields">
                  <label className="form-field"><span>Display name</span><input value={documentTitle} onChange={(event) => setDocumentTitle(event.target.value)} placeholder={documentFile?.name.replace(/\.[^.]+$/, "") || "Optional name for this file"} maxLength={100} /></label>
                  <label className="form-field"><span>Category</span><select value={documentCategory} onChange={(event) => setDocumentCategory(event.target.value)}>{["Personal", "Work", "Education", "Finance", "Health", "Travel", "Other"].map((category) => <option key={category}>{category}</option>)}</select></label>
                  <label className="form-field"><span>Priority</span><select value={documentPriority} onChange={(event) => { if (isPriority(event.target.value)) setDocumentPriority(event.target.value); }}><option>High</option><option>Medium</option><option>Low</option></select></label>
                  <label className="form-field document-notes-field"><span>Notes <small>Optional</small></span><input value={documentNotes} onChange={(event) => setDocumentNotes(event.target.value)} placeholder="What should you remember about this file?" maxLength={180} /></label>
                  <button type="submit" className="button button-primary document-submit" disabled={!documentFile || documentUploadBusy}>{documentUploadBusy ? "Saving…" : <><Upload size={15} /> Save document</>}</button>
                </div>
              </form>
              {!accountIdentifier && dbEnabled && <p className="document-local-note">You’re signed out. This document will be available only on this device until you sign in.</p>}
              {accountIdentifier && !cloudInitialized && <p className="document-local-note">Account sync is still loading or unavailable. New documents are saved on this device until the account reconnects.</p>}
              {!dbEnabled && <p className="document-local-note">Local-only mode: files stay in this browser’s private storage and are not uploaded to a server.</p>}
            </section>
            <section className="panel document-list-panel">
              <div className="document-list-heading">
                <div><p className="eyebrow">YOUR LIBRARY</p><h3>Saved documents <span>{visibleDocuments.length}</span></h3></div>
                <div className="document-list-controls">
                  <label className="document-search"><Search size={15} /><input value={documentSearch} onChange={(event) => setDocumentSearch(event.target.value)} placeholder="Search by document name…" aria-label="Search documents by name" />{documentSearch && <button className="icon-button" onClick={() => setDocumentSearch("")} type="button" aria-label="Clear search"><X size={13} /></button>}</label>
                  <label className="document-sort"><Filter size={14} /><select value={documentPrioritySort} onChange={(event) => { if (event.target.value === "High to low" || event.target.value === "Low to high") setDocumentPrioritySort(event.target.value); }} aria-label="Sort documents by priority"><option>High to low</option><option>Low to high</option></select></label>
                </div>
              </div>
              {visibleDocuments.length
                ? <div className="document-list">{visibleDocuments.map((item) => {
                  const priority = item.priority ?? "Medium";
                  return <article className="document-row" key={item.id}>
                    <div className="document-type-icon"><FileText size={18} /></div>
                    <div className="document-copy">
                      <div className="document-title-line">
                        <strong>{item.title}</strong>
                        <span className="category-chip">{item.category}</span>
                        <label className="document-priority-editor">
                          <span className="visually-hidden">Priority for {item.title}</span>
                          <select className={cn("document-priority-select", `priority-${priority.toLowerCase()}`)} value={priority} onChange={(event) => { if (isPriority(event.target.value)) updateDocumentPriority(item.id, event.target.value); }} aria-label={`Set priority for ${item.title}`}>
                            <option>High</option><option>Medium</option><option>Low</option>
                          </select>
                        </label>
                      </div>
                      <span className="document-filename">{item.fileName}{item.notes ? ` · ${item.notes}` : ""}</span>
                      <small>{fileSizeLabel(item.size)} · Added {formatDate(item.uploadedAt.slice(0, 10), { month: "short", day: "numeric", year: "numeric" })} · {item.storageKey.startsWith("storage:") ? "Private cloud" : "This device"}</small>
                    </div>
                    <div className="document-actions">
                      <button className="button button-outline" onClick={() => void downloadDocument(item)}><Download size={14} /> Download</button>
                      <button className="icon-button delete-action" onClick={() => void deleteDocument(item)} aria-label={`Delete ${item.fileName}`}><Trash2 size={15} /></button>
                    </div>
                  </article>;
                })}</div>
                : <EmptyState icon={<FileText size={23} />} title={documentSearch ? "No matching documents" : "Your file cabinet is ready"} detail={documentSearch ? "Try another document name." : "Upload a file above to keep it close at hand."} />}
            </section>
          </section>}

          {section === "Calendar" && <section className="page-content">
            <PageIntro eyebrow="SEE THE SHAPE OF YOUR TIME" title="Calendar" subtitle="Daily intentions and longer plans, all in one view." />
            <div className="calendar-layout"><section className="panel calendar-panel"><div className="calendar-top"><div><p className="eyebrow">MONTH AT A GLANCE</p><h3>{new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(calendarDate)}</h3></div><div className="calendar-nav"><button className="icon-button" onClick={() => setCalendarDate(new Date(calendarYear, calendarMonth - 1, 1))} aria-label="Previous month"><ChevronLeft size={18} /></button><button className="text-button" onClick={() => setCalendarDate(new Date())}>Today</button><button className="icon-button" onClick={() => setCalendarDate(new Date(calendarYear, calendarMonth + 1, 1))} aria-label="Next month"><ChevronRight size={18} /></button></div></div><div className="calendar-grid calendar-weekdays">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => <span key={day}>{day}</span>)}</div><div className="calendar-grid">{Array.from({ length: monthPadding }, (_, index) => <div key={`pad-${index}`} />)}{calendarDays.map((day) => { const iso = `${calendarYear}-${String(calendarMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`; const dayTasks = workspace.tasks.filter((task) => task.date === iso); const dayPlans = workspace.plans.filter((plan) => !plan.archived && plan.startDate <= iso && plan.endDate >= iso); return <button key={day} className={cn("calendar-day", iso === todayISO() && "calendar-today", iso === selectedDate && "calendar-selected")} onClick={() => setSelectedDate(iso)}><span>{day}</span><div className="calendar-dots">{dayTasks.length > 0 && <i className="calendar-dot-task" />}{dayPlans.length > 0 && <i className="calendar-dot-plan" />}</div></button>; })}</div><div className="calendar-legend"><span><i className="calendar-dot-task" /> Daily tasks</span><span><i className="calendar-dot-plan" /> Planning period</span></div></section>
              <section className="panel calendar-day-panel"><p className="eyebrow">SELECTED DAY</p><h3>{friendlyDate(selectedDate)}</h3><div className="selected-day-action"><button className="button button-outline" onClick={() => setEditor({ kind: "task" })}><Plus size={15} /> Add a task</button><button className="button button-outline" onClick={() => setEditor({ kind: "plan" })}><Plus size={15} /> New plan</button></div><h4>Daily tasks <span>{workspace.tasks.filter((task) => task.date === selectedDate).length}</span></h4><TaskList tasks={workspace.tasks.filter((task) => task.date === selectedDate).sort((a, b) => a.order - b.order)} toggleTask={toggleTask} editTask={(task) => setEditor({ kind: "task", item: task })} emptyText="Nothing scheduled for this day."/><h4 className="calendar-period-title">Planning periods</h4>{workspace.plans.filter((plan) => !plan.archived && plan.startDate <= selectedDate && plan.endDate >= selectedDate).map((plan) => <button className="calendar-plan-item" key={plan.id} onClick={() => goTo("My planner")}><span className="plan-marker" /><span>{plan.title}</span><ArrowRight size={14} /></button>)}</section>
            </div>
          </section>}

          {section === "Settings" && <section className="page-content">
            <PageIntro eyebrow="MAKE IT YOURS" title="Settings" subtitle="A workspace that works the way you do." />
            <div className="settings-layout"><div className="settings-main">
              <section className="panel settings-card"><div className="settings-heading"><div className="settings-icon settings-lavender"><Settings size={18} /></div><div><h3>Personal details</h3><p>How you show up in your workspace.</p></div></div><label className="form-field"><span>Your name</span><input value={workspace.name} onChange={(event) => setWorkspace((current) => ({ ...current, name: event.target.value }))} placeholder="What should we call you?" /></label></section>
              <section className="panel settings-card"><div className="settings-heading"><div className="settings-icon settings-blue"><Sun size={18} /></div><div><h3>Appearance</h3><p>Choose the feel that’s right for you.</p></div></div><div className="theme-options"><button className={cn("theme-option", workspace.theme === "light" && "theme-selected")} onClick={() => setWorkspace((current) => ({ ...current, theme: "light" }))}><span className="theme-swatch light-swatch"><Sun size={17} /></span><strong>Light</strong>{workspace.theme === "light" && <Check size={15} />}</button><button className={cn("theme-option", workspace.theme === "dark" && "theme-selected")} onClick={() => setWorkspace((current) => ({ ...current, theme: "dark" }))}><span className="theme-swatch dark-swatch"><Moon size={17} /></span><strong>Dark</strong>{workspace.theme === "dark" && <Check size={15} />}</button></div></section>
              <section className="panel settings-card"><div className="settings-heading"><div className="settings-icon settings-green"><Bell size={18} /></div><div><h3>Reminders</h3><p>Enable browser alerts for tasks and 9:00 AM plan end-date alarms.</p></div></div><button className="button button-outline" onClick={requestNotifications}>Enable notifications</button></section>
              <section className="panel settings-card"><div className="settings-heading"><div className="settings-icon settings-lavender"><Download size={18} /></div><div><h3>Install Northstar</h3><p>{isInstalled ? "Northstar is installed on this device." : "Add your daily planner to your phone’s home screen."}</p></div></div>{isInstalled ? <p className="local-note install-note"><span className="status-dot" />Installed — launch Northstar from your home screen.</p> : <div className="install-actions"><button className="button button-primary" onClick={() => void installApp()}><Download size={15} />Install app</button><p>{isIOS ? "On iPhone or iPad: open this page in Safari, tap Share, then Add to Home Screen." : "On Android: open this page in Chrome and choose Install app or Add to Home screen from the browser menu."}</p></div>}</section>
              <section className="panel settings-card"><div className="settings-heading"><div className="settings-icon settings-peach"><Download size={18} /></div><div><h3>Your data</h3><p>Take a backup or restore a workspace from a file.</p></div></div><div className="settings-actions"><button className="button button-outline" onClick={exportWorkspace}><Download size={15} /> Export backup</button><button className="button button-outline" onClick={() => importRef.current?.click()}><Upload size={15} /> Import backup</button><input ref={importRef} className="visually-hidden" type="file" accept="application/json,.json" onChange={(event) => void importWorkspace(event.target.files?.[0])} /></div></section>
              <section className="panel settings-card">
                <div className="settings-heading">
                  <div className="settings-icon settings-blue"><LogIn size={18} /></div>
                  <div><h3>Account & sync</h3><p>{dbEnabled ? "Create an account or sign in to sync your workspace across devices." : "Connect Supabase to enable secure cloud backup and sync."}</p></div>
                </div>
                {accountIdentifier
                  ? <div className="account-connected"><div className="account-status"><span className="status-dot" />Connected as <strong>{accountIdentifier}</strong></div><button className="button button-outline" onClick={() => void signOut()}><LogOut size={15} /> Sign out</button></div>
                  : dbEnabled ? accountAccessForm
                    : <p className="local-note"><span className="status-dot" />Local-only mode is active. Your data stays in this browser until Supabase is configured.</p>}
              </section>
            </div><aside className="settings-aside"><div className="settings-aside-card"><div className="brand-mark"><Sparkles size={18} /></div><h3>Your personal operating system.</h3><p>Plan your future. Organize your present. Track your progress.</p><div className="settings-aside-stats"><span><strong>{workspace.tasks.length}</strong> tasks</span><span><strong>{workspace.plans.length}</strong> plans</span><span><strong>{workspace.visions.length}</strong> visions</span></div></div></aside></div>
          </section>}
          <footer className="page-footer"><span>Made for the life you’re building</span><span>Northstar <i>✦</i></span></footer>
        </div>
        <nav className="mobile-nav" aria-label="Mobile navigation">{[navigation[0], navigation[1], navigation[2], navigation[3], navigation[4]].map(({ name, icon: Icon }) => <button key={name} className={cn(section === name && "mobile-nav-active")} onClick={() => goTo(name)}><Icon size={19} /><span>{name === "Overview" ? "Home" : name === "Daily to-do" ? "Tasks" : name === "My planner" ? "Plans" : name === "Vision board" ? "Vision" : name}</span></button>)}</nav>
      </main>
      {authPromptOpen && dbEnabled && !accountIdentifier && <div className="auth-prompt-backdrop" role="presentation">
        <section className="auth-prompt-card" role="dialog" aria-modal="true" aria-labelledby="auth-prompt-title">
          <div className="brand-mark"><Sparkles size={18} /></div>
          <p className="eyebrow">WELCOME TO NORTHSTAR</p>
          <h1 id="auth-prompt-title">{authIntent === "signup" ? "Create your account" : "Welcome back"}</h1>
          <p className="auth-prompt-copy">Use your email address to save your plans and keep them in sync across your devices.</p>
          {accountAccessForm}
          <button className="auth-continue-button" type="button" onClick={continueWithoutAccount}>Continue without an account</button>
        </section>
      </div>}
      {editor && <EditorDialog editor={editor} defaultDate={section === "Overview" ? todayISO() : selectedDate} close={() => setEditor(null)} save={saveEditor} deleteTask={editor.kind === "task" && editor.item ? () => { if (window.confirm("Delete this task? This cannot be undone.")) { setWorkspace((current) => ({ ...current, tasks: current.tasks.filter((task) => task.id !== editor.item?.id) })); if (editor.item) void deleteCloudRecord("daily_tasks", editor.item.id); setEditor(null); } } : undefined} />}
      {notice && <div className="toast"><CheckCircle2 size={17} />{notice}<button className="icon-button" onClick={() => setNotice("")} aria-label="Dismiss message"><X size={14} /></button></div>}
    </div>
  );
}

function PageIntro({ eyebrow, title, subtitle, action }: { eyebrow: string; title: string; subtitle: string; action?: ReactNode }) {
  return <div className="page-intro"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p className="welcome-subtitle">{subtitle}</p></div>{action}</div>;
}

function StatCard({ icon, label, value, foot, tone }: { icon: ReactNode; label: string; value: string; foot: string; tone: string }) {
  return <div className="stat-card"><div className={cn("stat-icon", `tone-${tone}`)}>{icon}</div><span className="stat-label">{label}</span><strong className="stat-value">{value}</strong><span className="stat-foot">{foot}</span></div>;
}

function ProgressBar({ value }: { value: number }) {
  return <div className="progress-bar" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${value}%` }} /></div>;
}

function EmptyState({ icon, title, detail, action, onAction }: { icon: ReactNode; title: string; detail: string; action?: string; onAction?: () => void }) {
  return <div className="empty-state"><div className="empty-icon">{icon}</div><strong>{title}</strong><p>{detail}</p>{action && <button className="text-button" onClick={onAction}>{action} <ArrowRight size={14} /></button>}</div>;
}

function TaskList({ tasks, toggleTask, editTask, emptyText }: { tasks: Task[]; toggleTask: (id: string) => void; editTask: (task: Task) => void; emptyText: string }) {
  if (!tasks.length) return <div className="compact-empty"><Circle size={16} /><span>{emptyText}</span></div>;
  return <div className="compact-task-list">{tasks.map((task) => <div className={cn("compact-task", task.done && "task-done")} key={task.id}><button className={cn("check-button", task.done && "checked")} onClick={() => toggleTask(task.id)} aria-label={task.done ? "Mark incomplete" : "Mark complete"}>{task.done && <Check size={12} />}</button><button className="compact-task-title" onClick={() => editTask(task)}>{task.title}</button><span className={cn("priority-mark", `priority-${task.priority.toLowerCase()}`)}>{task.priority}</span></div>)}</div>;
}

function PlanSummary({ plan, onClick }: { plan: Plan; onClick: () => void }) {
  const pct = progressFor(plan.goals);
  return <button className="plan-summary" onClick={onClick}><div className="plan-summary-icon"><Target size={17} /></div><div className="plan-summary-copy"><div><strong>{plan.title}</strong><span>{formatDate(plan.startDate)} – {formatDate(plan.endDate)}</span></div><div className="plan-summary-progress"><ProgressBar value={pct} /><small>{pct}%</small></div></div><ArrowRight size={16} /></button>;
}

function EditorDialog({ editor, defaultDate, close, save, deleteTask }: { editor: Editor; defaultDate: string; close: () => void; save: (event: FormEvent<HTMLFormElement>) => void; deleteTask?: () => void }) {
  const isEdit = "item" in editor && Boolean(editor.item);
  const title = editor.kind === "goal" ? isEdit ? "Edit milestone" : "Add a milestone" : editor.kind === "task" ? isEdit ? "Edit task" : "Add a task" : editor.kind === "plan" ? isEdit ? "Edit your plan" : "Create a plan" : isEdit ? "Edit your vision" : "Add to your vision board";
  const item = "item" in editor ? editor.item : undefined;
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}><div className="editor-modal" role="dialog" aria-modal="true" aria-labelledby="editor-title"><div className="modal-heading"><div><p className="eyebrow">{editor.kind === "plan" ? "A PLAN FOR WHAT’S NEXT" : editor.kind === "vision" ? "KEEP YOUR WHY CLOSE" : editor.kind === "goal" ? "MAKE IT MEASURABLE" : "MAKE TODAY COUNT"}</p><h2 id="editor-title">{title}</h2></div><button className="icon-button modal-close" onClick={close} aria-label="Close dialog"><X size={19} /></button></div>
    <form className="editor-form" onSubmit={save}>
      {editor.kind === "task" && <><label className="form-field"><span>Task title <b>*</b></span><input name="title" autoFocus defaultValue={(item as Task | undefined)?.title} placeholder="What would you like to get done?" required maxLength={120} /></label><label className="form-field"><span>Description <small>Optional</small></span><textarea name="description" rows={2} defaultValue={(item as Task | undefined)?.description} placeholder="Add a little more context…" /></label><div className="form-grid"><label className="form-field"><span>Day <b>*</b></span><input name="date" type="date" defaultValue={(item as Task | undefined)?.date ?? defaultDate} required /></label><label className="form-field"><span>Due date</span><input name="dueDate" type="date" defaultValue={(item as Task | undefined)?.dueDate ?? defaultDate} /></label><label className="form-field"><span>Priority</span><select name="priority" defaultValue={(item as Task | undefined)?.priority ?? "Medium"}><option>High</option><option>Medium</option><option>Low</option></select></label><label className="form-field"><span>Category</span><input name="category" defaultValue={(item as Task | undefined)?.category ?? "Personal"} placeholder="e.g. Work, Wellness" maxLength={30} /></label></div></>}
      {editor.kind === "plan" && <><label className="form-field"><span>Plan title <b>*</b></span><input name="title" autoFocus defaultValue={(item as Plan | undefined)?.title} placeholder="e.g. A more intentional month" required maxLength={100} /></label><div className="form-grid"><label className="form-field"><span>Start date <b>*</b></span><input name="startDate" type="date" defaultValue={(item as Plan | undefined)?.startDate ?? todayISO()} required /></label><label className="form-field"><span>End date <b>*</b></span><input name="endDate" type="date" defaultValue={(item as Plan | undefined)?.endDate ?? shiftDate(todayISO(), 30)} required /></label></div><label className="form-field"><span>Main objective</span><input name="objective" defaultValue={(item as Plan | undefined)?.objective} placeholder="What does success look like?" maxLength={180} /></label><label className="form-field"><span>Notes <small>Optional</small></span><textarea name="notes" rows={3} defaultValue={(item as Plan | undefined)?.notes} placeholder="A few thoughts to keep you grounded…" /></label><div className="modal-hint"><Sparkles size={15} /> You can add milestones and deadlines after creating your plan.</div></>}
      {editor.kind === "goal" && <><label className="form-field"><span>Milestone <b>*</b></span><input name="title" autoFocus defaultValue={(item as PlanGoal | undefined)?.title} placeholder="A meaningful step toward your goal" required maxLength={120} /></label><label className="form-field"><span>Deadline</span><input name="dueDate" type="date" defaultValue={(item as PlanGoal | undefined)?.dueDate} /></label></>}
      {editor.kind === "vision" && <><label className="form-field"><span>Vision title <b>*</b></span><input name="title" autoFocus defaultValue={(item as VisionCard | undefined)?.title} placeholder="What are you working toward?" required maxLength={100} /></label><label className="form-field"><span>Image URL <small>Optional</small></span><input name="image" type="url" defaultValue={(item as VisionCard | undefined)?.image.startsWith("storage:") || (item as VisionCard | undefined)?.image.startsWith("data:") ? "" : (item as VisionCard | undefined)?.image} placeholder="https://…" /><small className="field-note">Or upload a JPG, PNG, or WebP image up to 5 MB. Uploads use your private Supabase Storage bucket when signed in.</small><input name="imageFile" type="file" accept="image/jpeg,image/png,image/webp" /></label><label className="form-field"><span>Description</span><textarea name="description" rows={2} defaultValue={(item as VisionCard | undefined)?.description} placeholder="Describe the future you’re imagining…" maxLength={300} /></label><div className="form-grid"><label className="form-field"><span>Category</span><select name="category" defaultValue={(item as VisionCard | undefined)?.category ?? "Personal Growth"}>{["Career", "Education", "Fitness", "Finance", "Personal Growth", "Travel", "Lifestyle", "Other"].map((category) => <option key={category}>{category}</option>)}</select></label><label className="form-field"><span>Target date</span><input name="targetDate" type="date" defaultValue={(item as VisionCard | undefined)?.targetDate} /></label></div><label className="form-field"><span>Affirmation <small>Optional</small></span><input name="affirmation" defaultValue={(item as VisionCard | undefined)?.affirmation} placeholder="A reminder you want to hear…" maxLength={140} /></label><label className="form-field"><span>Progress</span><select name="status" defaultValue={(item as VisionCard | undefined)?.status ?? "Not started"}><option>Not started</option><option>In progress</option><option>Achieved</option></select></label></>}
      <div className="modal-footer">{deleteTask && <button type="button" className="button button-danger-ghost" onClick={deleteTask}><Trash2 size={15} /> Delete</button>}<span className="modal-footer-spacer" /><button type="button" className="button button-outline" onClick={close}>Cancel</button><button type="submit" className="button button-primary">{isEdit ? "Save changes" : editor.kind === "task" ? "Add task" : editor.kind === "plan" ? "Create plan" : editor.kind === "goal" ? "Add milestone" : "Add vision"}<ArrowRight size={15} /></button></div>
    </form>
  </div></div>;
}
