"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import ClearableInput from "@/components/ClearableInput";
import { useAuth } from "@/context/AuthContext";
import {
  extractJobIdFromUrl,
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
  rawPageText: string;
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
    rawPageText:
      "OpenAI Careers · Apply for this job · Software Engineer, New Grad · San Francisco, CA · Compensation: $195,000 - $230,000 · Job ID: 6291044 · Requirements: BS/MS in Computer Science, strong proficiency in Python, TypeScript, or Go, experience building distributed web services.",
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
    rawPageText:
      "0000104 NVIDIA Corporation · Deep Learning Software Intern · Locations: US, CA, Santa Clara (Hybrid) · Requisition ID: JR2609184 · Pay: $64/hr · Pursuing BS/MS/PhD in CS/CE, hands-on C++, Python, PyTorch, GPU profiling.",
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
    rawPageText:
      "Stripe · Software Engineer, New Grad · Seattle, WA (Hybrid) · Req 6048211 · $155k - $175k · BS/MS in CS, distributed systems, APIs, TypeScript, Ruby, Go, or Java.",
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

function extractSalaryFromText(text: string): string {
  const match = text.match(/\$\d{2,3}(?:,\d{3}|k)?(?:\s*[-–to]+\s*\$\d{2,3}(?:,\d{3}|k)?)?(?:\s*\/\s*(?:hr|hour|yr|year))?/i);
  return match ? match[0].trim() : "";
}

async function requestAiExtraction(
  payload: { url: string; title?: string; text: string },
  signal: AbortSignal
) {
  const started = performance.now();
  const res = await fetch("/api/extract-job", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url: payload.url.slice(0, 500),
      title: (payload.title || "").slice(0, 240),
      text: payload.text.slice(0, 2500),
    }),
    signal,
  });
  const elapsedMs = Math.round(performance.now() - started);
  const json = await res.json().catch(() => null);
  return { status: res.status, ok: res.ok, json, elapsedMs };
}

function getCurrentTimestamp(): number {
  return Date.now();
}

