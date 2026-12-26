import type { ApplicationStatus, JobApplication, StatusHistoryEntry } from "@/types/job";
import { getLocalDateString } from "@/lib/jobId";

export const GUEST_STORAGE_KEY = "job_tracker_guest_jobs";
export const DEMO_MODE_KEY = "jobtrace_demo_mode";
export const DEMO_JOBS_KEY = "jobtrace_demo_jobs";

function daysOffsetDate(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return getLocalDateString(d);
}

function daysOffsetIso(daysAgo: number): string {
  const d = new Date();
  d.setHours(15, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString();
}

export function getDemoCycles(): [string, string] {
  const year = new Date().getFullYear();
  return [`New Grad ${year}`, `Summer ${year}`];
}

interface DemoSeedSpec {
  id: string;
  company: string;
  role: string;
  kind: "newgrad" | "intern";
  status: ApplicationStatus;
  appliedDaysAgo: number;
  interviewDaysAgo?: number;
  finalDaysAgo?: number;
  deadlineInDays?: number;
  salary: string;
  location: string;
  url: string;
  jobId: string;
  notes: string;
  keyRequirements: string[];
}

export function buildDemoJobs(): Record<string, JobApplication> {
  const [newGradCycle, internCycle] = getDemoCycles();

  const specs: DemoSeedSpec[] = [
    // --- Applied (7) ---
    {
      id: "demo-stripe-ng",
      company: "Stripe",
      role: "Software Engineer, New Grad",
      kind: "newgrad",
      status: "Applied",
      appliedDaysAgo: 1,
      salary: "$155k - $175k",
      location: "Seattle, WA (Hybrid)",
      url: "https://stripe.com/jobs/listing/software-engineer-new-grad/6048211",
      jobId: "6048211",
      notes: "Applied via university recruiting portal with referral from former intern.",
      keyRequirements: [
        "BS/MS in Computer Science or equivalent practical experience",
        "Strong fundamentals in distributed systems, APIs, and relational databases",
        "Proficiency in TypeScript, Ruby, Go, or Java",
      ],
    },
    {
      id: "demo-vercel-intern",
      company: "Vercel",
      role: "Frontend Engineer Intern",
      kind: "intern",
      status: "Applied",
      appliedDaysAgo: 2,
      salary: "$58/hr",
      location: "Remote (US/CA)",
      url: "https://vercel.com/careers/frontend-engineer-intern-741920",
      jobId: "741920",
      notes: "Highlighted Next.js App Router & TypeScript projects in portfolio link.",
      keyRequirements: [
        "Experience building accessible React and Next.js web applications",
        "Strong CSS layout, performance profiling, and browser fundamentals",
        "Returning to a degree program following the internship",
      ],
    },
    {
      id: "demo-figma-intern",
      company: "Figma",
      role: "Software Engineer Intern, Systems",
      kind: "intern",
      status: "Applied",
      appliedDaysAgo: 4,
      salary: "$62/hr",
      location: "San Francisco, CA",
      url: "https://boards.greenhouse.io/figma/jobs/5192844",
      jobId: "5192844",
      notes: "Submitted resume + GitHub; OA usually sent within 1-2 weeks.",
      keyRequirements: [
        "Coursework in operating systems, compilers, or graphics",
        "Comfort working in C++, Rust, or TypeScript",
        "Track record of debugging performance-critical code",
      ],
    },
    {
      id: "demo-databricks-ng",
      company: "Databricks",
      role: "Software Engineer - New Grad",
      kind: "newgrad",
      status: "Applied",
      appliedDaysAgo: 6,
      salary: "$160k - $185k",
      location: "Mountain View, CA",
      url: "https://databricks.com/company/careers/university-recruiting/software-engineer-new-grad-7821933",
      jobId: "7821933",
      notes: "Completed CodeSignal GCA (825/850) immediately after applying.",
      keyRequirements: [
        "Strong algorithms, data structures, and concurrency knowledge",
        "Experience with Scala, Java, Python, or Go",
        "Interest in large-scale data infrastructure and cloud systems",
      ],
    },
    {
      id: "demo-cloudflare-intern",
      company: "Cloudflare",
      role: "Systems Engineer Intern",
      kind: "intern",
      status: "Applied",
      appliedDaysAgo: 9,
      salary: "$54/hr",
      location: "Austin, TX (Hybrid)",
      url: "https://boards.greenhouse.io/cloudflare/jobs/6120491",
      jobId: "6120491",
      notes: "Targeted Workers runtime & edge networking team.",
      keyRequirements: [
        "Understanding of TCP/IP, HTTP, DNS, and Linux internals",
        "Hands-on projects in Rust, Go, or C",
        "Ability to write clean tests and reason about latency",
      ],
    },
    {
      id: "demo-linear-ng",
      company: "Linear",
      role: "Product Engineer, New Grad",
      kind: "newgrad",
      status: "Applied",
      appliedDaysAgo: 14,
      salary: "$145k - $165k",
      location: "Remote",
      url: "https://linear.app/careers/product-engineer-new-grad",
      jobId: "LIN-409",
      notes: "Included short write-up on local-first state sync and keyboard UX.",
      keyRequirements: [
        "Deep care for UI polish, responsiveness, and interaction design",
        "Strong TypeScript and React state management skills",
        "Self-directed builder comfortable owning features end to end",
      ],
    },
    {
      id: "demo-wealthsimple-intern",
      company: "Wealthsimple",
      role: "Software Engineering Intern",
      kind: "intern",
      status: "Applied",
      appliedDaysAgo: 21,
      salary: "$46/hr CAD",
      location: "Toronto, ON (Hybrid)",
      url: "https://jobs.lever.co/wealthsimple/8c219a4f-102e-4f19-a08c-9e1c4b221011",
      jobId: "WS-2026-INT",
      notes: "Applied for 4-month summer co-op term on Core Investing team.",
      keyRequirements: [
        "Enrolled in Computer Science, Software Engineering, or related program",
        "Experience with Ruby on Rails, TypeScript, or React Native",
        "Familiarity with automated testing and CI/CD workflows",
      ],
    },

    // --- Interview (4) ---
    {
      id: "demo-ramp-ng",
      company: "Ramp",
      role: "Software Engineer, New Grad",
      kind: "newgrad",
      status: "Interview",
      appliedDaysAgo: 12,
      interviewDaysAgo: 4,
      deadlineInDays: 3,
      salary: "$165k - $190k",
      location: "New York, NY",
      url: "https://jobs.ashbyhq.com/ramp/a7e31902-4b2c-411f-9a22-6e90c3f84110",
      jobId: "RMP-9921",
      notes: "Passed recruiter screen & technical OA. Virtual onsite (2 coding + 1 system design) scheduled.",
      keyRequirements: [
        "Full-stack proficiency in TypeScript/React and Python/Elixir",
        "Strong product velocity and practical problem-solving",
        "Experience building reliable financial or high-throughput APIs",
      ],
    },
    {
      id: "demo-shopify-intern",
      company: "Shopify",
      role: "Backend Developer Intern",
      kind: "intern",
      status: "Interview",
      appliedDaysAgo: 16,
      interviewDaysAgo: 6,
      deadlineInDays: 5,
      salary: "$48/hr CAD",
      location: "Remote (Canada)",
      url: "https://www.shopify.com/careers/backend-developer-intern_JR2604812",
      jobId: "JR2604812",
      notes: "Life Story interview done; Pair Programming round coming up next week.",
      keyRequirements: [
        "Strong coding fundamentals in Ruby, Go, Python, or Java",
        "Comfortable debugging existing codebases and writing clean SQL",
        "Clear communication during collaborative pair programming",
      ],
    },
    {
      id: "demo-anthropic-ng",
      company: "Anthropic",
      role: "Software Engineer, Product (New Grad)",
      kind: "newgrad",
      status: "Interview",
      appliedDaysAgo: 19,
      interviewDaysAgo: 7,
      deadlineInDays: 4,
      salary: "$180k - $210k",
      location: "San Francisco, CA",
      url: "https://boards.greenhouse.io/anthropic/jobs/4491820",
      jobId: "4491820",
      notes: "Passed initial coding screen (async task queue). Final loop scheduled with product engineering.",
      keyRequirements: [
        "Strong TypeScript and Python engineering fundamentals",
        "Experience shipping full-stack web apps and LLM-powered workflows",
        "Ability to reason clearly about reliability and user trust",
      ],
    },
    {
      id: "demo-notion-intern",
      company: "Notion",
      role: "Full-Stack Engineering Intern",
      kind: "intern",
      status: "Interview",
      appliedDaysAgo: 24,
      interviewDaysAgo: 9,
      deadlineInDays: 6,
      salary: "$60/hr",
      location: "San Francisco, CA",
      url: "https://boards.greenhouse.io/notion/jobs/5831094",
      jobId: "5831094",
      notes: "Technical screen went well — built a mini block tree reducer in TypeScript. Waiting on final HM chat.",
      keyRequirements: [
        "Strong JavaScript/TypeScript and React fundamentals",
        "Interest in collaborative editors, state sync, and performance",
        "Prior internship or substantial open-source project experience",
      ],
    },

    // --- Offer (2) ---
    {
      id: "demo-brex-ng",
      company: "Brex",
      role: "Software Engineer I (New Grad)",
      kind: "newgrad",
      status: "Offer",
      appliedDaysAgo: 38,
      interviewDaysAgo: 26,
      finalDaysAgo: 8,
      deadlineInDays: 10,
      salary: "$162k + $35k equity",
      location: "New York, NY (Hybrid)",
      url: "https://boards.greenhouse.io/brex/jobs/6201944",
      jobId: "6201944",
      notes: "Verbal + written offer received ($162k base, $15k sign-on, $35k/yr equity). Decision deadline in 10 days.",
      keyRequirements: [
        "BS/MS in Computer Science graduating within 12 months",
        "Experience with backend microservices, Postgres, and REST/gRPC APIs",
        "Strong ownership and cross-functional collaboration",
      ],
    },
    {
      id: "demo-plaid-intern",
      company: "Plaid",
      role: "Software Engineering Intern",
      kind: "intern",
      status: "Offer",
      appliedDaysAgo: 42,
      interviewDaysAgo: 29,
      finalDaysAgo: 11,
      deadlineInDays: 7,
      salary: "$61/hr + housing",
      location: "San Francisco, CA",
      url: "https://jobs.lever.co/plaid/3a90e811-7d5c-4c04-b5e2-119f209c8a10",
      jobId: "PLD-2609",
      notes: "Offer extended for Developer Experience team! Includes $2,500/mo housing stipend.",
      keyRequirements: [
        "Pursuing a degree in CS or related technical field",
        "Experience with Go, TypeScript, or Python",
        "Strong testing discipline and API design instincts",
      ],
    },

    // --- Rejected after Interview (2) ---
    {
      id: "demo-airbnb-ng",
      company: "Airbnb",
      role: "Software Engineer, New Grad",
      kind: "newgrad",
      status: "Rejected",
      appliedDaysAgo: 46,
      interviewDaysAgo: 33,
      finalDaysAgo: 18,
      salary: "$165k - $185k",
      location: "San Francisco, CA",
      url: "https://careers.airbnb.com/positions/5910284",
      jobId: "5910284",
      notes: "Reached final round; tripped slightly on graph edge-case follow-up. Good feedback on system clarity.",
      keyRequirements: [
        "Strong algorithmic problem-solving and clean code structure",
        "Experience with Java, Kotlin, Ruby, or TypeScript",
        "Demonstrated passion for building consumer-scale products",
      ],
    },
    {
      id: "demo-discord-intern",
      company: "Discord",
      role: "Full-Stack Software Engineer Intern",
      kind: "intern",
      status: "Rejected",
      appliedDaysAgo: 34,
      interviewDaysAgo: 22,
      finalDaysAgo: 12,
      salary: "$56/hr",
      location: "San Francisco, CA",
      url: "https://boards.greenhouse.io/discord/jobs/5719032",
      jobId: "5719032",
      notes: "Passed phone screen; rejected after final round due to headcount fill on Core Chat team.",
      keyRequirements: [
        "Proficiency with React, TypeScript, and Python or Rust",
        "Experience building real-time or high-concurrency web features",
        "Strong debugging and profiling skills",
      ],
    },

    // --- Direct Rejected (3) ---
    {
      id: "demo-doordash-ng",
      company: "DoorDash",
      role: "Software Engineer, New Grad",
      kind: "newgrad",
      status: "Rejected",
      appliedDaysAgo: 27,
      finalDaysAgo: 17,
      salary: "$155k - $170k",
      location: "San Francisco, CA",
      url: "https://careers.doordash.com/jobs/6102845",
      jobId: "6102845",
      notes: "Automated rejection after HackerRank OA — cohort filled quickly.",
      keyRequirements: [
        "Strong foundations in Kotlin, Java, Go, or Python",
        "Experience with distributed backend services and SQL",
        "Graduating with BS/MS in Computer Science",
      ],
    },
    {
      id: "demo-coinbase-intern",
      company: "Coinbase",
      role: "Backend Engineering Intern",
      kind: "intern",
      status: "Rejected",
      appliedDaysAgo: 31,
      finalDaysAgo: 21,
      salary: "$55/hr",
      location: "Remote (US)",
      url: "https://www.coinbase.com/careers/positions/6081922",
      jobId: "6081922",
      notes: "Resume screen rejection — role closed early.",
      keyRequirements: [
        "Experience building APIs in Go, Ruby, or TypeScript",
        "Solid understanding of databases, security, and testing",
        "Returning to university after the summer term",
      ],
    },
    {
      id: "demo-netflix-ng",
      company: "Netflix",
      role: "New Grad Software Engineer",
      kind: "newgrad",
      status: "Rejected",
      appliedDaysAgo: 52,
      finalDaysAgo: 39,
      salary: "$180k - $200k",
      location: "Los Gatos, CA",
      url: "https://explore.jobs.netflix.net/careers/job/790298114022",
      jobId: "790298114022",
      notes: "Did not advance past CodeSignal assessment.",
      keyRequirements: [
        "Strong CS fundamentals and distributed systems coursework",
        "Proficiency in Java, Python, TypeScript, or C++",
        "High-autonomy builder who thrives with direct feedback",
      ],
    },
  ];

  const map: Record<string, JobApplication> = {};
  for (const spec of specs) {
    const appliedDate = daysOffsetDate(spec.appliedDaysAgo);
    const createdAt = daysOffsetIso(spec.appliedDaysAgo);
    const history: StatusHistoryEntry[] = [{ status: "Applied", at: createdAt }];

    let statusChangedAt: string | undefined;
    if (typeof spec.interviewDaysAgo === "number") {
      const at = daysOffsetIso(spec.interviewDaysAgo);
      history.push({ status: "Interview", at });
      statusChangedAt = at;
    }
    if (typeof spec.finalDaysAgo === "number") {
      const at = daysOffsetIso(spec.finalDaysAgo);
      history.push({ status: spec.status, at });
      statusChangedAt = at;
    }

    map[spec.id] = {
      id: spec.id,
      company: spec.company,
      role: spec.role,
      appliedDate,
      url: spec.url,
      status: spec.status,
      notes: spec.notes,
      keyRequirements: spec.keyRequirements,
      salary: spec.salary,
      location: spec.location,
      deadlineDate: typeof spec.deadlineInDays === "number" ? daysOffsetDate(-spec.deadlineInDays) : undefined,
      jobId: spec.jobId,
      cycle: spec.kind === "newgrad" ? newGradCycle : internCycle,
      statusChangedAt,
      statusHistory: history,
      createdAt,
    };
  }

  return map;
}

export function isDemoMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(DEMO_MODE_KEY) === "1";
  } catch {
    return false;
  }
}

