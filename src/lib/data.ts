export type Priority = "High" | "Medium" | "Low";
export type VisionStatus = "Not started" | "In progress" | "Achieved";

export type Task = {
  id: string;
  title: string;
  description: string;
  date: string;
  dueDate: string;
  priority: Priority;
  category: string;
  done: boolean;
  order: number;
};

export type PlanGoal = {
  id: string;
  title: string;
  dueDate: string;
  done: boolean;
};

export type Plan = {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  objective: string;
  notes: string;
  archived: boolean;
  goals: PlanGoal[];
};

export type VisionCard = {
  id: string;
  title: string;
  image: string;
  description: string;
  category: string;
  targetDate: string;
  affirmation: string;
  status: VisionStatus;
  pinned: boolean;
};

export type DocumentRecord = {
  id: string;
  title: string;
  fileName: string;
  priority?: Priority;
  category: string;
  notes: string;
  size: number;
  mimeType: string;
  uploadedAt: string;
  storageKey: string;
};

export const isPriority = (value: unknown): value is Priority =>
  value === "High" || value === "Medium" || value === "Low";

export type WorkspaceData = {
  tasks: Task[];
  plans: Plan[];
  visions: VisionCard[];
  documents: DocumentRecord[];
  name: string;
  theme: "light" | "dark";
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

export const isWorkspaceData = (value: unknown): value is WorkspaceData => {
  if (!isRecord(value) || !Array.isArray(value.tasks) || !Array.isArray(value.plans) || !Array.isArray(value.visions)) return false;
  const tasksValid = value.tasks.every((task) =>
    isRecord(task) && typeof task.id === "string" && typeof task.title === "string" &&
    typeof task.description === "string" && typeof task.date === "string" &&
    typeof task.dueDate === "string" && ["High", "Medium", "Low"].includes(String(task.priority)) &&
    typeof task.category === "string" && typeof task.done === "boolean" && typeof task.order === "number");
  const plansValid = value.plans.every((plan) =>
    isRecord(plan) && typeof plan.id === "string" && typeof plan.title === "string" &&
    typeof plan.startDate === "string" && typeof plan.endDate === "string" &&
    typeof plan.objective === "string" && typeof plan.notes === "string" &&
    typeof plan.archived === "boolean" && Array.isArray(plan.goals) &&
    plan.goals.every((goal) => isRecord(goal) && typeof goal.id === "string" &&
      typeof goal.title === "string" && typeof goal.dueDate === "string" && typeof goal.done === "boolean"));
  const visionsValid = value.visions.every((card) =>
    isRecord(card) && typeof card.id === "string" && typeof card.title === "string" &&
    typeof card.image === "string" && typeof card.description === "string" &&
    typeof card.category === "string" && typeof card.targetDate === "string" &&
    typeof card.affirmation === "string" &&
    ["Not started", "In progress", "Achieved"].includes(String(card.status)) && typeof card.pinned === "boolean");
  const documentsValid = value.documents === undefined || (Array.isArray(value.documents) && value.documents.every((document) =>
    isRecord(document) && typeof document.id === "string" && typeof document.title === "string" &&
    typeof document.fileName === "string" && typeof document.category === "string" &&
    typeof document.notes === "string" && typeof document.size === "number" &&
    typeof document.mimeType === "string" && typeof document.uploadedAt === "string" &&
    typeof document.storageKey === "string" && (document.priority === undefined || isPriority(document.priority))));
  return tasksValid && plansValid && visionsValid && documentsValid && typeof value.name === "string" &&
    (value.theme === "light" || value.theme === "dark");
};

export const todayISO = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

export const shiftDate = (date: string, amount: number) => {
  const value = new Date(`${date}T12:00:00`);
  value.setDate(value.getDate() + amount);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
};

export const formatDate = (date: string, options?: Intl.DateTimeFormatOptions) => {
  if (!date) return "No date";
  return new Intl.DateTimeFormat("en-US", options ?? { month: "short", day: "numeric" }).format(new Date(`${date}T12:00:00`));
};

export const uid = () => crypto.randomUUID();

export const emptyWorkspace = (): WorkspaceData => ({
  tasks: [],
  plans: [],
  visions: [],
  documents: [],
  name: "",
  theme: "light",
});

export const progressFor = (goals: PlanGoal[]) =>
  goals.length ? Math.round((goals.filter((goal) => goal.done).length / goals.length) * 100) : 0;

export const quotes = [
  "The secret of getting ahead is getting started.",
  "You do not have to see the whole staircase, just take the first step.",
  "Great things are done by a series of small things brought together.",
  "It always seems impossible until it's done.",
  "The future depends on what you do today.",
  "Believe you can and you're halfway there.",
  "How we spend our days is, of course, how we spend our lives.",
];
