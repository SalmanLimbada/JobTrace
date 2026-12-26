"use client";

import { useState, useMemo, useDeferredValue, useRef, useEffect } from "react";
import type { ApplicationStatus, JobApplication } from "@/types/job";
import EditJobModal from "@/components/EditJobModal";
import { getStatusColorFamily, type StatusColorFamily } from "@/components/JobTable";
import { getEffectiveJobId } from "@/lib/jobId";
import { useSettings } from "@/context/SettingsContext";

const COLUMN_LIMIT = 15;
const UNLIMITED_STATUSES = new Set(["interview", "offer", "phone screen", "technical screen", "behavioral"]);

interface JobBoardProps {
  jobs: JobApplication[];
  allJobs?: JobApplication[];
  onStatusChange: (id: string, newStatus: ApplicationStatus) => void;
  onSaveEdit: (id: string, updated: Partial<JobApplication>) => void;
  onDeleteJob: (id: string) => Promise<void> | void;
  editingJob: JobApplication | null;
  onEditJob: (job: JobApplication | null) => void;
}

const FAMILY_STYLES: Record<
  StatusColorFamily,
  { accent: string; dot: string; count: string; dropRing: string; avatar: string }
> = {
  applied: {
    accent: "bg-[#58a6ff]",
    dot: "bg-[#58a6ff]",
    count: "bg-[#58a6ff]/15 text-[#58a6ff]",
    dropRing: "ring-1 ring-[#58a6ff]/60 bg-[#58a6ff]/5",
    avatar: "bg-[#58a6ff]/15 text-[#58a6ff] border-[#58a6ff]/25",
  },
  interview: {
    accent: "bg-[#d29922]",
    dot: "bg-[#d29922]",
    count: "bg-[#d29922]/15 text-[#d29922]",
    dropRing: "ring-1 ring-[#d29922]/60 bg-[#d29922]/5",
    avatar: "bg-[#d29922]/15 text-[#d29922] border-[#d29922]/25",
  },
  offer: {
    accent: "bg-[#3fb950]",
    dot: "bg-[#3fb950]",
    count: "bg-[#3fb950]/15 text-[#3fb950]",
    dropRing: "ring-1 ring-[#3fb950]/60 bg-[#3fb950]/5",
    avatar: "bg-[#3fb950]/15 text-[#3fb950] border-[#3fb950]/25",
  },
  rejected: {
    accent: "bg-[#f85149]/80",
    dot: "bg-[#f85149]",
    count: "bg-[#f85149]/15 text-[#f85149]",
    dropRing: "ring-1 ring-[#f85149]/60 bg-[#f85149]/5",
    avatar: "bg-[#f85149]/15 text-[#f85149] border-[#f85149]/25",
  },
  purple: {
    accent: "bg-[#bc8cff]",
    dot: "bg-[#bc8cff]",
    count: "bg-[#bc8cff]/15 text-[#bc8cff]",
    dropRing: "ring-1 ring-[#bc8cff]/60 bg-[#bc8cff]/5",
    avatar: "bg-[#bc8cff]/15 text-[#bc8cff] border-[#bc8cff]/25",
  },
  cyan: {
    accent: "bg-[#39c5cf]",
    dot: "bg-[#39c5cf]",
    count: "bg-[#39c5cf]/15 text-[#39c5cf]",
    dropRing: "ring-1 ring-[#39c5cf]/60 bg-[#39c5cf]/5",
    avatar: "bg-[#39c5cf]/15 text-[#39c5cf] border-[#39c5cf]/25",
  },
  pink: {
    accent: "bg-[#f778ba]",
    dot: "bg-[#f778ba]",
    count: "bg-[#f778ba]/15 text-[#f778ba]",
    dropRing: "ring-1 ring-[#f778ba]/60 bg-[#f778ba]/5",
    avatar: "bg-[#f778ba]/15 text-[#f778ba] border-[#f778ba]/25",
  },
  teal: {
    accent: "bg-[#2dd4bf]",
    dot: "bg-[#2dd4bf]",
    count: "bg-[#2dd4bf]/15 text-[#2dd4bf]",
    dropRing: "ring-1 ring-[#2dd4bf]/60 bg-[#2dd4bf]/5",
    avatar: "bg-[#2dd4bf]/15 text-[#2dd4bf] border-[#2dd4bf]/25",
  },
  indigo: {
    accent: "bg-[#818cf8]",
    dot: "bg-[#818cf8]",
    count: "bg-[#818cf8]/15 text-[#818cf8]",
    dropRing: "ring-1 ring-[#818cf8]/60 bg-[#818cf8]/5",
    avatar: "bg-[#818cf8]/15 text-[#818cf8] border-[#818cf8]/25",
  },
  coral: {
    accent: "bg-[#fb923c]",
    dot: "bg-[#fb923c]",
    count: "bg-[#fb923c]/15 text-[#fb923c]",
    dropRing: "ring-1 ring-[#fb923c]/60 bg-[#fb923c]/5",
    avatar: "bg-[#fb923c]/15 text-[#fb923c] border-[#fb923c]/25",
  },
  other: {
    accent: "bg-[#8b949e]",
    dot: "bg-[#8b949e]",
    count: "bg-[#30363d]/70 text-[#c9d1d9]",
    dropRing: "ring-1 ring-[#8b949e]/60 bg-[#30363d]/20",
    avatar: "bg-[#30363d]/60 text-[#c9d1d9] border-[#30363d]",
  },
};

