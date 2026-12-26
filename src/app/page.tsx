"use client";
import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import type { ApplicationStatus, JobApplication, StatusHistoryEntry } from "@/types/job";
import StatsBanner from "@/components/StatsBanner";
import JobForm, { type NewJobPayload } from "@/components/JobForm";
import JobTable from "@/components/JobTable";
import JobBoard from "@/components/JobBoard";
import Navbar from "@/components/Navbar";
import AuthModal from "@/components/AuthModal";
import ScrollNav from "@/components/ScrollNav";
import TimeframeFilterBar from "@/components/TimeframeFilter";
import { type TimeframeFilter, isJobInTimeframe } from "@/lib/timeframe";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import { useSettings } from "@/context/SettingsContext";
import { extractJobIdFromUrl, getLocalDateString, sortCyclesDesc } from "@/lib/jobId";
import {
  DEMO_JOBS_KEY,
  GUEST_STORAGE_KEY,
  enterDemoMode,
  exitDemoMode,
  getDemoCycles,
  getLocalJobsStorageKey,
  hasDemoQueryParam,
  isDemoMode,
  loadDemoJobs,
  resetDemoMode,
} from "@/lib/demoData";

const VIEW_MODE_KEY = "jobtrace_view_mode";

export default function Home() {
  const { user, isLoading: isAuthLoading } = useAuth();
  const { timeframe, setTimeframe, cycles, activeCycle, setActiveCycle, addCycle, registerCycles } = useSettings();
  const [viewMode, setViewMode] = useState<"table" | "board">(() => {
    if (typeof window === "undefined") return "table";
    try {
      const saved = localStorage.getItem(VIEW_MODE_KEY);
      if (saved === "board" || saved === "table") return saved;
    } catch {}
    return "table";
  });

  const handleViewModeChange = (mode: "table" | "board") => {
    setViewMode(mode);
    try {
      localStorage.setItem(VIEW_MODE_KEY, mode);
    } catch {}
  };
  const [isCycleDropdownOpen, setIsCycleDropdownOpen] = useState(false);
  const [isCreateCycleModalOpen, setIsCreateCycleModalOpen] = useState(false);
  const [newCycleInput, setNewCycleInput] = useState("");
  const cycleDropdownRef = useRef<HTMLDivElement>(null);
  const [jobs, setJobs] = useState<Record<string, JobApplication>>(() => {
    if (typeof window === "undefined") return {};
    try {
      const stored = localStorage.getItem(getLocalJobsStorageKey());
      if (stored) return JSON.parse(stored);
    } catch {}
    return {};
  });
  const [isDemo, setIsDemo] = useState(false);
  const [editingJob, setEditingJob] = useState<JobApplication | null>(null);
  const [isLoading, setIsLoading] = useState(() => {
    if (typeof window === "undefined") return true;
    try {
      // If we already have stored jobs locally, don't show a blocking full-page spinner
      const stored = localStorage.getItem(getLocalJobsStorageKey());
      if (stored && Object.keys(JSON.parse(stored)).length > 0) return false;
    } catch {}
    return true;
  });
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const hasLoadedRef = useRef(false);
  const prevUserIdRef = useRef<string | undefined>(undefined);
  const lastFetchedRef = useRef(0);

  // Helper to persist to localStorage in guest or demo mode
  const saveGuestJobs = (updated: Record<string, JobApplication>) => {
    try {
      localStorage.setItem(getLocalJobsStorageKey(), JSON.stringify(updated));
    } catch (e) {
      console.error("Failed to save to localStorage:", e);
    }
  };

  const handleEnterDemo = useCallback(() => {
    const seeded = enterDemoMode();
    setIsDemo(true);
    setJobs(seeded);
    setActiveCycle("All");
    setTimeframe({ preset: "all" });
  }, [setActiveCycle, setTimeframe]);

  const handleResetDemo = useCallback(() => {
    const fresh = resetDemoMode();
    setIsDemo(true);
    setJobs(fresh);
    setActiveCycle("All");
    setTimeframe({ preset: "all" });
  }, [setActiveCycle, setTimeframe]);

  const handleExitDemo = useCallback(() => {
    const demoCycles = getDemoCycles();
    exitDemoMode();
    setIsDemo(false);
    if (activeCycle && demoCycles.includes(activeCycle)) {
      setActiveCycle("All");
    }
    try {
      const local = localStorage.getItem(GUEST_STORAGE_KEY);
      setJobs(local ? JSON.parse(local) : {});
    } catch {
      setJobs({});
    }
  }, [activeCycle, setActiveCycle]);

  const fetchApplications = useCallback(async () => {
    // Detect account switch: if user id changed, reset loaded flag
    if (prevUserIdRef.current !== user?.id) {
      prevUserIdRef.current = user?.id;
      hasLoadedRef.current = false;
    }

    // Only show full-screen blocking loader on the initial load
    if (!hasLoadedRef.current) {
      setIsLoading(true);
    }

    if (!user) {
      // Demo Mode (?demo=1 or previously enabled) vs regular Guest Mode
      if (hasDemoQueryParam()) {
        const wasDemo = isDemoMode();
        const seeded = enterDemoMode();
        setIsDemo(true);
        setJobs(seeded);
        if (!wasDemo) {
          setActiveCycle("All");
          setTimeframe({ preset: "all" });
        }
      } else if (isDemoMode()) {
        setIsDemo(true);
        setJobs(loadDemoJobs());
      } else {
        setIsDemo(false);
        try {
          const local = localStorage.getItem(GUEST_STORAGE_KEY);
          if (local) {
            setJobs(JSON.parse(local));
          } else {
            setJobs({});
          }
        } catch {
          setJobs({});
        }
      }
      hasLoadedRef.current = true;
      lastFetchedRef.current = Date.now();
      setIsLoading(false);
      return;
    }

    // Authenticated Mode: never migrate demo jobs into a real account
    if (isDemoMode() || hasDemoQueryParam()) {
      exitDemoMode();
      setIsDemo(false);
    }
    try {
      const guestData = localStorage.getItem(GUEST_STORAGE_KEY);
      if (guestData) {
        localStorage.removeItem(GUEST_STORAGE_KEY); // Remove immediately to prevent duplicate runs
        const parsedGuest = JSON.parse(guestData) as Record<string, JobApplication>;
        const guestList = Object.values(parsedGuest);

        if (guestList.length > 0) {
          const rowsToMigrate = guestList.map((job) => {
            const mergedCustom: Record<string, unknown> = { ...(job.customFields || {}) };
            if (job.keyRequirements) {
              mergedCustom._keyRequirements = JSON.stringify(job.keyRequirements);
            }
            return {
              id: job.id,
              user_id: user.id,
              company: job.company,
              role: job.role,
              status: job.status,
              applied_date: job.appliedDate,
              url: job.url,
              notes: job.notes,
              salary: job.salary || "",
              location: job.location || "",
              deadline_date: job.deadlineDate || "",
              custom_fields: mergedCustom,
            };
          });

          const MIGRATION_CHUNK = 500;
          for (let i = 0; i < rowsToMigrate.length; i += MIGRATION_CHUNK) {
            const chunk = rowsToMigrate.slice(i, i + MIGRATION_CHUNK);
            let { error: migError } = await supabase.from("applications").insert(chunk);
            if (migError && migError.message?.includes("custom_fields")) {
              const fallback = chunk.map(({ custom_fields, ...rest }) => rest);
              await supabase.from("applications").insert(fallback);
            }
          }
        }
      }
    } catch (e) {
      console.error("Failed to migrate guest applications to account:", e);
    }

    // Load full applications list from Supabase with range pagination so >1000 rows load completely
    try {
      const allRows: Record<string, unknown>[] = [];
      let from = 0;
      const step = 1000;

      while (true) {
        const { data, error } = await supabase
          .from("applications")
          .select("*")
          .order("applied_date", { ascending: true })
          .order("created_at", { ascending: true })
          .range(from, from + step - 1);

        if (error) {
          console.error("Error fetching applications:", error.message);
          return;
        }

        if (!data || data.length === 0) break;
        allRows.push(...data);
        if (data.length < step) break;
        from += step;
      }

      const map: Record<string, JobApplication> = {};
      for (const row of allRows as Array<Record<string, any>>) {
          let parsedRequirements: string[] | undefined = undefined;
          let parsedStatusChangedAt: string | undefined = undefined;
          let parsedStatusHistory: StatusHistoryEntry[] | undefined = undefined;
          let cleanedCustomFields: Record<string, string> | undefined = undefined;

          if (row.custom_fields && typeof row.custom_fields === "object") {
            const cf = { ...row.custom_fields };
            if (cf._keyRequirements) {
              try {
                parsedRequirements = JSON.parse(cf._keyRequirements);
              } catch {
                // ignore
              }
              delete cf._keyRequirements;
            }
            if (cf._statusChangedAt) {
              parsedStatusChangedAt = String(cf._statusChangedAt);
              delete cf._statusChangedAt;
            }
            if (cf._statusHistory) {
              try {
                const hist = JSON.parse(cf._statusHistory);
                if (Array.isArray(hist)) parsedStatusHistory = hist;
              } catch {
                // ignore
              }
              delete cf._statusHistory;
            }
            if (cf._highlights) {
              // Backward-compatibility: if user had requirements under old key
              try {
                const old = JSON.parse(cf._highlights);
                if (Array.isArray(old?.requirements)) {
                  parsedRequirements = old.requirements;
                }
              } catch {
                // ignore
              }
              delete cf._highlights;
            }
            if (Object.keys(cf).length > 0) {
              cleanedCustomFields = cf;
            }
          }

          const extractedJobId =
            row.job_id ||
            cleanedCustomFields?.jobId ||
            cleanedCustomFields?.job_id ||
            extractJobIdFromUrl(row.url) ||
            undefined;

          const cycleVal =
            row.cycle ||
            cleanedCustomFields?.cycle ||
            undefined;

          map[row.id] = {
            id: row.id,
            userId: row.user_id,
            company: row.company,
            role: row.role,
            status: row.status,
            appliedDate: row.applied_date,
            url: row.url || "#",
            notes: row.notes || "",
            salary: row.salary || undefined,
            location: row.location || undefined,
            deadlineDate: row.deadline_date || undefined,
            jobId: extractedJobId,
            cycle: cycleVal,
            statusChangedAt: parsedStatusChangedAt,
            statusHistory: parsedStatusHistory,
            customFields: cleanedCustomFields,
            keyRequirements: parsedRequirements,
            createdAt: row.created_at || undefined,
          };
        }
        setJobs(map);
        try {
          const compact = Object.values(map).map((j) => ({
            id: j.id,
            company: j.company,
            role: j.role,
            appliedDate: j.appliedDate,
            url: j.url,
            jobId: j.jobId,
            cycle: j.cycle,
            customFields: j.customFields,
          }));
          localStorage.setItem("jobtrace_cached_applications", JSON.stringify(compact));
          window.dispatchEvent(new CustomEvent("jobtrace_settings_updated"));
        } catch {}
    } catch (err) {
      console.error("Failed to connect to database:", err);
    } finally {
      hasLoadedRef.current = true;
      lastFetchedRef.current = Date.now();
      setIsLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    if (!isAuthLoading) {
      fetchApplications();
    }
  }, [isAuthLoading, fetchApplications]);

  // Real-time sync: listen for applications clipped from Chrome extension or other tabs
  useEffect(() => {
    function handleAppAdded(e: Event) {
      const customEvent = e as CustomEvent<any>;
      const row = customEvent.detail;
      if (!row || !row.id) {
        fetchApplications();
        return;
      }

      let parsedRequirements: string[] | undefined = undefined;
      let cleanedCustomFields: Record<string, string> | undefined = undefined;

      const cf = row.custom_fields && typeof row.custom_fields === "object" ? { ...row.custom_fields } : undefined;
      if (cf) {
        if (cf._keyRequirements) {
          try {
            parsedRequirements = JSON.parse(cf._keyRequirements);
          } catch {}
          delete cf._keyRequirements;
        }
        if (cf._highlights) {
          try {
            const old = JSON.parse(cf._highlights);
            if (Array.isArray(old?.requirements)) {
              parsedRequirements = old.requirements;
            }
          } catch {}
          delete cf._highlights;
        }
        if (Object.keys(cf).length > 0) {
          cleanedCustomFields = cf;
        }
      }

      const extractedJobId =
        row.job_id ||
        cleanedCustomFields?.jobId ||
        cleanedCustomFields?.job_id ||
        extractJobIdFromUrl(row.url) ||
        undefined;

      const newApp: JobApplication = {
        id: row.id,
        userId: row.user_id || user?.id,
        company: row.company || "",
        role: row.role || "",
        status: (row.status as ApplicationStatus) || "Applied",
        appliedDate: row.applied_date || row.appliedDate || getLocalDateString(),
        url: row.url || "#",
        notes: row.notes || "",
        salary: row.salary || undefined,
        location: row.location || undefined,
        deadlineDate: row.deadline_date || row.deadlineDate || undefined,
        cycle: row.cycle || cleanedCustomFields?.cycle || undefined,
        jobId: extractedJobId,
        customFields: cleanedCustomFields,
        keyRequirements: parsedRequirements,
        createdAt: row.created_at || new Date().toISOString(),
      };

      setJobs((prev) => {
        if (prev[row.id]) return prev;
        return {
          ...prev,
          [row.id]: newApp,
        };
      });

      // Background re-sync to ensure exact database alignment
      fetchApplications();
    }

    window.addEventListener("jobtrace_application_added", handleAppAdded);
    return () => window.removeEventListener("jobtrace_application_added", handleAppAdded);
  }, [fetchApplications, user?.id]);

  // Auto-refresh when tab gains focus or becomes visible (throttled to avoid redundant queries on fast tab switches)
  useEffect(() => {
    function handleVisibility() {
      if (document.visibilityState === "visible") {
        const now = Date.now();
        if (now - lastFetchedRef.current >= 60000) {
          fetchApplications();
        }
      }
    }
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleVisibility);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleVisibility);
    };
  }, [fetchApplications]);

  // Listen for renamed statuses from Settings
  useEffect(() => {
    function handleStatusRenamed(e: Event) {
      const detail = (e as CustomEvent<{ oldStatus: string; newStatus: string }>).detail;
      if (!detail?.oldStatus || !detail?.newStatus) return;
      setJobs((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const id in next) {
          if (next[id]?.status === detail.oldStatus) {
            next[id] = { ...next[id], status: detail.newStatus as ApplicationStatus };
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }

    window.addEventListener("jobtrace_status_renamed", handleStatusRenamed);
    return () => window.removeEventListener("jobtrace_status_renamed", handleStatusRenamed);
  }, []);

  // Listen for renamed or deleted cycles
  useEffect(() => {
    function handleCycleRenamed(e: Event) {
      const detail = (e as CustomEvent<{ oldCycle: string; newCycle: string }>).detail;
      if (!detail?.oldCycle || !detail?.newCycle) return;
      setJobs((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const id in next) {
          if (next[id]?.cycle === detail.oldCycle) {
            next[id] = { ...next[id], cycle: detail.newCycle };
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }

    function handleCycleDeleted(e: Event) {
      const detail = (e as CustomEvent<{ deletedCycle: string; reassignTo: string }>).detail;
      if (!detail?.deletedCycle) return;
      setJobs((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const id in next) {
          if (next[id]?.cycle === detail.deletedCycle) {
            next[id] = {
              ...next[id],
              cycle: detail.reassignTo && detail.reassignTo !== "All" ? detail.reassignTo : undefined,
            };
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }

    window.addEventListener("jobtrace_cycle_renamed", handleCycleRenamed);
    window.addEventListener("jobtrace_cycle_deleted", handleCycleDeleted);
    return () => {
      window.removeEventListener("jobtrace_cycle_renamed", handleCycleRenamed);
      window.removeEventListener("jobtrace_cycle_deleted", handleCycleDeleted);
    };
  }, []);

  // Click outside to close cycle dropdown
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (cycleDropdownRef.current && !cycleDropdownRef.current.contains(e.target as Node)) {
        setIsCycleDropdownOpen(false);
      }
    }
    if (isCycleDropdownOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isCycleDropdownOpen]);

  const jobList = useMemo(() => Object.values(jobs), [jobs]);
  const totalMasterCount = jobList.length;

  // Keep extension & Settings localStorage cache in sync after any local add/edit/delete
  useEffect(() => {
    if (!user || !hasLoadedRef.current) return;
    try {
      const compact = jobList.map((j) => ({
        id: j.id,
        company: j.company,
        role: j.role,
        status: j.status,
        appliedDate: j.appliedDate,
        url: j.url,
        jobId: j.jobId,
        cycle: j.cycle,
        customFields: j.customFields,
      }));
      localStorage.setItem("jobtrace_cached_applications", JSON.stringify(compact));
      window.dispatchEvent(new CustomEvent("jobtrace_settings_updated"));
    } catch {}
  }, [jobList, user]);

  // Filter jobs by active recruiting cycle (if one is selected and not "All")
  const cycleFilteredJobs = useMemo(() => {
    if (!activeCycle || activeCycle === "All") return jobList;
    if (activeCycle === "__untagged__") return jobList.filter((j) => !j.cycle || j.cycle.trim() === "");
    return jobList.filter((j) => j.cycle === activeCycle);
  }, [jobList, activeCycle]);

  // Compute job count per cycle for switcher badge
  const cycleJobCounts = useMemo(() => {
    const counts: Record<string, number> = { All: jobList.length, __untagged__: 0 };
    for (let i = 0; i < jobList.length; i++) {
      const c = jobList[i].cycle;
      if (c && c.trim() !== "") {
        counts[c] = (counts[c] || 0) + 1;
      } else {
        counts.__untagged__++;
      }
    }
    return counts;
  }, [jobList]);

  // Include both configured cycles and any cycles present on loaded applications (newest term first)
  const availableCycles = useMemo(() => {
    const set = new Set<string>(cycles);
    for (let i = 0; i < jobList.length; i++) {
      const c = jobList[i].cycle;
      if (c) set.add(c);
    }
    return sortCyclesDesc(Array.from(set));
  }, [cycles, jobList]);

  // Keep Settings & Chrome extension in sync with any cycles found on loaded applications
  useEffect(() => {
    if (isDemo) return;
    const found: string[] = [];
    for (let i = 0; i < jobList.length; i++) {
      const c = jobList[i].cycle;
      if (c) found.push(c);
    }
    if (found.length > 0) registerCycles(found);
  }, [jobList, registerCycles, isDemo]);

  const filteredJobs = useMemo(() => {
    if (timeframe.preset === "all") return cycleFilteredJobs;
    return cycleFilteredJobs.filter((j) => isJobInTimeframe(j.appliedDate, timeframe));
  }, [cycleFilteredJobs, timeframe]);

  const stats = useMemo(() => {
    let interviews = 0;
    let offers = 0;
    let rejected = 0;
    let responseDaysSum = 0;
    let responseDaysCount = 0;
    for (let i = 0; i < filteredJobs.length; i++) {
      const job = filteredJobs[i];
      const s = job.status;
      if (s === "Interview") interviews++;
      else if (s === "Offer") offers++;
      else if (s === "Rejected") rejected++;

      if (job.statusChangedAt && job.appliedDate) {
        const appliedMs = Date.parse(job.appliedDate);
        const changedMs = Date.parse(job.statusChangedAt);
        if (!Number.isNaN(appliedMs) && !Number.isNaN(changedMs) && changedMs >= appliedMs) {
          responseDaysSum += (changedMs - appliedMs) / (1000 * 60 * 60 * 24);
          responseDaysCount++;
        }
      }
    }
    return {
      total: filteredJobs.length,
      interviews,
      offers,
      rejected,
      avgResponseDays: responseDaysCount > 0 ? Math.round(responseDaysSum / responseDaysCount) : null,
    };
  }, [filteredJobs]);

  async function handleAddJob(payload: NewJobPayload) {
    const today = getLocalDateString();
    const newId = crypto.randomUUID();
    const appliedDate = payload.appliedDate || today;

    const effectiveJobId = payload.jobId || payload.customFields?.jobId || extractJobIdFromUrl(payload.url) || undefined;

    const newJob: JobApplication = {
      id: newId,
      userId: user?.id,
      company: payload.company,
      role: payload.role,
      status: payload.status,
      appliedDate,
      url: payload.url,
      notes: payload.notes,
      salary: payload.salary,
      location: payload.location,
      deadlineDate: payload.deadlineDate,
      jobId: effectiveJobId,
      cycle: payload.cycle,
      customFields: payload.customFields,
      keyRequirements: payload.keyRequirements,
      createdAt: new Date().toISOString(),
    };

    // Update state immediately
    const nextJobs = { ...jobs, [newId]: newJob };
    setJobs(nextJobs);

    if (!user) {
      // Guest Mode: save locally
      saveGuestJobs(nextJobs);
      return;
    }

    // Authenticated: insert into Supabase
    try {
      const dbRow: Record<string, unknown> = {
        id: newId,
        user_id: user.id,
        company: payload.company,
        role: payload.role,
        status: payload.status,
        applied_date: appliedDate,
        url: payload.url,
        notes: payload.notes,
      };
      if (payload.salary) dbRow.salary = payload.salary;
      if (payload.location) dbRow.location = payload.location;
      if (payload.deadlineDate) dbRow.deadline_date = payload.deadlineDate;

      if (effectiveJobId || payload.cycle || payload.customFields || payload.keyRequirements) {
        const mergedCustom: Record<string, unknown> = { ...(payload.customFields || {}) };
        if (effectiveJobId) {
          mergedCustom.jobId = effectiveJobId;
        }
        if (payload.cycle) {
          mergedCustom.cycle = payload.cycle;
        }
        if (payload.keyRequirements) {
          mergedCustom._keyRequirements = JSON.stringify(payload.keyRequirements);
        }
        dbRow.custom_fields = mergedCustom;
      }

      let { error } = await supabase.from("applications").insert([dbRow]);
      if (error && error.message?.includes("custom_fields")) {
        delete dbRow.custom_fields;
        error = (await supabase.from("applications").insert([dbRow])).error;
      }

      if (error) {
        console.error("Error creating application in database:", error.message);
      }
    } catch (err) {
      console.error("Failed to insert job into database:", err);
    }
  }

  function buildStatusChangeUpdate(job: JobApplication | undefined, newStatus: ApplicationStatus) {
    const nowIso = new Date().toISOString();
    const prevHistory = job?.statusHistory || [];
    const statusHistory: StatusHistoryEntry[] = [
      ...prevHistory,
      ...(prevHistory.length === 0 && job?.status && job.status !== newStatus
        ? [{ status: job.status, at: job.appliedDate || nowIso }]
        : []),
      { status: newStatus, at: nowIso },
    ];
    return { statusChangedAt: nowIso, statusHistory };
  }

  async function handleStatusChange(id: string, newStatus: ApplicationStatus) {
    const currentJob = jobs[id];
    const prevStatus = currentJob?.status;
    if (prevStatus === newStatus) return;

    const statusMeta = buildStatusChangeUpdate(currentJob, newStatus);
    const nextJobs = {
      ...jobs,
      [id]: {
        ...currentJob,
        status: newStatus,
        ...statusMeta,
      },
    };
    setJobs(nextJobs);

    if (!user) {
      saveGuestJobs(nextJobs);
      return;
    }

    try {
      const mergedCustom: Record<string, unknown> = {
        ...(currentJob?.customFields || {}),
        ...(currentJob?.jobId ? { jobId: currentJob.jobId } : {}),
        ...(currentJob?.cycle ? { cycle: currentJob.cycle } : {}),
        ...(currentJob?.keyRequirements ? { _keyRequirements: JSON.stringify(currentJob.keyRequirements) } : {}),
        _statusChangedAt: statusMeta.statusChangedAt,
        _statusHistory: JSON.stringify(statusMeta.statusHistory),
      };
      let { error } = await supabase
        .from("applications")
        .update({ status: newStatus, custom_fields: mergedCustom })
        .eq("id", id);

      if (error && error.message?.includes("custom_fields")) {
        error = (await supabase.from("applications").update({ status: newStatus }).eq("id", id)).error;
      }

      if (error) {
        console.error("Error updating status in database:", error.message);
        if (prevStatus) {
          setJobs((prev) => ({
            ...prev,
            [id]: currentJob,
          }));
        }
      }
    } catch (err) {
      console.error("Failed to update status in database:", err);
      if (prevStatus) {
        setJobs((prev) => ({
          ...prev,
          [id]: currentJob,
        }));
      }
    }
  }

  async function handleSaveEdit(id: string, updated: Partial<JobApplication>) {
    const currentJob = jobs[id];
    const statusChanged = updated.status !== undefined && updated.status !== currentJob?.status;
    const statusMeta = statusChanged ? buildStatusChangeUpdate(currentJob, updated.status!) : null;

    const nextJobs = {
      ...jobs,
      [id]: {
        ...currentJob,
        ...updated,
        ...(statusMeta || {}),
      },
    };
    setJobs(nextJobs);

    if (!user) {
      saveGuestJobs(nextJobs);
      return;
    }

    try {
      const dbPayload: Record<string, unknown> = {};
      if (updated.company !== undefined) dbPayload.company = updated.company;
      if (updated.role !== undefined) dbPayload.role = updated.role;
      if (updated.status !== undefined) dbPayload.status = updated.status;
      if (updated.appliedDate !== undefined) dbPayload.applied_date = updated.appliedDate;
      if (updated.url !== undefined) dbPayload.url = updated.url;
      if (updated.notes !== undefined) dbPayload.notes = updated.notes;
      if ("salary" in updated) dbPayload.salary = updated.salary || "";
      if ("location" in updated) dbPayload.location = updated.location || "";
      if ("deadlineDate" in updated) dbPayload.deadline_date = updated.deadlineDate || "";

      if (
        "jobId" in updated ||
        "cycle" in updated ||
        "customFields" in updated ||
        "keyRequirements" in updated ||
        statusChanged
      ) {
        const mergedCustom: Record<string, unknown> = {
          ...(currentJob?.customFields || {}),
          ...(updated.customFields || {}),
        };
        if ("jobId" in updated) {
          if (updated.jobId) mergedCustom.jobId = updated.jobId;
          else delete mergedCustom.jobId;
        }
        if ("cycle" in updated) {
          if (updated.cycle) mergedCustom.cycle = updated.cycle;
          else delete mergedCustom.cycle;
        }
        if ("salary" in updated && !updated.salary) delete mergedCustom.salary;
        if ("location" in updated && !updated.location) delete mergedCustom.location;
        if ("deadlineDate" in updated && !updated.deadlineDate) delete mergedCustom.deadlineDate;
        const requirementsToSave =
          updated.keyRequirements !== undefined ? updated.keyRequirements : currentJob?.keyRequirements;
        if (requirementsToSave) {
          mergedCustom._keyRequirements = JSON.stringify(requirementsToSave);
        }
        if (statusMeta) {
          mergedCustom._statusChangedAt = statusMeta.statusChangedAt;
          mergedCustom._statusHistory = JSON.stringify(statusMeta.statusHistory);
        } else if (currentJob?.statusChangedAt) {
          mergedCustom._statusChangedAt = currentJob.statusChangedAt;
          if (currentJob.statusHistory) {
            mergedCustom._statusHistory = JSON.stringify(currentJob.statusHistory);
          }
        }
        dbPayload.custom_fields = mergedCustom;
      }

      let { error } = await supabase
        .from("applications")
        .update(dbPayload)
        .eq("id", id);

      if (error && error.message?.includes("custom_fields")) {
        delete dbPayload.custom_fields;
        error = (await supabase.from("applications").update(dbPayload).eq("id", id)).error;
      }

      if (error) {
        console.error("Error updating application in database:", error.message);
      }
    } catch (err) {
      console.error("Failed to update application in database:", err);
    }
  }

  async function handleDeleteJob(id: string) {
    const nextJobs = { ...jobs };
    delete nextJobs[id];
    setJobs(nextJobs);

    if (!user) {
      saveGuestJobs(nextJobs);
      return;
    }

    try {
      const { error } = await supabase
        .from("applications")
        .delete()
        .eq("id", id);

      if (error) {
        console.error("Error deleting application in database:", error.message);
      }
    } catch (err) {
      console.error("Failed to delete application from database:", err);
    }
  }

  async function handleDeleteJobs(ids: string[], isAll?: boolean) {
    if (ids.length === 0 && !isAll) return;

    if (isAll) {
      setJobs({});
      if (!user) {
        if (isDemoMode()) {
          try {
            localStorage.setItem(DEMO_JOBS_KEY, JSON.stringify({}));
          } catch {}
        } else {
          localStorage.removeItem(GUEST_STORAGE_KEY);
        }
        return;
      }
      try {
        const { error } = await supabase
          .from("applications")
          .delete()
          .eq("user_id", user.id);

        if (error) {
          console.error("Error wiping applications in database:", error.message);
        }
      } catch (err) {
        console.error("Failed to wipe applications from database:", err);
      }
      return;
    }

    setJobs((prev) => {
      const nextJobs = { ...prev };
      ids.forEach((id) => delete nextJobs[id]);
      if (!user) saveGuestJobs(nextJobs);
      return nextJobs;
    });

    if (!user) return;

    try {
      const CHUNK_SIZE = 40;
      for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
        const chunk = ids.slice(i, i + CHUNK_SIZE);
        const { error } = await supabase
          .from("applications")
          .delete()
          .eq("user_id", user.id)
          .in("id", chunk);

        if (error) {
          console.error("Error bulk deleting applications in database:", error.message);
        }
      }
    } catch (err) {
      console.error("Failed to bulk delete applications from database:", err);
    }
  }

  function buildCustomFieldsForDb(
    job: Partial<JobApplication> | undefined,
    overrides?: { cycle?: string | null; customFields?: Record<string, string> }
  ): Record<string, unknown> {
    const merged: Record<string, unknown> = {
      ...(job?.customFields || {}),
      ...(overrides?.customFields || {}),
    };
    if (job?.jobId && !merged.jobId) merged.jobId = job.jobId;
    const cycleVal = overrides && "cycle" in overrides ? overrides.cycle : job?.cycle;
    if (cycleVal) {
      merged.cycle = cycleVal;
    } else if (overrides && "cycle" in overrides) {
      delete merged.cycle;
    }
    if (job?.keyRequirements && job.keyRequirements.length > 0) {
      merged._keyRequirements = JSON.stringify(job.keyRequirements);
    }
    if (job?.statusChangedAt) {
      merged._statusChangedAt = job.statusChangedAt;
    }
    if (job?.statusHistory && job.statusHistory.length > 0) {
      merged._statusHistory = JSON.stringify(job.statusHistory);
    }
    return merged;
  }

  async function handleImportJobs(newJobsMap: Record<string, JobApplication>) {
    const jobArray = Object.values(newJobsMap);
    if (jobArray.length === 0) return;

    setJobs((prev) => {
      const merged = { ...prev, ...newJobsMap };
      if (!user) saveGuestJobs(merged);
      return merged;
    });

    if (!user) return;

    try {
      const baseTime = Date.now();
      const rowsToInsert = jobArray.map((job, idx) => ({
        id: job.id,
        user_id: user.id,
        company: job.company,
        role: job.role,
        status: job.status,
        applied_date: job.appliedDate,
        url: job.url,
        notes: job.notes,
        salary: job.salary || "",
        location: job.location || "",
        deadline_date: job.deadlineDate || "",
        custom_fields: buildCustomFieldsForDb(job),
        created_at: new Date(baseTime + idx * 10).toISOString(),
      }));

      const CHUNK_SIZE = 500;
      for (let i = 0; i < rowsToInsert.length; i += CHUNK_SIZE) {
        const chunk = rowsToInsert.slice(i, i + CHUNK_SIZE);
        let { error } = await supabase
          .from("applications")
          .insert(chunk);

        if (error && error.message?.includes("custom_fields")) {
          const fallbackRows = chunk.map(({ custom_fields, ...rest }) => rest);
          error = (await supabase.from("applications").insert(fallbackRows)).error;
        }

        if (error) {
          console.error("Error saving imported jobs to database:", error.message);
        }
      }
    } catch (err) {
      console.error("Failed to insert imported jobs into database:", err);
    }
  }

  async function handleBatchAssignCycle(jobIds: string[], targetCycle: string) {
    if (jobIds.length === 0) return;

    if (targetCycle && !cycles.includes(targetCycle)) {
      addCycle(targetCycle);
    }

    setJobs((prev) => {
      const next = { ...prev };
      for (const id of jobIds) {
        if (next[id]) {
          const updatedCustom = { ...(next[id].customFields || {}) };
          if (targetCycle) {
            updatedCustom.cycle = targetCycle;
          } else {
            delete updatedCustom.cycle;
          }
          next[id] = {
            ...next[id],
            cycle: targetCycle || undefined,
            customFields: Object.keys(updatedCustom).length > 0 ? updatedCustom : undefined,
          };
        }
      }
      if (!user) saveGuestJobs(next);
      return next;
    });

    if (!user) return;

    try {
      const CHUNK_SIZE = 25;
      for (let i = 0; i < jobIds.length; i += CHUNK_SIZE) {
        const chunk = jobIds.slice(i, i + CHUNK_SIZE);
        await Promise.all(
          chunk.map(async (id) => {
            const currentJob = jobs[id];
            const mergedCustom = buildCustomFieldsForDb(currentJob, {
              cycle: targetCycle || null,
            });
            return supabase
              .from("applications")
              .update({ custom_fields: mergedCustom })
              .eq("id", id);
          })
        );
      }
    } catch (err) {
      console.error("Failed to batch update cycle in database:", err);
    }
  }

  async function handleMigrateStatus(oldStatus: string, newStatus: string) {
    const nextJobs = { ...jobs };
    let hasChanges = false;
    for (const id in nextJobs) {
      if (nextJobs[id].status === oldStatus) {
        nextJobs[id] = { ...nextJobs[id], status: newStatus as ApplicationStatus };
        hasChanges = true;
      }
    }
    if (!hasChanges) return;
    setJobs(nextJobs);

    if (!user) {
      saveGuestJobs(nextJobs);
      return;
    }

    try {
      const { error } = await supabase
        .from("applications")
        .update({ status: newStatus })
        .eq("status", oldStatus)
        .eq("user_id", user.id);

      if (error) {
        console.error("Error migrating status in database:", error.message);
      }
    } catch (err) {
      console.error("Failed to migrate status in database:", err);
    }
  }

  return (
    <div className="min-h-screen bg-[#0d1117] text-[#c9d1d9] flex flex-col">
      <Navbar jobs={jobList} onMigrateStatus={handleMigrateStatus} />

      <main className="p-3 sm:p-8 max-w-7xl mx-auto w-full flex-1">
        {/* Demo / Guest Mode Banner */}
        {!user && !isAuthLoading && (
          isDemo ? (
            <div className="mb-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 sm:gap-4 rounded-lg border border-[#c98850]/45 bg-[#161b22] px-3.5 sm:px-4 py-2.5 text-xs text-[#8b949e]">
              <p className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide bg-[#c98850]/15 text-[#c98850] border border-[#c98850]/30">
                  Demo Mode
                </span>
                <span>
                  Exploring sample internship &amp; new grad applications. Edits stay local and won&apos;t affect your account.
                </span>
              </p>
              <div className="flex items-center gap-3 shrink-0 flex-wrap">
                <button
                  type="button"
                  onClick={handleResetDemo}
                  className="text-[#c9d1d9] hover:text-[#f0f6fc] hover:underline font-medium cursor-pointer"
                >
                  Reset demo
                </button>
                <button
                  type="button"
                  onClick={handleExitDemo}
                  className="text-[#8b949e] hover:text-[#c9d1d9] hover:underline font-medium cursor-pointer"
                >
                  Exit demo
                </button>
                <button
                  type="button"
                  onClick={() => setIsAuthModalOpen(true)}
                  className="text-[#58a6ff] hover:underline font-medium cursor-pointer"
                >
                  Sign in →
                </button>
              </div>
            </div>
          ) : (
            <div className="mb-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 sm:gap-4 rounded-lg border border-[#30363d] bg-[#161b22] px-3.5 sm:px-4 py-2.5 text-xs text-[#8b949e]">
              <p>
                <strong className="text-[#c9d1d9] font-medium">Guest mode:</strong> Data is saved locally in this browser.
              </p>
              <div className="flex items-center gap-3.5 shrink-0 flex-wrap">
                <button
                  type="button"
                  onClick={handleEnterDemo}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#30363d] bg-[#21262d] hover:bg-[#30363d] text-[#f0f6fc] font-medium transition-colors cursor-pointer"
                >
                  Try Demo Data
                </button>
                <button
                  type="button"
                  onClick={() => setIsAuthModalOpen(true)}
                  className="text-[#58a6ff] hover:underline font-medium text-left cursor-pointer"
                >
                  Sign in to sync across devices →
                </button>
              </div>
            </div>
          )
        )}

        <div className="mb-6 flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#f0f6fc]">
                Dashboard
              </h1>

              {/* Recruiting Cycle Switcher Pill */}
              <div className="relative" ref={cycleDropdownRef}>
                <button
                  type="button"
                  onClick={() => setIsCycleDropdownOpen(!isCycleDropdownOpen)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border border-[#30363d] bg-[#161b22] hover:bg-[#21262d] text-[#c9d1d9] hover:text-[#f0f6fc] transition-colors cursor-pointer"
                  title="Switch Recruiting Cycle"
                >
                  <svg className="w-3.5 h-3.5 text-[#58a6ff]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                  <span>
                    {activeCycle === "All" || !activeCycle
                      ? "All Cycles"
                      : activeCycle === "__untagged__"
                      ? "Untagged"
                      : activeCycle}
                  </span>
                  <span className="font-mono text-[10px] px-1.5 py-0.2 rounded-full bg-[#0d1117] text-[#8b949e]">
                    {cycleJobCounts[activeCycle || "All"] || 0}
                  </span>
                  <svg className="w-3 h-3 text-[#8b949e]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                  </svg>
                </button>

                {/* Switcher Dropdown */}
                {isCycleDropdownOpen && (
                  <div className="absolute left-0 top-full mt-1.5 z-40 w-64 rounded-xl border border-[#30363d] bg-[#161b22] shadow-2xl p-1.5 animate-in fade-in zoom-in-95 duration-100 text-xs">
                    <div className="px-2.5 py-1.5 text-[10px] font-semibold text-[#8b949e] uppercase tracking-wider">
                      Recruiting Cycles
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveCycle("All");
                        setIsCycleDropdownOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left transition-colors cursor-pointer ${
                        activeCycle === "All" || !activeCycle
                          ? "bg-[#21262d] text-[#f0f6fc] font-semibold"
                          : "text-[#8b949e] hover:bg-[#21262d]/50 hover:text-[#c9d1d9]"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        {(activeCycle === "All" || !activeCycle) && (
                          <svg className="w-3 h-3 text-[#58a6ff]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                          </svg>
                        )}
                        <span className={activeCycle === "All" || !activeCycle ? "" : "ml-5"}>All Cycles</span>
                      </div>
                      <span className="font-mono text-[10px] text-[#8b949e]">{cycleJobCounts["All"] || 0}</span>
                    </button>

                    {availableCycles.map((c) => {
                      const isSelected = activeCycle === c;
                      const count = cycleJobCounts[c] || 0;

                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => {
                            setActiveCycle(c);
                            setIsCycleDropdownOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left transition-colors cursor-pointer ${
                            isSelected
                              ? "bg-[#21262d] text-[#f0f6fc] font-semibold"
                              : "text-[#8b949e] hover:bg-[#21262d]/50 hover:text-[#c9d1d9]"
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {isSelected ? (
                              <svg className="w-3 h-3 text-[#58a6ff] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                              </svg>
                            ) : (
                              <div className="w-3 shrink-0" />
                            )}
                            <span className="truncate">{c}</span>
                          </div>
                          <span className="font-mono text-[10px] text-[#8b949e] shrink-0 ml-2">{count}</span>
                        </button>
                      );
                    })}

                    {cycleJobCounts.__untagged__ > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveCycle("__untagged__");
                          setIsCycleDropdownOpen(false);
                        }}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left transition-colors cursor-pointer ${
                          activeCycle === "__untagged__"
                            ? "bg-[#21262d] text-[#f0f6fc] font-semibold"
                            : "text-[#8b949e] hover:bg-[#21262d]/50 hover:text-[#c9d1d9]"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {activeCycle === "__untagged__" ? (
                            <svg className="w-3 h-3 text-[#58a6ff] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                            </svg>
                          ) : (
                            <div className="w-3 shrink-0" />
                          )}
                          <span className="truncate italic">Untagged</span>
                        </div>
                        <span className="font-mono text-[10px] text-[#8b949e] shrink-0 ml-2">{cycleJobCounts.__untagged__}</span>
                      </button>
                    )}

                    <div className="my-1 border-t border-[#30363d]/60" />

                    <button
                      type="button"
                      onClick={() => {
                        setIsCycleDropdownOpen(false);
                        setNewCycleInput("");
                        setIsCreateCycleModalOpen(true);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-[#58a6ff] hover:bg-[#21262d] transition-colors cursor-pointer font-medium"
                    >
                      <span className="font-bold text-sm leading-none">+</span>
                      <span>Create New Cycle...</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
            <p className="text-xs text-[#8b949e] mt-0.5">
              Track and manage your job applications
            </p>
          </div>

          <TimeframeFilterBar
            value={timeframe}
            onChange={setTimeframe}
            totalCount={totalMasterCount}
            filteredCount={stats.total}
          />
        </div>

        <StatsBanner
          total={stats.total}
          interviews={stats.interviews}
          offers={stats.offers}
          rejected={stats.rejected}
          avgResponseDays={stats.avgResponseDays}
        />

        <JobForm
          onAddJob={handleAddJob}
          existingJobs={jobList}
          onOpenJob={(job) => setEditingJob(job)}
        />

        {isLoading ? (
          <div className="p-12 text-center text-[#8b949e]">
            <div className="inline-block w-5 h-5 border-2 border-[#30363d] border-t-[#58a6ff] rounded-full animate-spin mb-2"></div>
            <p className="text-xs">Loading applications...</p>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Sticky Table / Board view toggle */}
            <div className="flex items-center justify-end">
              <div
                role="tablist"
                aria-label="View mode"
                className="inline-flex items-center rounded-lg border border-[#30363d] bg-[#161b22] p-0.5 text-xs"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "table"}
                  onClick={() => handleViewModeChange("table")}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                    viewMode === "table"
                      ? "bg-[#21262d] text-[#f0f6fc]"
                      : "text-[#8b949e] hover:text-[#c9d1d9]"
                  }`}
                >
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M3 14h18M9 4v16M4 4h16a1 1 0 011 1v14a1 1 0 01-1 1H4a1 1 0 01-1-1V5a1 1 0 011-1z" />
                  </svg>
                  Table
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "board"}
                  onClick={() => handleViewModeChange("board")}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                    viewMode === "board"
                      ? "bg-[#21262d] text-[#f0f6fc]"
                      : "text-[#8b949e] hover:text-[#c9d1d9]"
                  }`}
                >
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 5a1 1 0 011-1h3a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5zm6 0a1 1 0 011-1h3a1 1 0 011 1v9a1 1 0 01-1 1h-3a1 1 0 01-1-1V5zm6 0a1 1 0 011-1h2a1 1 0 011 1v6a1 1 0 01-1 1h-2a1 1 0 01-1-1V5z" />
                  </svg>
                  Board
                </button>
              </div>
            </div>

            {viewMode === "board" ? (
              <JobBoard
                jobs={filteredJobs}
                allJobs={jobList}
                onStatusChange={handleStatusChange}
                onSaveEdit={handleSaveEdit}
                onDeleteJob={handleDeleteJob}
                editingJob={editingJob}
                onEditJob={setEditingJob}
              />
            ) : (
              <JobTable
                jobs={filteredJobs}
                allJobs={jobList}
                onStatusChange={handleStatusChange}
                onSaveEdit={handleSaveEdit}
                onDeleteJob={handleDeleteJob}
                onDeleteJobs={handleDeleteJobs}
                onImportJobs={handleImportJobs}
                onBatchAssignCycle={handleBatchAssignCycle}
                editingJob={editingJob}
                onEditJob={setEditingJob}
              />
            )}
          </div>
        )}
      </main>

      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
      />

      {/* Quick Create Cycle Modal */}
      {isCreateCycleModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-3 sm:p-4 animate-in fade-in duration-100"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsCreateCycleModalOpen(false);
          }}
        >
          <div className="w-full max-w-sm rounded-xl border border-[#30363d] bg-[#161b22] shadow-2xl p-5 flex flex-col gap-4 text-xs animate-in zoom-in-95 duration-150">
            <div>
              <h3 className="text-sm font-semibold text-[#f0f6fc]">Create Recruiting Cycle</h3>
              <p className="mt-1 text-xs text-[#8b949e]">
                Group your applications into a season (e.g. &ldquo;Summer 2026&rdquo;, &ldquo;New Grad 2025&rdquo;).
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = newCycleInput.trim();
                if (!trimmed) return;
                const success = addCycle(trimmed, true);
                if (success) {
                  setIsCreateCycleModalOpen(false);
                  setNewCycleInput("");
                }
              }}
              className="space-y-3"
            >
              <input
                type="text"
                autoFocus
                placeholder="Cycle name (e.g. Summer 2026)"
                value={newCycleInput}
                onChange={(e) => setNewCycleInput(e.target.value)}
                className="w-full bg-[#0d1117] border border-[#30363d] text-xs text-[#f0f6fc] placeholder-[#8b949e] rounded-md px-3 py-2 outline-none focus:border-[#58a6ff]"
              />

              <div className="flex items-center justify-end gap-2 pt-1 border-t border-[#30363d]/60">
                <button
                  type="button"
                  onClick={() => setIsCreateCycleModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg border border-[#30363d] bg-transparent text-[#c9d1d9] hover:bg-[#21262d] font-medium transition-colors cursor-pointer text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!newCycleInput.trim()}
                  className="px-4 py-1.5 rounded-lg text-white font-medium transition-colors cursor-pointer text-xs bg-[#238636] hover:bg-[#2ea043] disabled:opacity-40"
                >
                  Create & Select
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ScrollNav />
    </div>
  );
}