export default function ExtensionSimulator() {
  const { user } = useAuth();
  const [newGradCycle, internCycle] = useMemo(() => getDemoCycles(), []);

  const [mode, setMode] = useState<"samples" | "custom">("samples");
  const [selectedId, setSelectedId] = useState<string>(SAMPLE_POSTINGS[0].id);
  const selected = useMemo(
    () => SAMPLE_POSTINGS.find((p) => p.id === selectedId) ?? SAMPLE_POSTINGS[0],
    [selectedId]
  );

  // Custom paste inputs
  const [customUrl, setCustomUrl] = useState("");
  const [customText, setCustomText] = useState("");

  // Popup form fields
  const [isScanning, setIsScanning] = useState(false);
  const [company, setCompany] = useState(selected.company);
  const [role, setRole] = useState(selected.role);
  const [location, setLocation] = useState(selected.location);
  const [salary, setSalary] = useState(selected.salary);
  const [jobId, setJobId] = useState(selected.jobId);
  const [activeUrl, setActiveUrl] = useState(selected.url);
  const [status, setStatus] = useState<ApplicationStatus>("Applied");
  const [cycle, setCycle] = useState(selected.kind === "newgrad" ? newGradCycle : internCycle);
  const [requirements, setRequirements] = useState<string[]>(selected.requirements);

  const [extractMeta, setExtractMeta] = useState<{ label: string; isError?: boolean } | null>(null);
  const [localJobs, setLocalJobs] = useState<JobApplication[]>([]);
  const [savedNotice, setSavedNotice] = useState<{ message: string; savedToTracker: boolean } | null>(null);
  const lastScanAtRef = useRef<number>(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const rafId = requestAnimationFrame(() => {
      setLocalJobs(loadLocalJobsList());
    });
    return () => {
      cancelAnimationFrame(rafId);
      abortRef.current?.abort();
    };
  }, []);

  const runLiveAiExtraction = async (payload: {
    url: string;
    title?: string;
    text: string;
    fallback?: SamplePosting;
  }) => {
    const now = getCurrentTimestamp();
    if (now - lastScanAtRef.current < 1000) {
      setExtractMeta({ label: "Please wait a moment before scanning again.", isError: true });
      return;
    }
    lastScanAtRef.current = now;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setSavedNotice(null);
    setExtractMeta(null);
    setIsScanning(true);

    try {
      const { status: httpStatus, ok, json, elapsedMs } = await requestAiExtraction(
        payload,
        controller.signal
      );

      if (httpStatus === 429) {
        const wait = json?.retryAfterSec ? ` Try again in ${json.retryAfterSec}s.` : "";
        if (payload.fallback) {
          applyFallback(payload.fallback);
          setExtractMeta({ label: `Rate limited — loaded local fallback.${wait}`, isError: true });
        } else {
          setExtractMeta({ label: `Rate limit reached.${wait}`, isError: true });
        }
        return;
      }

      if (ok && json?.ok) {
        const extractedId = json.jobId || extractJobIdFromUrl(payload.url) || payload.fallback?.jobId || "";
        const detectedSalary = json.salary || payload.fallback?.salary || extractSalaryFromText(payload.text);
        const extractedRole = json.role || payload.fallback?.role || "";
        const isIntern = /\bintern\b|\bco-?op\b/i.test(extractedRole);

        setCompany(json.company || payload.fallback?.company || "");
        setRole(extractedRole);
        setLocation(json.location || payload.fallback?.location || "");
        setSalary(detectedSalary);
        setJobId(extractedId);
        setActiveUrl(payload.url || "#");
        setStatus("Applied");
        setCycle(isIntern ? internCycle : newGradCycle);
        setRequirements(payload.fallback?.requirements || []);
        setLocalJobs(loadLocalJobsList());
        setExtractMeta({ label: `Extracted in ${elapsedMs}ms` });
        return;
      }

      if (json?.reason === "fetch_blocked") {
        const fallbackId = extractJobIdFromUrl(payload.url) || "";
        setJobId(fallbackId);
        setActiveUrl(payload.url || "#");
        setExtractMeta({
          label:
            "This website blocks direct URL fetching — paste the job text below, or install the Chrome extension to capture it directly from your tab.",
          isError: true,
        });
        return;
      }

      if (payload.fallback) {
        applyFallback(payload.fallback);
        setExtractMeta({ label: "Extracted via local fallback" });
      } else {
        const fallbackId = extractJobIdFromUrl(payload.url) || "";
        setJobId(fallbackId);
        setActiveUrl(payload.url || "#");
        setSalary(extractSalaryFromText(payload.text));
        setExtractMeta({
          label: "Could not auto-extract all fields — paste more posting text or edit manually.",
          isError: true,
        });
      }
    } catch (err) {
      if ((err as Error)?.name === "AbortError") return;
      if (payload.fallback) {
        applyFallback(payload.fallback);
        setExtractMeta({ label: "Extracted via local fallback" });
      } else {
        setExtractMeta({ label: "Extraction failed — check your connection and retry.", isError: true });
      }
    } finally {
      setIsScanning(false);
    }
  };

  const applyFallback = (posting: SamplePosting) => {
    setCompany(posting.company);
    setRole(posting.role);
    setLocation(posting.location);
    setSalary(posting.salary);
    setJobId(posting.jobId);
    setActiveUrl(posting.url);
    setStatus("Applied");
    setCycle(posting.kind === "newgrad" ? newGradCycle : internCycle);
    setRequirements(posting.requirements);
    setLocalJobs(loadLocalJobsList());
  };

  const handleSelectSample = (posting: SamplePosting) => {
    setMode("samples");
    setSelectedId(posting.id);
    void runLiveAiExtraction({
      url: posting.url,
      title: `${posting.role} - ${posting.company}`,
      text: posting.rawPageText,
      fallback: posting,
    });
  };

  const handleCustomExtract = () => {
    const trimmedUrl = customUrl.trim();
    const trimmedText = customText.trim();
    if (!trimmedUrl && !trimmedText) {
      setExtractMeta({ label: "Paste a job URL or job description text first.", isError: true });
      return;
    }
    void runLiveAiExtraction({
      url: trimmedUrl,
      text: trimmedText,
    });
  };

  const handleRescan = () => {
    if (mode === "custom") {
      handleCustomExtract();
    } else {
      handleSelectSample(selected);
    }
  };

  const duplicateMatch = useMemo(() => {
    if (isScanning || !company.trim()) return null;
    return findDuplicateJob(
      {
        company,
        role,
        url: activeUrl,
        jobId: jobId || undefined,
        appliedDate: getLocalDateString(),
      },
      localJobs
    );
  }, [isScanning, company, role, activeUrl, jobId, localJobs]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!company.trim() || !role.trim()) return;

    const today = getLocalDateString();
    const nowIso = new Date().toISOString();
    const rawUrl = activeUrl.trim();
    const cleanUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : "#";
    const newJob: JobApplication = {
      id: `sim-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      company: company.trim(),
      role: role.trim(),
      status,
      appliedDate: today,
      url: cleanUrl,
      notes:
        mode === "custom"
          ? "Clipped via JobTrace Extension Simulator."
          : `Clipped via JobTrace Extension Simulator (${selected.source}).`,
      keyRequirements: requirements.length > 0 ? requirements : undefined,
      salary: salary.trim() || undefined,
      location: location.trim() || undefined,
      jobId: jobId.trim() || extractJobIdFromUrl(cleanUrl) || undefined,
      cycle,
      statusHistory: [{ status, at: nowIso }],
      createdAt: nowIso,
    };

    if (user) {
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
            Runs the same live extraction &amp; duplicate detection as the Chrome extension — no install required.
          </p>
        </div>
        <span className="inline-flex items-center self-start sm:self-auto px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide bg-[#c98850]/15 text-[#c98850] border border-[#c98850]/30">
          Live Preview
        </span>
      </div>

      <div className="border border-[#30363d] bg-[#161b22] rounded-xl overflow-hidden">
        {/* Simulated Chrome Browser Tab Strip */}
        <div className="px-3 pt-2 bg-[#161b22] border-b border-[#30363d] flex flex-wrap items-end gap-1.5">
          <div className="flex items-center gap-1.5 pb-2 mr-2 shrink-0">
            <span className="w-2.5 h-2.5 rounded-full bg-[#30363d]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#30363d]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#30363d]" />
          </div>
          <button
            type="button"
            onClick={() => setMode("samples")}
            className={`px-3 py-1.5 rounded-t-lg text-xs flex items-center gap-1.5 cursor-pointer transition-colors shrink-0 border-t border-x -mb-px ${
              mode === "samples"
                ? "bg-[#0d1117] text-[#f0f6fc] font-semibold border-[#30363d]"
                : "bg-[#21262d]/60 hover:bg-[#21262d] text-[#c9d1d9] hover:text-[#f0f6fc] font-medium border-transparent"
            }`}
          >
            <svg className="w-3.5 h-3.5 text-[#58a6ff]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
            </svg>
            Sample Job Pages
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("custom");
              setSavedNotice(null);
              setExtractMeta(null);
            }}
            className={`px-3 py-1.5 rounded-t-lg text-xs flex items-center gap-1.5 cursor-pointer transition-colors shrink-0 border-t border-x -mb-px ${
              mode === "custom"
                ? "bg-[#0d1117] text-[#f0f6fc] font-semibold border-[#30363d]"
                : "bg-[#21262d]/60 hover:bg-[#21262d] text-[#c9d1d9] hover:text-[#f0f6fc] font-medium border-transparent"
            }`}
          >
            <svg className="w-3.5 h-3.5 text-[#c98850]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            Paste Any Real Job
          </button>
        </div>

        {/* Simulated Browser URL Bar */}
        <div className="px-3.5 py-2.5 border-b border-[#30363d] bg-[#0d1117] flex items-center gap-2.5 flex-wrap">
          <div className="flex-1 min-w-[180px] truncate font-mono text-[11px] text-[#8b949e] bg-[#161b22] border border-[#30363d] rounded-md px-2.5 py-1">
            {mode === "custom" ? customUrl.trim() || "Paste any job posting URL below…" : activeUrl}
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

        {/* Body: Left Sample/Custom Input + Right Extension Popup Replica */}
        <div className="p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Column */}
          <div className="lg:col-span-6 space-y-3">
            {mode === "samples" ? (
              <>
                <div className="space-y-2">
                  {SAMPLE_POSTINGS.map((posting) => {
                    const isActive = posting.id === selected.id;
                    return (
                      <button
                        key={posting.id}
                        type="button"
                        onClick={() => handleSelectSample(posting)}
                        disabled={isScanning}
                        className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer disabled:opacity-60 ${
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
                  Click any card to test live extraction, or switch to{" "}
                  <strong className="text-[#c9d1d9]">Paste Any Real Job</strong> to test your own posting.
                </p>
              </>
            ) : (
              <div className="space-y-3 rounded-lg border border-[#30363d] bg-[#0d1117] p-3.5 text-xs">
                <div className="space-y-1">
                  <label className="block text-[10px] font-medium text-[#8b949e] uppercase tracking-wide">
                    Job Posting URL
                  </label>
                  <ClearableInput
                    type="url"
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    onClear={() => setCustomUrl("")}
                    placeholder="https://boards.greenhouse.io/company/jobs/123456"
                    className="w-full rounded-md border border-[#30363d] bg-[#161b22] px-2.5 py-1.5 text-xs text-[#f0f6fc] placeholder-[#8b949e] outline-none focus:border-[#58a6ff]"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="block text-[10px] font-medium text-[#8b949e] uppercase tracking-wide">
                      Job Posting Text (optional — if site blocks fetch)
                    </label>
                    {customText.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCustomText("")}
                        className="text-[10px] text-[#8b949e] hover:text-[#f0f6fc] cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={5}
                    value={customText}
                    onChange={(e) => setCustomText(e.target.value)}
                    placeholder="Optional: paste job description text if a site (like LinkedIn) blocks direct URL fetching…"
                    className="w-full rounded-md border border-[#30363d] bg-[#161b22] px-2.5 py-2 text-xs text-[#f0f6fc] placeholder-[#8b949e] outline-none focus:border-[#58a6ff] resize-y"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleCustomExtract}
                  disabled={isScanning || (!customUrl.trim() && !customText.trim())}
                  className="w-full py-2 px-3 rounded-md bg-[#1f6feb]/15 hover:bg-[#1f6feb]/25 border border-[#58a6ff]/45 text-[#58a6ff] hover:text-[#79c0ff] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isScanning ? "Extracting…" : "Extract Details →"}
                </button>

                <p className="text-[11px] text-[#8b949e]">
                  Fetches public job pages automatically. For login-gated sites (LinkedIn, Workday), paste the text or use the Chrome extension directly on the tab.
                </p>
              </div>
            )}
          </div>

          {/* Right Column: Extension Popup Card */}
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
                  onClick={handleRescan}
                  disabled={isScanning}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-md border border-[#58a6ff]/45 bg-[#1f6feb]/15 hover:bg-[#1f6feb]/25 text-[#58a6ff] hover:text-[#79c0ff] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <svg
                    className={`w-3.5 h-3.5 ${isScanning ? "animate-spin" : ""}`}
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth="2.2"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                    />
                  </svg>
                  {isScanning ? "Scanning…" : "Re-scan"}
                </button>
              </div>

              <form onSubmit={handleSave} className="p-3.5 space-y-2.5 text-xs">
                {/* Extraction Status Meta */}
                {extractMeta && (
                  <div
                    className={`rounded-md px-2.5 py-1.5 text-[11px] border ${
                      extractMeta.isError
                        ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                        : "border-[#58a6ff]/30 bg-[#58a6ff]/10 text-[#58a6ff]"
                    }`}
                  >
                    {extractMeta.label}
                  </div>
                )}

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
                      Extracting job details…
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
                          className="w-full rounded-md border border-[#30363d] bg-[#161b22] px-2.5 py-1.5 text-xs text-[#f0f6fc] outline-none focus:border-[#58a6ff]"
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
                          className="w-full rounded-md border border-[#30363d] bg-[#161b22] px-2.5 py-1.5 text-xs text-[#f0f6fc] outline-none focus:border-[#58a6ff]"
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

                    {/* Job ID & Extracted Key Requirements */}
                    {(jobId || requirements.length > 0) && (
                      <div className="space-y-1 pt-0.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-medium text-[#8b949e] uppercase tracking-wide">
                            {requirements.length > 0 ? "Extracted Requirements" : "Extracted Job ID"}
                          </span>
                          {jobId && (
                            <span className="font-mono text-[10px] text-[#8b949e]">
                              ID: {jobId}
                            </span>
                          )}
                        </div>
                        {requirements.length > 0 && (
                          <ul className="rounded-md border border-[#30363d] bg-[#161b22] px-2.5 py-2 space-y-1 text-[11px] text-[#c9d1d9]">
                            {requirements.map((req, idx) => (
                              <li key={idx} className="flex items-start gap-1.5">
                                <span className="text-[#58a6ff] mt-0.5">•</span>
                                <span>{req}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={!company.trim() || !role.trim()}
                      className="w-full py-2 px-3 rounded-md bg-[#238636] hover:bg-[#2ea043] text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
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