export function getLocalJobsStorageKey(): string {
  return isDemoMode() ? DEMO_JOBS_KEY : GUEST_STORAGE_KEY;
}

export function hasDemoQueryParam(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const val = new URLSearchParams(window.location.search).get("demo");
    return val === "1" || val === "true";
  } catch {
    return false;
  }
}

export function stripDemoQueryParam(): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has("demo")) {
      url.searchParams.delete("demo");
      const next = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState({}, "", next);
    }
  } catch {}
}

export function loadDemoJobs(): Record<string, JobApplication> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(DEMO_JOBS_KEY);
    if (raw !== null) {
      return JSON.parse(raw) as Record<string, JobApplication>;
    }
  } catch {}
  const seeded = buildDemoJobs();
  try {
    localStorage.setItem(DEMO_JOBS_KEY, JSON.stringify(seeded));
  } catch {}
  return seeded;
}

export function enterDemoMode(): Record<string, JobApplication> {
  try {
    localStorage.setItem(DEMO_MODE_KEY, "1");
  } catch {}
  return loadDemoJobs();
}

export function resetDemoMode(): Record<string, JobApplication> {
  const fresh = buildDemoJobs();
  try {
    localStorage.setItem(DEMO_MODE_KEY, "1");
    localStorage.setItem(DEMO_JOBS_KEY, JSON.stringify(fresh));
  } catch {}
  return fresh;
}

export function exitDemoMode(): void {
  try {
    localStorage.removeItem(DEMO_MODE_KEY);
    localStorage.removeItem(DEMO_JOBS_KEY);
  } catch {}
  stripDemoQueryParam();
}