function formatShortDate(dateStr?: string): string {
  if (!dateStr) return "";
  const clean = dateStr.split("T")[0];
  const parts = clean.split("-");
  if (parts.length !== 3) return clean;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const m = parseInt(parts[1], 10) - 1;
  const d = parseInt(parts[2], 10);
  if (m < 0 || m > 11 || Number.isNaN(d)) return clean;
  return `${months[m]} ${d}`;
}

function getDaysSince(dateStr?: string): number | null {
  if (!dateStr) return null;
  const parts = dateStr.split("T")[0].split("-").map(Number);
  const ts =
    parts.length === 3 && parts.every((n) => !Number.isNaN(n))
      ? new Date(parts[0], parts[1] - 1, parts[2]).getTime()
      : new Date(dateStr).getTime();
  if (Number.isNaN(ts)) return null;
  const diff = Math.floor((Date.now() - ts) / 86_400_000);
  return diff >= 0 ? diff : null;
}

function formatSafeUrl(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed === "#" || trimmed.toLowerCase() === "n/a" || trimmed === "-") return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.includes(".")) return `https://${trimmed}`;
  return null;
}

export default function JobBoard({
  jobs,
  allJobs,
  onStatusChange,
  onSaveEdit,
  onDeleteJob,
  editingJob,
  onEditJob,
}: JobBoardProps) {
  const { statuses } = useSettings();
  const [searchQuery, setSearchQuery] = useState("");
  const deferredQuery = useDeferredValue(searchQuery);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<string | null>(null);
  const [expandedCols, setExpandedCols] = useState<Record<string, boolean>>({});
  const [collapsedCols, setCollapsedCols] = useState<Record<string, boolean>>({});
  const boardScrollRef = useRef<HTMLDivElement>(null);
  const panStateRef = useRef({ startX: 0, startScrollLeft: 0 });
  const [isPanning, setIsPanning] = useState(false);

  // Drag-to-pan horizontally on empty board space (never interferes with card drag-and-drop)
  useEffect(() => {
    if (!isPanning) return;
    const el = boardScrollRef.current;
    if (!el) return;

    function handleMouseMove(e: MouseEvent) {
      if (!boardScrollRef.current) return;
      const dx = (e.clientX - panStateRef.current.startX) * 1.6;
      boardScrollRef.current.scrollLeft = panStateRef.current.startScrollLeft - dx;
    }

    function handleMouseUp() {
      setIsPanning(false);
    }

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isPanning]);

  function handleBoardMouseDown(e: React.MouseEvent<HTMLDivElement>) {
    if (e.button !== 0 || draggingId) return;
    const el = boardScrollRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;
    // Never hijack drags/clicks on job cards or interactive controls
    if (target.closest("article, [draggable='true'], button, a, input, select, textarea")) return;

    panStateRef.current = { startX: e.clientX, startScrollLeft: el.scrollLeft };
    setIsPanning(true);
  }

  const filteredJobs = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return jobs;
    return jobs.filter((job) => {
      const id = getEffectiveJobId(job) || "";
      return (
        job.company.toLowerCase().includes(q) ||
        job.role.toLowerCase().includes(q) ||
        job.status.toLowerCase().includes(q) ||
        (job.location || "").toLowerCase().includes(q) ||
        (job.url || "").toLowerCase().includes(q) ||
        id.toLowerCase().includes(q)
      );
    });
  }, [jobs, deferredQuery]);

  // Configured statuses first, plus any extra status present on actual jobs (only if non-empty)
  const columns = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const s of statuses) {
      if (s && !seen.has(s)) {
        seen.add(s);
        list.push(s);
      }
    }
    for (const job of filteredJobs) {
      if (job.status && !seen.has(job.status)) {
        seen.add(job.status);
        list.push(job.status);
      }
    }
    return list;
  }, [statuses, filteredJobs]);

  const grouped = useMemo(() => {
    const map: Record<string, JobApplication[]> = {};
    for (const col of columns) map[col] = [];
    for (const job of filteredJobs) {
      const key = map[job.status] ? job.status : columns[0];
      if (key) map[key].push(job);
    }
    for (const col of columns) {
      map[col].sort((a, b) => {
        const aKey = a.statusChangedAt || a.appliedDate || "";
        const bKey = b.statusChangedAt || b.appliedDate || "";
        return bKey.localeCompare(aKey);
      });
    }
    return map;
  }, [columns, filteredJobs]);

  function handleDrop(targetStatus: string, e: React.DragEvent) {
    e.preventDefault();
    const jobId = e.dataTransfer.getData("text/plain") || draggingId;
    setDragOverStatus(null);
    setDraggingId(null);
    if (!jobId) return;
    const job = jobs.find((j) => j.id === jobId);
    if (job && job.status !== targetStatus) {
      onStatusChange(jobId, targetStatus as ApplicationStatus);
    }
  }

  const containerLayoutClass =
    columns.length <= 4
      ? "grid gap-3 grid-cols-1 md:grid-cols-2 xl:grid-cols-4"
      : `flex gap-3 overflow-x-auto pb-2 ${isPanning ? "cursor-grabbing select-none" : "snap-x cursor-grab"}`;

  return (
    <div className="space-y-3">
      {/* Compact search bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="relative w-full sm:w-72">
          <svg
            className="w-3.5 h-3.5 text-[#8b949e] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z" />
          </svg>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search company, role, ID, or URL..."
            aria-label="Filter applications"
            className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-[#30363d] bg-[#161b22] text-[#f0f6fc] placeholder-[#8b949e] outline-none focus:border-[#58a6ff] transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[#8b949e] hover:text-[#f0f6fc] text-sm leading-none cursor-pointer"
              aria-label="Clear search"
            >
              ×
            </button>
          )}
        </div>
        <p className="text-[11px] text-[#8b949e]">
          Drag cards between columns to update status · Click a card to edit
        </p>
      </div>

      {/* Columns */}
      <div
        ref={boardScrollRef}
        onMouseDown={handleBoardMouseDown}
        className={containerLayoutClass}
      >
        {columns.map((status) => {
          const family = getStatusColorFamily(status);
          const style = FAMILY_STYLES[family];
          const items = grouped[status] || [];
          const isCollapsed = !!collapsedCols[status];
          const isUnlimited = UNLIMITED_STATUSES.has(status.trim().toLowerCase());
          const isExpanded = isUnlimited || !!expandedCols[status];
          const visibleItems = isExpanded ? items : items.slice(0, COLUMN_LIMIT);
          const hiddenCount = items.length - visibleItems.length;
          const isOver = dragOverStatus === status;
          const isRejected = family === "rejected";

          return (
            <section
              key={status}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragOverStatus !== status) setDragOverStatus(status);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setDragOverStatus((prev) => (prev === status ? null : prev));
                }
              }}
              onDrop={(e) => handleDrop(status, e)}
              className={`rounded-xl border border-[#30363d] bg-[#161b22]/70 flex flex-col overflow-hidden transition-all ${
                columns.length > 4 ? "min-w-[270px] w-[285px] shrink-0 snap-start" : "min-w-0"
              } ${isOver ? style.dropRing : ""}`}
            >
              {/* Top colored accent */}
              <div className={`h-0.5 w-full ${style.accent}`} />

              {/* Column header */}
              <div className="px-3 py-2.5 flex items-center justify-between gap-2 border-b border-[#30363d]/60">
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${style.dot}`} />
                  <h2 className="text-xs font-semibold text-[#f0f6fc] truncate">{status}</h2>
                  <span className={`text-[10px] font-mono font-medium px-1.5 py-0.5 rounded-full shrink-0 ${style.count}`}>
                    {items.length}
                  </span>
                </div>
                {items.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCollapsedCols((prev) => ({ ...prev, [status]: !prev[status] }))}
                    className="text-[11px] text-[#8b949e] hover:text-[#f0f6fc] px-1 py-0.5 rounded cursor-pointer transition-colors"
                    title={isCollapsed ? "Expand column" : "Collapse column"}
                  >
                    {isCollapsed ? "Show" : "Hide"}
                  </button>
                )}
              </div>

              {/* Cards */}
              {!isCollapsed && (
                <div className="p-2 flex flex-col gap-2 min-h-[120px] flex-1">
                  {items.length === 0 ? (
                    <div className="flex-1 flex items-center justify-center rounded-lg border border-dashed border-[#30363d]/70 px-3 py-6 text-[11px] text-[#8b949e]/70 text-center">
                      Drop a card here
                    </div>
                  ) : (
                    <>
                      {visibleItems.map((job) => {
                        const initial = (job.company || "?").trim().charAt(0).toUpperCase();
                        const jobId = getEffectiveJobId(job);
                        const daysInStage = getDaysSince(job.statusChangedAt);
                        const shortDate = formatShortDate(job.appliedDate);
                        const safeUrl = formatSafeUrl(job.url);
                        const isDragging = draggingId === job.id;

                        return (
                          <article
                            key={job.id}
                            draggable
                            onDragStart={(e) => {
                              setDraggingId(job.id);
                              e.dataTransfer.setData("text/plain", job.id);
                              e.dataTransfer.effectAllowed = "move";
                            }}
                            onDragEnd={() => {
                              setDraggingId(null);
                              setDragOverStatus(null);
                            }}
                            onClick={() => onEditJob(job)}
                            className={`group rounded-lg border border-[#30363d] bg-[#0d1117] hover:border-[#8b949e]/60 hover:bg-[#161b22] p-2.5 cursor-grab active:cursor-grabbing transition-all select-none ${
                              isRejected ? "opacity-75 hover:opacity-100" : ""
                            } ${isDragging ? "opacity-40 scale-[0.98]" : ""}`}
                          >
                            <div className="flex items-start gap-2">
                              <div
                                className={`w-7 h-7 rounded-md border text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5 ${style.avatar}`}
                              >
                                {initial}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-1.5">
                                  <p className="text-xs font-semibold text-[#f0f6fc] truncate">
                                    {job.company}
                                  </p>
                                  {safeUrl && (
                                    <a
                                      href={safeUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="text-[#8b949e] hover:text-[#58a6ff] shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
                                      title="Open posting"
                                    >
                                      <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                                      </svg>
                                    </a>
                                  )}
                                </div>
                                <p className="text-[11px] text-[#c9d1d9] line-clamp-2 leading-snug mt-0.5">
                                  {job.role}
                                </p>
                              </div>
                            </div>

                            {/* Badges */}
                            {(jobId || job.deadlineDate) && (
                              <div className="flex flex-wrap items-center gap-1 mt-2">
                                {job.deadlineDate && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#d29922]/15 text-[#d29922] border border-[#d29922]/25">
                                    Next {formatShortDate(job.deadlineDate)}
                                  </span>
                                )}
                                {jobId && (
                                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#21262d] text-[#8b949e] truncate max-w-[140px]">
                                    {jobId}
                                  </span>
                                )}
                              </div>
                            )}

                            {/* Footer */}
                            <div className="flex items-center justify-between gap-2 mt-2 pt-1.5 border-t border-[#30363d]/40 text-[10px] text-[#8b949e]">
                              <span>
                                {shortDate || "—"}
                                {daysInStage !== null && daysInStage > 0 && !isRejected && (
                                  <span className="text-[#8b949e]/70"> · {daysInStage}d in stage</span>
                                )}
                              </span>
                              {job.notes?.trim() && (
                                <span className="inline-flex items-center gap-1 text-[#8b949e]" title="Has notes">
                                  <span className="w-1.5 h-1.5 rounded-full bg-[#58a6ff]/70" />
                                  note
                                </span>
                              )}
                            </div>
                          </article>
                        );
                      })}

                      {hiddenCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setExpandedCols((prev) => ({ ...prev, [status]: true }))}
                          className="w-full py-1.5 rounded-lg border border-[#30363d] bg-[#0d1117]/60 hover:bg-[#21262d] text-[11px] text-[#8b949e] hover:text-[#f0f6fc] font-medium transition-colors cursor-pointer"
                        >
                          Show {hiddenCount} more
                        </button>
                      )}
                      {!isUnlimited && expandedCols[status] && items.length > COLUMN_LIMIT && (
                        <button
                          type="button"
                          onClick={() => setExpandedCols((prev) => ({ ...prev, [status]: false }))}
                          className="w-full py-1.5 rounded-lg text-[11px] text-[#8b949e] hover:text-[#f0f6fc] transition-colors cursor-pointer"
                        >
                          Show less
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>

      <EditJobModal
        job={editingJob}
        isOpen={!!editingJob}
        onClose={() => onEditJob(null)}
        onSave={onSaveEdit}
        onDelete={onDeleteJob}
        existingJobs={allJobs || jobs}
      />
    </div>
  );
}
