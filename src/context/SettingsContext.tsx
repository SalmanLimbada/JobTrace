"use client";

import { createContext, useContext, useEffect, useState, useRef, useCallback, ReactNode } from "react";
import type { CustomFieldDefinition, CustomFieldType } from "@/types/job";
import type { TimeframeFilter } from "@/lib/timeframe";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import { sortCyclesDesc } from "@/lib/jobId";
import { getLocalJobsStorageKey } from "@/lib/demoData";

export type AppTheme = "dark" | "light";

export type FilterStyle = "pills" | "dropdown";

export type CloudSyncStatus = "synced" | "syncing" | "local";

export interface CloudSettingsPayload {
  theme: AppTheme;
  filterStyle?: FilterStyle;
  customFields: CustomFieldDefinition[];
  standardColumns: StandardColumnsSettings;
  showRowNumbers: boolean;
  columnOrder: string[];
  shortcuts: ShortcutSettings;
  statuses: string[];
  extensionSettings: ExtensionSettings;
  timeframe?: TimeframeFilter;
  cycles?: string[];
  activeCycle?: string;
  updatedAt?: string;
}

export interface StandardColumnsSettings {
  company: boolean;
  role: boolean;
  status: boolean;
  appliedDate: boolean;
  url: boolean;
}

export const DEFAULT_STANDARD_COLUMNS: StandardColumnsSettings = {
  company: true,
  role: true,
  status: true,
  appliedDate: true,
  url: true,
};

export const STANDARD_COLUMN_NAMES: Record<keyof StandardColumnsSettings, string> = {
  company: "Company",
  role: "Role",
  status: "Status",
  appliedDate: "Date Applied",
  url: "Posting URL",
};

export interface ShortcutSettings {
  focusSearch: string;
  addJob: string;
}

export const DEFAULT_SHORTCUTS: ShortcutSettings = {
  focusSearch: "/",
  addJob: "n",
};

export const SHORTCUT_LABELS: Record<keyof ShortcutSettings, { label: string; desc: string }> = {
  focusSearch: { label: "Focus Search", desc: "Jump to search bar" },
  addJob: { label: "New Application", desc: "Focus company input in form" },
};

export const DEFAULT_STATUSES: string[] = ["Applied", "Interview", "Offer", "Rejected"];

export const SUGGESTED_STATUSES: string[] = [
  "Other",
  "OA / Assessment",
  "Phone Screen",
  "Technical Screen",
  "Behavioral",
  "Waitlisted",
  "Withdrawn",
];

export const SUGGESTED_FIELDS: Omit<CustomFieldDefinition, "enabled">[] = [
  { id: "notes", name: "Notes", type: "text" },
  { id: "salary", name: "Salary", type: "text" },
  { id: "location", name: "Location", type: "text" },
  { id: "deadlineDate", name: "Next Round / Deadline", type: "date" },
  { id: "referral", name: "Referral / Contact", type: "text" },
  { id: "techStack", name: "Tech Stack", type: "text" },
];

export const DEFAULT_FIELDS: CustomFieldDefinition[] = [
  { id: "salary", name: "Salary", type: "text", enabled: true },
  { id: "location", name: "Location", type: "text", enabled: true },
  { id: "deadlineDate", name: "Next Round / Deadline", type: "date", enabled: false },
];

export const BASE_COLUMN_ORDER = ["company", "role", "status", "appliedDate", "salary", "location", "deadlineDate", "url"];

export type RequirementsDisplayMode = "drawer" | "column";

export const DEFAULT_EXTENSION_TARGET_FIELDS = [
  "company",
  "role",
  "url",
  "location",
  "salary",
  "notes",
  "keyRequirements",
];

export interface ExtensionSettings {
  extractRequirements: boolean;
  requirementsDisplay: RequirementsDisplayMode;
  targetFields: string[];
}

export const DEFAULT_EXTENSION_SETTINGS: ExtensionSettings = {
  extractRequirements: true,
  requirementsDisplay: "drawer",
  targetFields: DEFAULT_EXTENSION_TARGET_FIELDS,
};

interface SettingsContextType {
  theme: AppTheme;
  setTheme: (theme: AppTheme) => void;
  toggleTheme: () => void;
  standardColumns: StandardColumnsSettings;
  toggleStandardColumn: (key: keyof StandardColumnsSettings) => void;
  showRowNumbers: boolean;
  setShowRowNumbers: (show: boolean) => void;
  toggleShowRowNumbers: () => void;
  filterStyle: FilterStyle;
  setFilterStyle: (style: FilterStyle) => void;
  customFields: CustomFieldDefinition[];
  addCustomField: (name: string, type?: CustomFieldType) => void;
  editCustomField: (id: string, newName: string) => boolean;
  removeCustomField: (id: string) => void;
  toggleCustomField: (id: string) => void;
  statuses: string[];
  addStatus: (name: string) => void;
  editStatus: (oldName: string, newName: string) => boolean;
  removeStatus: (name: string) => void;
  moveStatus: (name: string, direction: "up" | "down") => void;
  reorderStatuses: (sourceName: string, targetName: string, side?: "above" | "below" | "left" | "right") => void;
  resetStatuses: () => void;
  columnOrder: string[];
  reorderColumns: (sourceId: string, targetId: string, side?: "left" | "right") => void;
  moveColumn: (id: string, direction: "up" | "down") => void;
  resetColumnOrder: () => void;
  shortcuts: ShortcutSettings;
  updateShortcut: (action: keyof ShortcutSettings, key: string) => void;
  resetShortcuts: () => void;
  extensionSettings: ExtensionSettings;
  updateExtensionSettings: (partial: Partial<ExtensionSettings>) => void;
  timeframe: TimeframeFilter;
  setTimeframe: (timeframe: TimeframeFilter) => void;
  cycles: string[];
  activeCycle: string;
  setActiveCycle: (cycle: string) => void;
  addCycle: (name: string, makeActive?: boolean) => boolean;
  registerCycles: (names: string[]) => void;
  renameCycle: (oldName: string, newName: string) => boolean;
  deleteCycle: (name: string, reassignTo?: string) => boolean;
  cloudSyncStatus: CloudSyncStatus;
  syncToCloud: () => Promise<void>;
  applySettings: (payload: {
    showRowNumbers: boolean;
    standardColumns: StandardColumnsSettings;
    statuses: string[];
    customFields: CustomFieldDefinition[];
    shortcuts: ShortcutSettings;
    extensionSettings?: ExtensionSettings;
  }) => void;
}

