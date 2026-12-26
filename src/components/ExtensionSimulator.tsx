"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import {
  findDuplicateJob,
  formatDuplicateMessage,
  getLocalDateString,
} from "@/lib/jobId";
import {
  getDemoCycles,
  getLocalJobsStorageKey,
  isDemoMode,
} from "@/lib/demoData";
import type { ApplicationStatus, JobApplication } from "@/types/job";

interface SamplePosting {
  id: string;
  source: string;
  badge: string;
  company: string;
  role: string;
  location: string;
  salary: string;
  url: string;
  jobId: string;
  kind: "newgrad" | "intern";
  snippet: string;
  requirements: string[];
}

const SAMPLE_POSTINGS: SamplePosting[] = [
  {
    id: "openai-ng",
    source: "Greenhouse",
    badge: "New Grad",
    company: "OpenAI",
    role: "Software Engineer, New Grad",
    location: "San Francisco, CA",
    salary: "$195k - $230k",
    url: "https://boards.greenhouse.io/openai/jobs/6291044",
    jobId: "6291044",
    kind: "newgrad",
    snippet: "Build reliable product & inference infrastructure powering millions of daily developers.",
    requirements: [
      "BS/MS in Computer Science or equivalent engineering experience",
      "Strong proficiency in Python, TypeScript, or Go",
      "Experience building scalable distributed web services",
    ],
  },
  {
    id: "nvidia-intern",
    source: "Workday",
    badge: "Internship",
    company: "NVIDIA",
    role: "Deep Learning Software Intern",
    location: "Santa Clara, CA (Hybrid)",
    salary: "$64/hr",
    url: "https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/US-CA-Santa-Clara/Deep-Learning-Software-Intern_JR2609184",
    jobId: "JR2609184",
    kind: "intern",
    snippet: "Optimize inference kernels and developer tooling across next-generation GPU architectures.",
    requirements: [
      "Pursuing BS/MS/PhD in CS, CE, or Electrical Engineering",
      "Hands-on experience with C++, Python, and PyTorch",
      "Familiarity with GPU profiling or systems performance",
    ],
  },
  {
    id: "stripe-dup",
    source: "Career Portal",
    badge: "Duplicate Test",
    company: "Stripe",
    role: "Software Engineer, New Grad",
    location: "Seattle, WA (Hybrid)",
    salary: "$155k - $175k",
    url: "https://stripe.com/jobs/listing/software-engineer-new-grad/6048211",
    jobId: "6048211",
    kind: "newgrad",
    snippet: "Matches an existing posting in Demo Mode so you can see real-time duplicate detection.",
    requirements: [
      "BS/MS in Computer Science or equivalent practical experience",
      "Strong fundamentals in distributed systems and APIs",
      "Proficiency in TypeScript, Ruby, Go, or Java",
    ],
  },
];

function loadLocalJobsList(): JobApplication[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(getLocalJobsStorageKey());
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Record<string, JobApplication>;
    return Object.values(parsed);
  } catch {
    return [];
  }
}