const SettingsContext = createContext<SettingsContextType | undefined>(undefined);

const STORAGE_THEME_KEY = "jobtrace_theme";
const STORAGE_FILTER_STYLE_KEY = "jobtrace_filter_style";
const STORAGE_FIELDS_KEY = "jobtrace_custom_fields_v2";
const STORAGE_STANDARD_COLS_KEY = "jobtrace_standard_columns";
const STORAGE_ROW_NUMBERS_KEY = "jobtrace_row_numbers";
const STORAGE_COLUMN_ORDER_KEY = "jobtrace_column_order";
const STORAGE_SHORTCUTS_KEY = "jobtrace_shortcuts";
const STORAGE_STATUSES_KEY = "jobtrace_statuses_v1";
const STORAGE_EXTENSION_SETTINGS_KEY = "jobtrace_extension_settings";
const STORAGE_TIMEFRAME_KEY = "jobtrace_timeframe_filter";
const STORAGE_CYCLES_KEY = "jobtrace_cycles_v1";
const STORAGE_ACTIVE_CYCLE_KEY = "jobtrace_active_cycle_v1";
const STORAGE_SETTINGS_UPDATED_AT_KEY = "jobtrace_settings_updated_at";

export function SettingsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>("local");
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const hydratedUserIdRef = useRef<string | null>(null);

  const [theme, setThemeState] = useState<AppTheme>("dark");
  const [filterStyle, setFilterStyleState] = useState<FilterStyle>("pills");
  const [customFields, setCustomFields] = useState<CustomFieldDefinition[]>(DEFAULT_FIELDS);
  const [standardColumns, setStandardColumns] = useState<StandardColumnsSettings>(DEFAULT_STANDARD_COLUMNS);
  const [showRowNumbers, setShowRowNumbersState] = useState<boolean>(true);
  const [columnOrder, setColumnOrderState] = useState<string[]>(BASE_COLUMN_ORDER);
  const [shortcuts, setShortcutsState] = useState<ShortcutSettings>(DEFAULT_SHORTCUTS);
  const [statuses, setStatusesState] = useState<string[]>(DEFAULT_STATUSES);
  const [extensionSettings, setExtensionSettings] = useState<ExtensionSettings>(DEFAULT_EXTENSION_SETTINGS);
  const [timeframe, setTimeframeState] = useState<TimeframeFilter>({ preset: "all" });
  const [cycles, setCyclesState] = useState<string[]>([]);
  const [activeCycle, setActiveCycleState] = useState<string>("All");

  const latestSettingsRef = useRef<CloudSettingsPayload>({
    theme,
    filterStyle,
    customFields,
    standardColumns,
    showRowNumbers,
    columnOrder,
    shortcuts,
    statuses,
    extensionSettings,
    timeframe,
    cycles,
    activeCycle,
  });

  useEffect(() => {
    latestSettingsRef.current = {
      theme,
      filterStyle,
      customFields,
      standardColumns,
      showRowNumbers,
      columnOrder,
      shortcuts,
      statuses,
      extensionSettings,
      timeframe,
      cycles,
      activeCycle,
    };
  }, [theme, filterStyle, customFields, standardColumns, showRowNumbers, columnOrder, shortcuts, statuses, extensionSettings, timeframe, cycles, activeCycle]);

  const syncToCloud = useCallback(async (customSnapshot?: Partial<CloudSettingsPayload>) => {
    const updatedAt = customSnapshot?.updatedAt || new Date().toISOString();
    try { localStorage.setItem(STORAGE_SETTINGS_UPDATED_AT_KEY, updatedAt); } catch {}
    if (!user) {
      setCloudSyncStatus("local");
      return;
    }
    setCloudSyncStatus("syncing");
    try {
      const payload: CloudSettingsPayload = {
        ...latestSettingsRef.current,
        ...customSnapshot,
        updatedAt,
      };
      const { error } = await supabase.auth.updateUser({
        data: { jobtrace_settings: payload },
      });
      if (error) {
        console.warn("Failed to sync settings to Supabase:", error.message);
        setCloudSyncStatus("local");
      } else {
        setCloudSyncStatus("synced");
      }
    } catch (err) {
      console.warn("Failed to sync settings to Supabase:", err);
      setCloudSyncStatus("local");
    }
  }, [user]);

  useEffect(() => {
    return () => {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    };
  }, []);

  const scheduleCloudSync = useCallback((customSnapshot?: Partial<CloudSettingsPayload>) => {
    try { localStorage.setItem(STORAGE_SETTINGS_UPDATED_AT_KEY, new Date().toISOString()); } catch {}
    if (!user) return;
    setCloudSyncStatus("syncing");
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }
    saveTimeoutRef.current = setTimeout(() => {
      syncToCloud(customSnapshot);
    }, 600);
  }, [user, syncToCloud]);

  // Hydrate settings once per authenticated user session
  useEffect(() => {
    if (!user) {
      hydratedUserIdRef.current = null;
      setCloudSyncStatus("local");
      return;
    }

    if (hydratedUserIdRef.current === user.id) {
      return;
    }
    hydratedUserIdRef.current = user.id;

    const cloudData = user.user_metadata?.jobtrace_settings as CloudSettingsPayload | undefined;
    if (cloudData && typeof cloudData === "object" && Object.keys(cloudData).length > 0) {
      let localUpdatedAt = 0;
      try {
        const rawLocalTs = localStorage.getItem(STORAGE_SETTINGS_UPDATED_AT_KEY);
        if (rawLocalTs) localUpdatedAt = Date.parse(rawLocalTs) || 0;
      } catch {}
      const cloudUpdatedAt = cloudData.updatedAt ? Date.parse(cloudData.updatedAt) || 0 : 0;

      // Never let stale cloud metadata overwrite newer local settings (e.g. a recent cycle switch)
      if (localUpdatedAt > cloudUpdatedAt) {
        syncToCloud();
        return;
      }

      if (cloudData.theme === "light" || cloudData.theme === "dark") {
        setThemeState(cloudData.theme);
        document.documentElement.setAttribute("data-theme", cloudData.theme);
        try { localStorage.setItem(STORAGE_THEME_KEY, cloudData.theme); } catch {}
      }
      if (cloudData.filterStyle === "pills" || cloudData.filterStyle === "dropdown") {
        setFilterStyleState(cloudData.filterStyle);
        try { localStorage.setItem(STORAGE_FILTER_STYLE_KEY, cloudData.filterStyle); } catch {}
      }
      if (Array.isArray(cloudData.customFields)) {
        setCustomFields(cloudData.customFields);
        try { localStorage.setItem(STORAGE_FIELDS_KEY, JSON.stringify(cloudData.customFields)); } catch {}
      }
      if (cloudData.standardColumns && typeof cloudData.standardColumns === "object") {
        setStandardColumns(cloudData.standardColumns);
        try { localStorage.setItem(STORAGE_STANDARD_COLS_KEY, JSON.stringify(cloudData.standardColumns)); } catch {}
      }
      if (typeof cloudData.showRowNumbers === "boolean") {
        setShowRowNumbersState(cloudData.showRowNumbers);
        try { localStorage.setItem(STORAGE_ROW_NUMBERS_KEY, String(cloudData.showRowNumbers)); } catch {}
      }
      if (Array.isArray(cloudData.columnOrder)) {
        setColumnOrderState(cloudData.columnOrder);
        try { localStorage.setItem(STORAGE_COLUMN_ORDER_KEY, JSON.stringify(cloudData.columnOrder)); } catch {}
      }
      if (cloudData.shortcuts && typeof cloudData.shortcuts === "object") {
        setShortcutsState(cloudData.shortcuts);
        try { localStorage.setItem(STORAGE_SHORTCUTS_KEY, JSON.stringify(cloudData.shortcuts)); } catch {}
      }
      if (Array.isArray(cloudData.statuses)) {
        setStatusesState(cloudData.statuses);
        try { localStorage.setItem(STORAGE_STATUSES_KEY, JSON.stringify(cloudData.statuses)); } catch {}
      }
      if (cloudData.extensionSettings && typeof cloudData.extensionSettings === "object") {
        setExtensionSettings(cloudData.extensionSettings);
        try { localStorage.setItem(STORAGE_EXTENSION_SETTINGS_KEY, JSON.stringify(cloudData.extensionSettings)); } catch {}
      }
      if (cloudData.timeframe && typeof cloudData.timeframe === "object") {
        setTimeframeState(cloudData.timeframe);
        try { localStorage.setItem(STORAGE_TIMEFRAME_KEY, JSON.stringify(cloudData.timeframe)); } catch {}
      }
      if (Array.isArray(cloudData.cycles)) {
        const merged = sortCyclesDesc(Array.from(new Set(cloudData.cycles.filter(Boolean))));
        setCyclesState(merged);
        try { localStorage.setItem(STORAGE_CYCLES_KEY, JSON.stringify(merged)); } catch {}
      }
      if (typeof cloudData.activeCycle === "string") {
        setActiveCycleState(cloudData.activeCycle);
        try { localStorage.setItem(STORAGE_ACTIVE_CYCLE_KEY, cloudData.activeCycle); } catch {}
      }
      setCloudSyncStatus("synced");
      window.dispatchEvent(new Event("jobtrace_settings_updated"));
    } else {
      // First login with no cloud settings yet: backup current settings to cloud
      syncToCloud();
    }
  }, [user, syncToCloud]);

  useEffect(() => {
    try {
      // Filter Style
      const savedFilterStyle = localStorage.getItem(STORAGE_FILTER_STYLE_KEY);
      if (savedFilterStyle === "pills" || savedFilterStyle === "dropdown") {
        setFilterStyleState(savedFilterStyle);
      }
      // Timeframe Filter
      const savedTimeframe = localStorage.getItem(STORAGE_TIMEFRAME_KEY);
      if (savedTimeframe) {
        try {
          const parsed = JSON.parse(savedTimeframe);
          if (parsed && typeof parsed.preset === "string") {
            setTimeframeState(parsed);
          }
        } catch {}
      }
      // Cycles (merge any cycles found in cached applications so Settings always matches Dashboard/Analytics)
      const cycleSet = new Set<string>();
      const savedCycles = localStorage.getItem(STORAGE_CYCLES_KEY);
      if (savedCycles) {
        try {
          const parsed = JSON.parse(savedCycles);
          if (Array.isArray(parsed)) {
            parsed.forEach((c) => {
              if (typeof c === "string" && c.trim() && c.trim().toLowerCase() !== "all") {
                cycleSet.add(c.trim());
              }
            });
          }
        } catch {}
      }
      const cachedAppsRaw = localStorage.getItem("jobtrace_cached_applications");
      if (cachedAppsRaw) {
        try {
          const parsedApps = JSON.parse(cachedAppsRaw);
          if (Array.isArray(parsedApps)) {
            parsedApps.forEach((app: { cycle?: string; customFields?: { cycle?: string } }) => {
              const c = (app?.cycle || app?.customFields?.cycle || "").trim();
              if (c && c.toLowerCase() !== "all") cycleSet.add(c);
            });
          }
        } catch {}
      }
      if (cycleSet.size > 0) {
        const sorted = sortCyclesDesc(Array.from(cycleSet));
        setCyclesState(sorted);
        try { localStorage.setItem(STORAGE_CYCLES_KEY, JSON.stringify(sorted)); } catch {}
      }
      const savedActiveCycle = localStorage.getItem(STORAGE_ACTIVE_CYCLE_KEY);
      if (savedActiveCycle) {
        setActiveCycleState(savedActiveCycle);
      }
      // Extension Settings
      const savedExt = localStorage.getItem(STORAGE_EXTENSION_SETTINGS_KEY);
      if (savedExt) {
        try {
          const parsed = JSON.parse(savedExt);
          const merged = { ...DEFAULT_EXTENSION_SETTINGS, ...parsed };
          if (merged.extractRequirements === false && Array.isArray(merged.targetFields)) {
            merged.targetFields = merged.targetFields.filter((id: string) => id !== "keyRequirements");
          } else if (merged.extractRequirements === true && Array.isArray(merged.targetFields)) {
            if (!merged.targetFields.includes("keyRequirements")) {
              merged.targetFields = [...merged.targetFields, "keyRequirements"];
            }
          }
          setExtensionSettings(merged);
        } catch {}
      }
      // Statuses
      const savedStatuses = localStorage.getItem(STORAGE_STATUSES_KEY);
      if (savedStatuses) {
        const parsed = JSON.parse(savedStatuses);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setStatusesState(parsed);
        }
      }
      // Theme
      const savedTheme = localStorage.getItem(STORAGE_THEME_KEY);
      const activeTheme: AppTheme = savedTheme === "light" ? "light" : "dark";
      setThemeState(activeTheme);
      document.documentElement.setAttribute("data-theme", activeTheme);

      // Standard Columns
      const savedStandardCols = localStorage.getItem(STORAGE_STANDARD_COLS_KEY);
      if (savedStandardCols) {
        const parsed = JSON.parse(savedStandardCols);
        if ("notes" in parsed) {
          delete parsed.notes;
          localStorage.setItem(STORAGE_STANDARD_COLS_KEY, JSON.stringify(parsed));
        }
        setStandardColumns({
          ...DEFAULT_STANDARD_COLUMNS,
          ...parsed,
        });
      }

      // Row Numbers
      const savedRowNumbers = localStorage.getItem(STORAGE_ROW_NUMBERS_KEY);
      if (savedRowNumbers !== null) {
        setShowRowNumbersState(savedRowNumbers === "true");
      }

      // Shortcuts
      const savedShortcuts = localStorage.getItem(STORAGE_SHORTCUTS_KEY);
      if (savedShortcuts) {
        try {
          const parsed = JSON.parse(savedShortcuts);
          setShortcutsState({
            focusSearch: parsed.focusSearch || DEFAULT_SHORTCUTS.focusSearch,
            addJob: parsed.addJob || DEFAULT_SHORTCUTS.addJob,
          });
        } catch {}
      }

      // Custom Fields
      let loadedFields = DEFAULT_FIELDS;
      const savedFields = localStorage.getItem(STORAGE_FIELDS_KEY);
      if (savedFields) {
        loadedFields = JSON.parse(savedFields);
        setCustomFields(loadedFields);
      } else {
        const oldCols = localStorage.getItem("jobtrace_columns");
        if (oldCols) {
          try {
            const parsed = JSON.parse(oldCols);
            const migrated: CustomFieldDefinition[] = [
              { id: "salary", name: "Salary", type: "text", enabled: !!parsed.salary },
              { id: "location", name: "Location", type: "text", enabled: !!parsed.location },
              { id: "deadlineDate", name: "Next Round / Deadline", type: "date", enabled: !!parsed.deadlineDate },
            ];
            loadedFields = migrated;
            setCustomFields(migrated);
            localStorage.setItem(STORAGE_FIELDS_KEY, JSON.stringify(migrated));
          } catch {
            setCustomFields(DEFAULT_FIELDS);
          }
        } else {
          setCustomFields(DEFAULT_FIELDS);
        }
      }

      // Column Order
      const savedOrder = localStorage.getItem(STORAGE_COLUMN_ORDER_KEY);
      if (savedOrder) {
        const parsed = JSON.parse(savedOrder) as string[];
        // Ensure any new custom field is included and deprecated columns like notes are excluded
        const full = parsed.filter((c) => c !== "notes");
        loadedFields.forEach((f) => {
          if (!full.includes(f.id)) full.push(f.id);
        });
        setColumnOrderState(full);
      } else {
        const allIds = [...BASE_COLUMN_ORDER];
        loadedFields.forEach((f) => {
          if (!allIds.includes(f.id)) allIds.push(f.id);
        });
        setColumnOrderState(allIds);
      }
    } catch {
      // Ignore localStorage errors
    }
  }, []);

  const setTheme = (newTheme: AppTheme) => {
    setThemeState(newTheme);
    document.documentElement.classList.add("theme-transitioning");
    document.documentElement.setAttribute("data-theme", newTheme);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        document.documentElement.classList.remove("theme-transitioning");
      });
    });
    try {
      localStorage.setItem(STORAGE_THEME_KEY, newTheme);
    } catch {}
    scheduleCloudSync({ theme: newTheme });
  };

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
  };

  const setShowRowNumbers = (show: boolean) => {
    setShowRowNumbersState(show);
    try {
      localStorage.setItem(STORAGE_ROW_NUMBERS_KEY, String(show));
    } catch {}
    scheduleCloudSync({ showRowNumbers: show });
  };

  const toggleShowRowNumbers = () => {
    setShowRowNumbers(!showRowNumbers);
  };

  const setFilterStyle = (style: FilterStyle) => {
    setFilterStyleState(style);
    try {
      localStorage.setItem(STORAGE_FILTER_STYLE_KEY, style);
      window.dispatchEvent(new Event("jobtrace_settings_updated"));
    } catch {}
    scheduleCloudSync({ filterStyle: style });
  };

  const toggleStandardColumn = (key: keyof StandardColumnsSettings) => {
    const updated = {
      ...standardColumns,
      [key]: !standardColumns[key],
    };
    setStandardColumns(updated);
    try {
      localStorage.setItem(STORAGE_STANDARD_COLS_KEY, JSON.stringify(updated));
      window.dispatchEvent(new Event("jobtrace_settings_updated"));
    } catch {}
    scheduleCloudSync({ standardColumns: updated });
  };

  const saveFields = (fields: CustomFieldDefinition[]) => {
    setCustomFields(fields);
    try {
      localStorage.setItem(STORAGE_FIELDS_KEY, JSON.stringify(fields));
      window.dispatchEvent(new Event("jobtrace_settings_updated"));
    } catch {}

    // Make sure columnOrder has any new field
    const nextOrder = [...columnOrder];
    fields.forEach((f) => {
      if (!nextOrder.includes(f.id)) nextOrder.push(f.id);
    });
    setColumnOrderState(nextOrder);
    try {
      localStorage.setItem(STORAGE_COLUMN_ORDER_KEY, JSON.stringify(nextOrder));
    } catch {}
    scheduleCloudSync({ customFields: fields, columnOrder: nextOrder });
  };

  const addCustomField = (name: string, type: CustomFieldType = "text") => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const cleanId = trimmed.toLowerCase().replace(/[^a-z0-9]/g, "_");
    const id = cleanId || `field_${Date.now()}`;

    if (customFields.some((f) => f.id === id || f.name.toLowerCase() === trimmed.toLowerCase())) {
      saveFields(
        customFields.map((f) => (f.id === id ? { ...f, enabled: true } : f))
      );
      return;
    }

    const newField: CustomFieldDefinition = {
      id,
      name: trimmed,
      type,
      enabled: true,
    };
    saveFields([...customFields, newField]);
  };

  const editCustomField = (id: string, newName: string): boolean => {
    const trimmed = newName.trim();
    if (!trimmed) return false;
    const exists = customFields.some(
      (f) => f.id !== id && f.name.toLowerCase() === trimmed.toLowerCase()
    );
    if (exists) return false;
    const updated = customFields.map((f) => (f.id === id ? { ...f, name: trimmed } : f));
    saveFields(updated);
    return true;
  };

  const removeCustomField = (id: string) => {
    const nextFields = customFields.filter((f) => f.id !== id);
    const nextOrder = columnOrder.filter((c) => c !== id);
    setCustomFields(nextFields);
    setColumnOrderState(nextOrder);
    try {
      localStorage.setItem(STORAGE_FIELDS_KEY, JSON.stringify(nextFields));
      localStorage.setItem(STORAGE_COLUMN_ORDER_KEY, JSON.stringify(nextOrder));
      window.dispatchEvent(new Event("jobtrace_settings_updated"));
    } catch {}
    scheduleCloudSync({ customFields: nextFields, columnOrder: nextOrder });
  };

  const toggleCustomField = (id: string) => {
    saveFields(
      customFields.map((f) => (f.id === id ? { ...f, enabled: !f.enabled } : f))
    );
  };

  const reorderColumns = (sourceId: string, targetId: string, side: "left" | "right" = "left") => {
    if (sourceId === targetId) return;
    const sourceIdx = columnOrder.indexOf(sourceId);
    if (sourceIdx === -1) return;
    const next = [...columnOrder];
    const [moved] = next.splice(sourceIdx, 1);
    const targetIdx = next.indexOf(targetId);
    if (targetIdx === -1) return;
    const insertIdx = side === "left" ? targetIdx : targetIdx + 1;
    next.splice(insertIdx, 0, moved);
    setColumnOrderState(next);
    try {
      localStorage.setItem(STORAGE_COLUMN_ORDER_KEY, JSON.stringify(next));
    } catch {}
    scheduleCloudSync({ columnOrder: next });
  };

  const moveColumn = (id: string, direction: "up" | "down") => {
    const idx = columnOrder.indexOf(id);
    if (idx === -1) return;
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= columnOrder.length) return;
    const next = [...columnOrder];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    setColumnOrderState(next);
    try {
      localStorage.setItem(STORAGE_COLUMN_ORDER_KEY, JSON.stringify(next));
    } catch {}
    scheduleCloudSync({ columnOrder: next });
  };

  const resetColumnOrder = () => {
    const defaultIds = [...BASE_COLUMN_ORDER];
    customFields.forEach((f) => {
      if (!defaultIds.includes(f.id)) defaultIds.push(f.id);
    });
    setColumnOrderState(defaultIds);
    try {
      localStorage.removeItem(STORAGE_COLUMN_ORDER_KEY);
    } catch {}
    scheduleCloudSync({ columnOrder: defaultIds });
  };

  const updateShortcut = (action: keyof ShortcutSettings, key: string) => {
    const updated = { ...shortcuts, [action]: key.toLowerCase() };
    setShortcutsState(updated);
    try {
      localStorage.setItem(STORAGE_SHORTCUTS_KEY, JSON.stringify(updated));
    } catch {}
    scheduleCloudSync({ shortcuts: updated });
  };

  const resetShortcuts = () => {
    setShortcutsState(DEFAULT_SHORTCUTS);
    try {
      localStorage.removeItem(STORAGE_SHORTCUTS_KEY);
    } catch {}
    scheduleCloudSync({ shortcuts: DEFAULT_SHORTCUTS });
  };

  const addStatus = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const exists = statuses.some((s) => s.toLowerCase() === trimmed.toLowerCase());
    if (exists) return;
    const next = [...statuses, trimmed];
    setStatusesState(next);
    try {
      localStorage.setItem(STORAGE_STATUSES_KEY, JSON.stringify(next));
    } catch {}
    scheduleCloudSync({ statuses: next });
  };

  const editStatus = (oldName: string, newName: string): boolean => {
    const trimmed = newName.trim();
    if (!trimmed) return false;
    if (trimmed === oldName) return true;
    const exists = statuses.some(
      (s) => s.toLowerCase() !== oldName.toLowerCase() && s.toLowerCase() === trimmed.toLowerCase()
    );
    if (exists) return false;

    const next = statuses.map((s) => (s === oldName ? trimmed : s));
    setStatusesState(next);
    try {
      localStorage.setItem(STORAGE_STATUSES_KEY, JSON.stringify(next));
    } catch {}
    scheduleCloudSync({ statuses: next });

    // Migrate existing applications in guest/demo localStorage if present
    try {
      const guestKey = getLocalJobsStorageKey();
      const guestData = localStorage.getItem(guestKey);
      if (guestData) {
        const parsed = JSON.parse(guestData);
        let hasChanges = false;
        for (const id in parsed) {
          if (parsed[id]?.status === oldName) {
            parsed[id].status = trimmed;
            hasChanges = true;
          }
        }
        if (hasChanges) {
          localStorage.setItem(guestKey, JSON.stringify(parsed));
        }
      }
    } catch (e) {
      console.warn("Failed to migrate guest applications for renamed status:", e);
    }

    // Migrate existing applications in Supabase if authenticated
    if (user) {
      Promise.resolve(
        supabase
          .from("applications")
          .update({ status: trimmed })
          .eq("status", oldName)
          .eq("user_id", user.id)
      )
        .then(({ error }) => {
          if (error) {
            console.error("Failed to migrate renamed status in database:", error.message);
          }
        })
        .catch((err: unknown) => {
          console.error("Failed to migrate renamed status in database:", err);
        });
    }

    // Dispatch events to notify other components/tabs
    try {
      window.dispatchEvent(new Event("jobtrace_settings_updated"));
      window.dispatchEvent(
        new CustomEvent("jobtrace_status_renamed", {
          detail: { oldStatus: oldName, newStatus: trimmed },
        })
      );
    } catch {}

    return true;
  };

  const removeStatus = (name: string) => {
    if (statuses.length <= 1) return;
    const next = statuses.filter((s) => s.toLowerCase() !== name.toLowerCase());
    setStatusesState(next);
    try {
      localStorage.setItem(STORAGE_STATUSES_KEY, JSON.stringify(next));
    } catch {}
    scheduleCloudSync({ statuses: next });
  };

  const moveStatus = (name: string, direction: "up" | "down") => {
    const idx = statuses.indexOf(name);
    if (idx === -1) return;
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= statuses.length) return;
    const next = [...statuses];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    setStatusesState(next);
    try {
      localStorage.setItem(STORAGE_STATUSES_KEY, JSON.stringify(next));
    } catch {}
    scheduleCloudSync({ statuses: next });
  };

  const reorderStatuses = (
    sourceName: string,
    targetName: string,
    side: "above" | "below" | "left" | "right" = "above"
  ) => {
    if (sourceName === targetName) return;
    const sourceIdx = statuses.indexOf(sourceName);
    if (sourceIdx === -1) return;
    const next = [...statuses];
    const [moved] = next.splice(sourceIdx, 1);
    const targetIdx = next.indexOf(targetName);
    if (targetIdx === -1) return;
    const insertIdx = side === "above" || side === "left" ? targetIdx : targetIdx + 1;
    next.splice(insertIdx, 0, moved);
    setStatusesState(next);
    try {
      localStorage.setItem(STORAGE_STATUSES_KEY, JSON.stringify(next));
    } catch {}
    scheduleCloudSync({ statuses: next });
  };

  const resetStatuses = () => {
    setStatusesState(DEFAULT_STATUSES);
    try {
      localStorage.removeItem(STORAGE_STATUSES_KEY);
    } catch {}
    scheduleCloudSync({ statuses: DEFAULT_STATUSES });
  };

  const applySettings = (payload: {
    showRowNumbers: boolean;
    standardColumns: StandardColumnsSettings;
    statuses: string[];
    customFields: CustomFieldDefinition[];
    shortcuts: ShortcutSettings;
    extensionSettings?: ExtensionSettings;
  }) => {
    setShowRowNumbersState(payload.showRowNumbers);
    setStandardColumns(payload.standardColumns);
    setStatusesState(payload.statuses);
    setCustomFields(payload.customFields);
    setShortcutsState(payload.shortcuts);

    const nextOrder = [...columnOrder].filter(
      (c) =>
        BASE_COLUMN_ORDER.includes(c) ||
        payload.customFields.some((f) => f.id === c)
    );
    payload.customFields.forEach((f) => {
      if (!nextOrder.includes(f.id)) nextOrder.push(f.id);
    });
    setColumnOrderState(nextOrder);

    try {
      localStorage.setItem(STORAGE_ROW_NUMBERS_KEY, String(payload.showRowNumbers));
      localStorage.setItem(STORAGE_STANDARD_COLS_KEY, JSON.stringify(payload.standardColumns));
      localStorage.setItem(STORAGE_STATUSES_KEY, JSON.stringify(payload.statuses));
      localStorage.setItem(STORAGE_FIELDS_KEY, JSON.stringify(payload.customFields));
      localStorage.setItem(STORAGE_SHORTCUTS_KEY, JSON.stringify(payload.shortcuts));
      localStorage.setItem(STORAGE_COLUMN_ORDER_KEY, JSON.stringify(nextOrder));
      if (payload.extensionSettings) {
        setExtensionSettings(payload.extensionSettings);
        localStorage.setItem(STORAGE_EXTENSION_SETTINGS_KEY, JSON.stringify(payload.extensionSettings));
      }
    } catch {}

    scheduleCloudSync({
      showRowNumbers: payload.showRowNumbers,
      standardColumns: payload.standardColumns,
      statuses: payload.statuses,
      customFields: payload.customFields,
      shortcuts: payload.shortcuts,
      columnOrder: nextOrder,
      extensionSettings: payload.extensionSettings || extensionSettings,
    });
  };

  const updateExtensionSettings = (partial: Partial<ExtensionSettings>) => {
    setExtensionSettings((prev) => {
      const next = { ...prev, ...partial, updatedAt: Date.now() };

      // Keep extractRequirements and targetFields["keyRequirements"] in sync
      if (partial.extractRequirements !== undefined) {
        const curTargets = next.targetFields || DEFAULT_EXTENSION_TARGET_FIELDS;
        if (partial.extractRequirements) {
          if (!curTargets.includes("keyRequirements")) {
            next.targetFields = [...curTargets, "keyRequirements"];
          }
        } else {
          next.targetFields = curTargets.filter((id) => id !== "keyRequirements");
        }
      } else if (partial.targetFields !== undefined) {
        next.extractRequirements = partial.targetFields.includes("keyRequirements");
      }

      try {
        localStorage.setItem(STORAGE_EXTENSION_SETTINGS_KEY, JSON.stringify(next));
        window.dispatchEvent(new Event("jobtrace_settings_updated"));
      } catch {}
      scheduleCloudSync({ extensionSettings: next });
      return next;
    });
  };

  useEffect(() => {
    const handleSync = (e: Event) => {
      const customEvent = e as CustomEvent<Partial<ExtensionSettings>>;
      const detail = customEvent.detail;
      if (detail && typeof detail === "object") {
        const merged: ExtensionSettings = {
          ...latestSettingsRef.current.extensionSettings,
          ...detail,
        };
        setExtensionSettings(merged);
        try {
          localStorage.setItem(STORAGE_EXTENSION_SETTINGS_KEY, JSON.stringify(merged));
        } catch {}
        scheduleCloudSync({ extensionSettings: merged });
      }
    };

    window.addEventListener("jobtrace_extension_settings_sync", handleSync);
    return () => {
      window.removeEventListener("jobtrace_extension_settings_sync", handleSync);
    };
  }, [scheduleCloudSync]);

  const setTimeframe = (tf: TimeframeFilter) => {
    setTimeframeState(tf);
    try {
      localStorage.setItem(STORAGE_TIMEFRAME_KEY, JSON.stringify(tf));
    } catch {}
    scheduleCloudSync({ timeframe: tf });
  };

  const setActiveCycle = (cycle: string) => {
    setActiveCycleState(cycle);
    latestSettingsRef.current = { ...latestSettingsRef.current, activeCycle: cycle };
    try {
      localStorage.setItem(STORAGE_ACTIVE_CYCLE_KEY, cycle);
      localStorage.setItem(STORAGE_SETTINGS_UPDATED_AT_KEY, new Date().toISOString());
      window.dispatchEvent(new Event("jobtrace_settings_updated"));
    } catch {}
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }
    void syncToCloud({ activeCycle: cycle });
  };

  const registerCycles = useCallback((names: string[]) => {
    const incoming = names
      .map((n) => (typeof n === "string" ? n.trim() : ""))
      .filter((n) => n.length > 0 && n.toLowerCase() !== "all");
    if (incoming.length === 0) return;

    setCyclesState((prev) => {
      const existingLower = new Set(prev.map((c) => c.toLowerCase()));
      const additions = Array.from(new Set(incoming)).filter((n) => !existingLower.has(n.toLowerCase()));
      if (additions.length === 0) {
        const sortedPrev = sortCyclesDesc(prev);
        if (sortedPrev.every((c, i) => c === prev[i])) return prev;
        return sortedPrev;
      }

      const next = sortCyclesDesc([...prev, ...additions]);
      latestSettingsRef.current = { ...latestSettingsRef.current, cycles: next };
      try {
        localStorage.setItem(STORAGE_CYCLES_KEY, JSON.stringify(next));
        localStorage.setItem(STORAGE_SETTINGS_UPDATED_AT_KEY, new Date().toISOString());
        window.dispatchEvent(new Event("jobtrace_settings_updated"));
      } catch {}
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
      void syncToCloud({ cycles: next });
      return next;
    });
  }, [syncToCloud]);

  const addCycle = (name: string, makeActive: boolean = false): boolean => {
    const trimmed = name.trim();
    if (!trimmed) return false;
    if (trimmed.toLowerCase() === "all") return false;
    const exists = cycles.some((c) => c.toLowerCase() === trimmed.toLowerCase());
    if (exists) return false;

    const next = sortCyclesDesc([...cycles, trimmed]);
    setCyclesState(next);
    if (makeActive) {
      setActiveCycleState(trimmed);
    }
    latestSettingsRef.current = {
      ...latestSettingsRef.current,
      cycles: next,
      ...(makeActive ? { activeCycle: trimmed } : {}),
    };
    try {
      localStorage.setItem(STORAGE_CYCLES_KEY, JSON.stringify(next));
      if (makeActive) {
        localStorage.setItem(STORAGE_ACTIVE_CYCLE_KEY, trimmed);
      }
      localStorage.setItem(STORAGE_SETTINGS_UPDATED_AT_KEY, new Date().toISOString());
      window.dispatchEvent(new Event("jobtrace_settings_updated"));
    } catch {}
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }
    void syncToCloud(makeActive ? { cycles: next, activeCycle: trimmed } : { cycles: next });
    return true;
  };

  const migrateCycleInSupabase = useCallback(
    async (oldCycle: string, newCycle?: string) => {
      if (!user) return;
      try {
        const { data, error } = await supabase
          .from("applications")
          .select("id, custom_fields")
          .eq("user_id", user.id)
          .filter("custom_fields->>cycle", "eq", oldCycle);
        if (error || !data || data.length === 0) return;

        const targetCycle = newCycle && newCycle !== "All" ? newCycle : null;
        const CHUNK_SIZE = 25;
        for (let i = 0; i < data.length; i += CHUNK_SIZE) {
          const chunk = data.slice(i, i + CHUNK_SIZE);
          await Promise.all(
            chunk.map(async (row) => {
              const cf =
                row.custom_fields && typeof row.custom_fields === "object"
                  ? { ...(row.custom_fields as Record<string, unknown>) }
                  : {};
              if (targetCycle) cf.cycle = targetCycle;
              else delete cf.cycle;
              await supabase
                .from("applications")
                .update({ custom_fields: cf })
                .eq("id", row.id)
                .eq("user_id", user.id);
            })
          );
        }
      } catch (err) {
        console.error("Failed to migrate cycle in database:", err);
      }
    },
    [user]
  );

  const renameCycle = (oldName: string, newName: string): boolean => {
    const trimmed = newName.trim();
    if (!trimmed) return false;
    if (trimmed.toLowerCase() === "all") return false;
    if (trimmed === oldName) return true;
    const exists = cycles.some((c) => c.toLowerCase() !== oldName.toLowerCase() && c.toLowerCase() === trimmed.toLowerCase());
    if (exists) return false;

    const next = sortCyclesDesc(cycles.map((c) => (c === oldName ? trimmed : c)));
    setCyclesState(next);

    const nextActive = activeCycle === oldName ? trimmed : activeCycle;
    setActiveCycleState(nextActive);
    latestSettingsRef.current = { ...latestSettingsRef.current, cycles: next, activeCycle: nextActive };

    try {
      localStorage.setItem(STORAGE_CYCLES_KEY, JSON.stringify(next));
      localStorage.setItem(STORAGE_ACTIVE_CYCLE_KEY, nextActive);
      localStorage.setItem(STORAGE_SETTINGS_UPDATED_AT_KEY, new Date().toISOString());
    } catch {}
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }
    void syncToCloud({ cycles: next, activeCycle: nextActive });

    // Migrate applications in guest/demo localStorage
    try {
      const guestKey = getLocalJobsStorageKey();
      const guestData = localStorage.getItem(guestKey);
      if (guestData) {
        const parsed = JSON.parse(guestData);
        let changed = false;
        for (const id in parsed) {
          if (parsed[id]?.cycle === oldName) {
            parsed[id].cycle = trimmed;
            changed = true;
          }
        }
        if (changed) {
          localStorage.setItem(guestKey, JSON.stringify(parsed));
        }
      }
    } catch {}

    // Migrate existing applications in Supabase if authenticated
    void migrateCycleInSupabase(oldName, trimmed);

    // Notify listeners to update active jobs
    try {
      window.dispatchEvent(
        new CustomEvent("jobtrace_cycle_renamed", {
          detail: { oldCycle: oldName, newCycle: trimmed },
        })
      );
      window.dispatchEvent(new Event("jobtrace_settings_updated"));
    } catch {}

    return true;
  };

  const deleteCycle = (name: string, reassignTo?: string): boolean => {
    const next = cycles.filter((c) => c !== name);
    setCyclesState(next);

    const nextActive = activeCycle === name ? "All" : activeCycle;
    setActiveCycleState(nextActive);
    latestSettingsRef.current = { ...latestSettingsRef.current, cycles: next, activeCycle: nextActive };

    try {
      localStorage.setItem(STORAGE_CYCLES_KEY, JSON.stringify(next));
      localStorage.setItem(STORAGE_ACTIVE_CYCLE_KEY, nextActive);
      localStorage.setItem(STORAGE_SETTINGS_UPDATED_AT_KEY, new Date().toISOString());
    } catch {}
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }
    void syncToCloud({ cycles: next, activeCycle: nextActive });

    // Migrate applications in guest/demo localStorage if reassigning
    try {
      const guestKey = getLocalJobsStorageKey();
      const guestData = localStorage.getItem(guestKey);
      if (guestData) {
        const parsed = JSON.parse(guestData);
        let changed = false;
        for (const id in parsed) {
          if (parsed[id]?.cycle === name) {
            parsed[id].cycle = reassignTo && reassignTo !== "All" ? reassignTo : undefined;
            changed = true;
          }
        }
        if (changed) {
          localStorage.setItem(guestKey, JSON.stringify(parsed));
        }
      }
    } catch {}

    // Migrate existing applications in Supabase if authenticated
    void migrateCycleInSupabase(name, reassignTo);

    try {
      window.dispatchEvent(
        new CustomEvent("jobtrace_cycle_deleted", {
          detail: { deletedCycle: name, reassignTo: reassignTo || "" },
        })
      );
      window.dispatchEvent(new Event("jobtrace_settings_updated"));
    } catch {}

    return true;
  };

  return (
    <SettingsContext.Provider
      value={{
        theme,
        setTheme,
        toggleTheme,
        standardColumns,
        toggleStandardColumn,
        showRowNumbers,
        setShowRowNumbers,
        toggleShowRowNumbers,
        filterStyle,
        setFilterStyle,
        customFields,
        addCustomField,
        editCustomField,
        removeCustomField,
        toggleCustomField,
        statuses,
        addStatus,
        editStatus,
        removeStatus,
        moveStatus,
        reorderStatuses,
        resetStatuses,
        columnOrder,
        reorderColumns,
        moveColumn,
        resetColumnOrder,
        shortcuts,
        updateShortcut,
        resetShortcuts,
        extensionSettings,
        updateExtensionSettings,
        timeframe,
        setTimeframe,
        cycles,
        activeCycle,
        setActiveCycle,
        addCycle,
        registerCycles,
        renameCycle,
        deleteCycle,
        applySettings,
        cloudSyncStatus,
        syncToCloud,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const context = useContext(SettingsContext);
  if (!context) {
    throw new Error("useSettings must be used within a SettingsProvider");
  }
  return context;
}