export default function ExtensionSimulator() {
  const { user } = useAuth();
  const [newGradCycle, internCycle] = useMemo(() => getDemoCycles(), []);

  const [selectedId, setSelectedId] = useState<string>(SAMPLE_POSTINGS[0].id);
  const selected = useMemo(
    () => SAMPLE_POSTINGS.find((p) => p.id === selectedId) ?? SAMPLE_POSTINGS[0],
    [selectedId]
  );

  const [isScanning, setIsScanning] = useState(false);
  const [company, setCompany] = useState(selected.company);
  const [role, setRole] = useState(selected.role);
  const [location, setLocation] = useState(selected.location);
  const [salary, setSalary] = useState(selected.salary);
  const [status, setStatus] = useState<ApplicationStatus>("Applied");
  const [cycle, setCycle] = useState(selected.kind === "newgrad" ? newGradCycle : internCycle);
  const [requirements, setRequirements] = useState<string[]>(selected.requirements);

  const [localJobs, setLocalJobs] = useState<JobApplication[]>([]);
  const [savedNotice, setSavedNotice] = useState<{ message: string; savedToTracker: boolean } | null>(null);
  const scanTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const rafId = requestAnimationFrame(() => {
      setLocalJobs(loadLocalJobsList());
    });
    return () => {
      cancelAnimationFrame(rafId);
      if (scanTimerRef.current) clearTimeout(scanTimerRef.current);
    };
  }, []);

  const triggerScan = (posting: SamplePosting) => {
    if (scanTimerRef.current) clearTimeout(scanTimerRef.current);
    setSelectedId(posting.id);
    setSavedNotice(null);
    setIsScanning(true);

    scanTimerRef.current = setTimeout(() => {
      setCompany(posting.company);
      setRole(posting.role);
      setLocation(posting.location);
      setSalary(posting.salary);
      setStatus("Applied");
      setCycle(posting.kind === "newgrad" ? newGradCycle : internCycle);
      setRequirements(posting.requirements);
      setLocalJobs(loadLocalJobsList());
      setIsScanning(false);
    }, 380);
  };

  const duplicateMatch = useMemo(() => {
    if (isScanning || !company.trim()) return null;
    return findDuplicateJob(
      {
        company,
        role,
        url: selected.url,
        jobId: selected.jobId,
        appliedDate: getLocalDateString(),
      },
      localJobs
    );
  }, [isScanning, company, role, selected.url, selected.jobId, localJobs]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!company.trim() || !role.trim()) return;

    const today = getLocalDateString();
    const nowIso = new Date().toISOString();
    const newJob: JobApplication = {
      id: `sim-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      company: company.trim(),
      role: role.trim(),
      status,
      appliedDate: today,
      url: selected.url,
      notes: `Clipped via JobTrace Extension Simulator (${selected.source}).`,
      keyRequirements: requirements,
      salary: salary.trim() || undefined,
      location: location.trim() || undefined,
      jobId: selected.jobId,
      cycle,
      statusHistory: [{ status, at: nowIso }],
      createdAt: nowIso,
    };

    if (user) {
      // Signed-in users: keep simulator strictly sandboxed so real Supabase data is untouched
      setLocalJobs((prev) => [newJob, ...prev]);
      setSavedNotice({
        message: "Simulated clip complete (your signed-in account was not modified).",
        savedToTracker: false,
      });
      return;
    }

    try {
      const storageKey = getLocalJobsStorageKey();
      const raw = localStorage.getItem(storageKey);
      const current: Record<string, JobApplication> = raw ? JSON.parse(raw) : {};
      current[newJob.id] = newJob;
      localStorage.setItem(storageKey, JSON.stringify(current));
      setLocalJobs(Object.values(current));
      setSavedNotice({
        message: isDemoMode()
          ? `Saved ${newJob.company} to your Demo Mode tracker.`
          : `Saved ${newJob.company} to your local Guest tracker.`,
        savedToTracker: true,
      });
    } catch {
      setSavedNotice({
        message: "Simulated clip complete.",
        savedToTracker: false,
      });
    }
  };

  return (
    <section className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-xs font-semibold text-[#8b949e] uppercase tracking-wider">
            Interactive Extension Preview
          </h2>
          <p className="text-xs text-[#8b949e] mt-0.5">
            Try the extension popup right in your browser — no Chrome install required.
          </p>
        </div>
        <span className="inline-flex items-center self-start sm:self-auto px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide bg-[#c98850]/15 text-[#c98850] border border-[#c98850]/30">
          Live Simulator
        </span>
      </div>

      <div className="border border-[#30363d] bg-[#161b22] rounded-xl overflow-hidden">
        {/* Simulated Browser Top Bar */}
        <div className="px-3.5 py-2.5 border-b border-[#30363d] bg-[#0d1117] flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="w-2.5 h-2.5 rounded-full bg-[#30363d]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#30363d]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#30363d]" />
          </div>
          <div className="flex-1 min-w-[180px] truncate font-mono text-[11px] text-[#8b949e] bg-[#161b22] border border-[#30363d] rounded-md px-2.5 py-1">
            {selected.url}
          </div>
          <div
            className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-[#c98850]/40 bg-[#161b22] text-[11px] font-medium text-[#f0f6fc] shrink-0"
            title="JobTrace Extension Active"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 4 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path
                d="M24 16V10C24 7.8 25.8 6 28 6H36C38.2 6 40 7.8 40 10V16"
                stroke="#c98850"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <rect x="8" y="16" width="48" height="42" rx="7" fill="#96522c" stroke="#161b22" strokeWidth="3.5" />
              <path
                d="M8 23C8 19.1 11.1 16 15 16H49C52.9 16 56 19.1 56 23V36C56 37 55 38 54 38H44L41 42H23L20 38H10C9 38 8 37 8 36V23Z"
                fill="#b86938"
                stroke="#161b22"
                strokeWidth="3.5"
                strokeLinejoin="round"
              />
              <rect x="18" y="14" width="4" height="8" rx="1.5" fill="#e0a030" stroke="#161b22" strokeWidth="2" />
              <rect x="42" y="14" width="4" height="8" rx="1.5" fill="#e0a030" stroke="#161b22" strokeWidth="2" />
              <path
                d="M25 35 H39 C39.8 35 40.5 35.7 40.5 36.5 V38.5 C40.5 39.3 39.8 40 39 40 H34.5 V46.5 C34.5 47.3 33.8 48 33 48 H31 C30.2 48 29.5 47.3 29.5 46.5 V40 H25 C24.2 40 23.5 39.3 23.5 38.5 V36.5 C23.5 35.7 24.2 35 25 35 Z"
                fill="#e0a030"
                stroke="#161b22"
                strokeWidth="2.5"
                strokeLinejoin="round"
              />
            </svg>
            <span className="hidden sm:inline">Pinned</span>
          </div>
        </div>

        {/* Body: Left Sample Page Picker + Right Extension Popup Replica */}
        <div className="p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Sample Job Pages */}
          <div className="lg:col-span-6 space-y-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8b949e]">
              1. Pick a sample job page
            </div>

            <div className="space-y-2">
              {SAMPLE_POSTINGS.map((posting) => {
                const isActive = posting.id === selected.id;
                return (
                  <button
                    key={posting.id}
                    type="button"
                    onClick={() => triggerScan(posting)}
                    className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                      isActive
                        ? "border-[#58a6ff]/60 bg-[#0d1117]"
                        : "border-[#30363d] bg-[#0d1117]/50 hover:bg-[#0d1117] hover:border-[#8b949e]/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#f0f6fc]">
                        {posting.company} — {posting.role}
                      </span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#21262d] text-[#8b949e] border border-[#30363d] shrink-0">
                        {posting.source}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#8b949e] mt-1">{posting.snippet}</p>
                    <div className="flex items-center gap-2 mt-2 text-[10px] text-[#8b949e]">
                      <span className="px-1.5 py-0.5 rounded bg-[#161b22] border border-[#30363d] text-[#c9d1d9]">
                        {posting.badge}
                      </span>
                      <span>{posting.location}</span>
                      <span>·</span>
                      <span className="font-mono">{posting.salary}</span>
                    </div>
                  </button>
                );
              })}
            </div>

            <p className="text-[11px] text-[#8b949e] leading-relaxed">
              Tip: If you&apos;re in <strong className="text-[#c9d1d9]">Demo Mode</strong>, pick{" "}
              <strong className="text-[#c9d1d9]">Stripe</strong> to see real-time duplicate detection, or save{" "}
              <strong className="text-[#c9d1d9]">OpenAI / NVIDIA</strong> and view it live in your tracker.
            </p>
          </div>

          {/* Right: Extension Popup Card */}
          <div className="lg:col-span-6 flex justify-center lg:justify-end">
            <div className="w-full max-w-[360px] rounded-xl border border-[#30363d] bg-[#0d1117] shadow-2xl overflow-hidden">
              {/* Popup Header */}
              <div className="px-3.5 py-2.5 border-b border-[#30363d] bg-[#161b22] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <svg className="w-4 h-4 shrink-0" viewBox="0 4 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <path
                      d="M24 16V10C24 7.8 25.8 6 28 6H36C38.2 6 40 7.8 40 10V16"
                      stroke="#c98850"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <rect x="8" y="16" width="48" height="42" rx="7" fill="#96522c" stroke="#161b22" strokeWidth="3.5" />
                    <path
                      d="M8 23C8 19.1 11.1 16 15 16H49C52.9 16 56 19.1 56 23V36C56 37 55 38 54 38H44L41 42H23L20 38H10C9 38 8 37 8 36V23Z"
                      fill="#b86938"
                      stroke="#161b22"
                      strokeWidth="3.5"
                      strokeLinejoin="round"
                    />
                    <rect x="18" y="14" width="4" height="8" rx="1.5" fill="#e0a030" stroke="#161b22" strokeWidth="2" />
                    <rect x="42" y="14" width="4" height="8" rx="1.5" fill="#e0a030" stroke="#161b22" strokeWidth="2" />
                    <path
                      d="M25 35 H39 C39.8 35 40.5 35.7 40.5 36.5 V38.5 C40.5 39.3 39.8 40 39 40 H34.5 V46.5 C34.5 47.3 33.8 48 33 48 H31 C30.2 48 29.5 47.3 29.5 46.5 V40 H25 C24.2 40 23.5 39.3 23.5 38.5 V36.5 C23.5 35.7 24.2 35 25 35 Z"
                      fill="#e0a030"
                      stroke="#161b22"
                      strokeWidth="2.5"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span className="text-xs font-bold text-[#f0f6fc] tracking-tight">JobTrace</span>
                </div>

                <button
                  type="button"
                  onClick={() => triggerScan(selected)}
                  className="text-[11px] text-[#8b949e] hover:text-[#f0f6fc] px-2 py-0.5 rounded border border-[#30363d] bg-[#21262d] hover:bg-[#30363d] transition-colors cursor-pointer"
                >
                  {isScanning ? "Scanning…" : "Re-scan"}
                </button>
              </div>

              <form onSubmit={handleSave} className="p-3.5 space-y-2.5 text-xs">
                {/* Duplicate Warning Banner */}
                {duplicateMatch && (
                  <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-300 space-y-0.5">
                    <div className="font-semibold flex items-center gap-1.5">
                      <span>Already Applied</span>
                    </div>
                    <p className="text-[#c9d1d9] leading-snug">
                      {formatDuplicateMessage(duplicateMatch)}
                    </p>
                  </div>
                )}

                {/* Saved Confirmation */}
                {savedNotice && (
                  <div className="rounded-md border border-[#2ea043]/40 bg-[#238636]/15 px-2.5 py-2 text-[11px] text-[#3fb950] flex items-center justify-between gap-2">
                    <span>{savedNotice.message}</span>
                    {savedNotice.savedToTracker && (
                      <Link href="/" className="text-[#58a6ff] hover:underline font-medium shrink-0">
                        View →
                      </Link>
                    )}
                  </div>
                )}

                {isScanning ? (
                  <div className="py-10 text-center space-y-2">
                    <div className="inline-block w-4 h-4 rounded-full border-2 border-[#58a6ff] border-t-transparent animate-spin" />
                    <p className="text-[11px] text-[#8b949e]">
                      Extracting posting fields from {selected.source}…
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="space-y-1">
                      <label className="block text-[10px] font-medium text-[#8b949e] uppercase tracking-wide">
                        Company *
                      </label>
                      <input
                        type="text"
                        value={company}
                        onChange={(e) => setCompany(e.target.value)}
                        className="w-full rounded-md border border-[#30363d] bg-[#161b22] px-2.5 py-1.5 text-xs text-[#f0f6fc] outline-none focus:border-[#58a6ff]"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[10px] font-medium text-[#8b949e] uppercase tracking-wide">
                        Role *
                      </label>
                      <input
                        type="text"
                        value={role}
                        onChange={(e) => setRole(e.target.value)}
                        className="w-full rounded-md border border-[#30363d] bg-[#161b22] px-2.5 py-1.5 text-xs text-[#f0f6fc] outline-none focus:border-[#58a6ff]"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="block text-[10px] font-medium text-[#8b949e] uppercase tracking-wide">
                          Location
                        </label>
                        <input
                          type="text"
                          value={location}
                          onChange={(e) => setLocation(e.target.value)}
                          className="w-full rounded-md border border-[#30363d] bg-[#161b22] px-2 py-1.5 text-xs text-[#f0f6fc] outline-none focus:border-[#58a6ff]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[10px] font-medium text-[#8b949e] uppercase tracking-wide">
                          Salary
                        </label>
                        <input
                          type="text"
                          value={salary}
                          onChange={(e) => setSalary(e.target.value)}
                          className="w-full rounded-md border border-[#30363d] bg-[#161b22] px-2 py-1.5 text-xs text-[#f0f6fc] outline-none focus:border-[#58a6ff]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="block text-[10px] font-medium text-[#8b949e] uppercase tracking-wide">
                          Status
                        </label>
                        <select
                          value={status}
                          onChange={(e) => setStatus(e.target.value as ApplicationStatus)}
                          className="w-full rounded-md border border-[#30363d] bg-[#161b22] px-2 py-1.5 text-xs text-[#f0f6fc] outline-none focus:border-[#58a6ff]"
                        >
                          <option value="Applied">Applied</option>
                          <option value="Interview">Interview</option>
                          <option value="Offer">Offer</option>
                          <option value="Rejected">Rejected</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[10px] font-medium text-[#8b949e] uppercase tracking-wide">
                          Cycle
                        </label>
                        <select
                          value={cycle}
                          onChange={(e) => setCycle(e.target.value)}
                          className="w-full rounded-md border border-[#30363d] bg-[#161b22] px-2 py-1.5 text-xs text-[#f0f6fc] outline-none focus:border-[#58a6ff]"
                        >
                          <option value={newGradCycle}>{newGradCycle}</option>
                          <option value={internCycle}>{internCycle}</option>
                        </select>
                      </div>
                    </div>

                    {/* Extracted Key Requirements */}
                    <div className="space-y-1 pt-0.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-medium text-[#8b949e] uppercase tracking-wide">
                          AI-Extracted Requirements
                        </span>
                        <span className="font-mono text-[10px] text-[#8b949e]">
                          ID: {selected.jobId}
                        </span>
                      </div>
                      <ul className="rounded-md border border-[#30363d] bg-[#161b22] px-2.5 py-2 space-y-1 text-[11px] text-[#c9d1d9]">
                        {requirements.map((req, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <span className="text-[#58a6ff] mt-0.5">•</span>
                            <span>{req}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="submit"
                      className="w-full py-2 px-3 rounded-md bg-[#238636] hover:bg-[#2ea043] text-white text-xs font-medium transition-colors cursor-pointer"
                    >
                      {duplicateMatch ? "Save Anyway to JobTrace" : "Save Application to JobTrace"}
                    </button>
                  </>
                )}
              </form>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
