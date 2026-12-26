import { NextRequest, NextResponse } from "next/server";
import dns from "node:dns/promises";
import net from "node:net";
import { stripCompanyEntityCodes } from "@/lib/jobId";

const MAX_BODY_BYTES = 16_384; // 16 KB max payload
const MAX_FETCH_HTML_BYTES = 250_000; // 250 KB max fetched HTML
const MAX_REDIRECTS = 3;
const MINUTE_WINDOW_MS = 60_000;
const HOUR_WINDOW_MS = 3_600_000;
const MAX_PER_MINUTE = 15;
const MAX_PER_HOUR = 60;
const MAX_BUCKETS = 2000;

function isPrivateIp(ip: string): boolean {
  const normalized = ip.toLowerCase().replace(/^::ffff:/, "");
  if (net.isIPv4(normalized)) {
    const parts = normalized.split(".").map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (net.isIPv6(normalized)) {
    if (normalized === "::" || normalized === "::1") return true;
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true; // ULA
    if (/^fe[89ab]/.test(normalized)) return true; // link-local
    return false;
  }
  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL | null> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (parsed.username || parsed.password) return null;

  const host = parsed.hostname.toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost")) {
    return null;
  }
  if (net.isIP(host)) {
    return isPrivateIp(host) ? null : parsed;
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records || records.length === 0) return null;
    for (const r of records) {
      if (isPrivateIp(r.address)) return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code >= 32 && code < 127 ? String.fromCharCode(code) : " ";
    });
}

function extractJsonLdJobPosting(html: string): {
  company?: string;
  role?: string;
  location?: string;
  jobId?: string;
  salary?: string;
} {
  const result: { company?: string; role?: string; location?: string; jobId?: string; salary?: string } = {};
  const scriptRe = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;

  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    if (Array.isArray(obj["@graph"])) visit(obj["@graph"]);

    const typeVal = obj["@type"];
    const isJob =
      typeVal === "JobPosting" ||
      (Array.isArray(typeVal) && typeVal.includes("JobPosting"));
    if (!isJob) return;

    if (!result.role && typeof obj.title === "string") {
      result.role = obj.title.trim();
    }
    const org = obj.hiringOrganization as Record<string, unknown> | string | undefined;
    if (!result.company) {
      if (typeof org === "string") result.company = org.trim();
      else if (org && typeof org.name === "string") result.company = org.name.trim();
    }
    if (!result.jobId) {
      const ident = obj.identifier as Record<string, unknown> | string | undefined;
      if (typeof ident === "string") result.jobId = ident.trim();
      else if (ident && typeof ident.value === "string") result.jobId = ident.value.trim();
      else if (ident && typeof ident.value === "number") result.jobId = String(ident.value);
    }
    if (!result.location) {
      const locType = typeof obj.jobLocationType === "string" ? obj.jobLocationType : "";
      const rawLoc = Array.isArray(obj.jobLocation) ? obj.jobLocation[0] : obj.jobLocation;
      const addr =
        rawLoc && typeof rawLoc === "object"
          ? ((rawLoc as Record<string, unknown>).address as Record<string, unknown> | string | undefined)
          : undefined;
      if (typeof addr === "string") {
        result.location = addr.trim();
      } else if (addr && typeof addr === "object") {
        const parts = [addr.addressLocality, addr.addressRegion, addr.addressCountry]
          .filter((p): p is string => typeof p === "string" && p.trim().length > 0)
          .map((p) => p.trim());
        if (parts.length > 0) result.location = parts.join(", ");
      }
      if (!result.location && /telecommute|remote/i.test(locType)) {
        result.location = "Remote";
      }
    }
    if (!result.salary && obj.baseSalary && typeof obj.baseSalary === "object") {
      const bs = obj.baseSalary as Record<string, unknown>;
      const cur = typeof bs.currency === "string" ? bs.currency : "";
      const val = bs.value as Record<string, unknown> | number | string | undefined;
      if (val && typeof val === "object") {
        const min = val.minValue;
        const max = val.maxValue;
        const exact = val.value;
        const unit = typeof val.unitText === "string" ? `/${val.unitText.toLowerCase()}` : "";
        if (min != null && max != null) result.salary = `${cur ? `${cur} ` : "$"}${min}-${max}${unit}`;
        else if (exact != null) result.salary = `${cur ? `${cur} ` : "$"}${exact}${unit}`;
      }
    }
  };

  while ((m = scriptRe.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(m[1].trim());
      visit(parsed);
    } catch {}
  }
  return result;
}

async function safeFetchPublicJobPage(rawUrl: string): Promise<
  | {
      ok: true;
      title: string;
      ogSiteName: string;
      text: string;
      structured: ReturnType<typeof extractJsonLdJobPosting>;
    }
  | { ok: false; blocked: boolean }
> {
  let currentUrl = rawUrl;
  let res: Response | null = null;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const safeUrl = await assertSafePublicUrl(currentUrl);
    if (!safeUrl) return { ok: false, blocked: true };

    try {
      res = await fetch(safeUrl.toString(), {
        method: "GET",
        redirect: "manual",
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
        },
        signal: AbortSignal.timeout(4000),
      });
    } catch {
      return { ok: false, blocked: true };
    }

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc || hop === MAX_REDIRECTS) return { ok: false, blocked: true };
      try {
        currentUrl = new URL(loc, safeUrl).toString();
      } catch {
        return { ok: false, blocked: true };
      }
      continue;
    }
    break;
  }

  if (!res || !res.ok) return { ok: false, blocked: true };
  const ctype = (res.headers.get("content-type") || "").toLowerCase();
  if (ctype && !ctype.includes("text/html") && !ctype.includes("xhtml") && !ctype.includes("text/plain")) {
    return { ok: false, blocked: true };
  }

  let html = "";
  try {
    const reader = res.body?.getReader();
    if (!reader) return { ok: false, blocked: true };
    const decoder = new TextDecoder("utf-8", { fatal: false });
    let total = 0;
    while (total < MAX_FETCH_HTML_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      html += decoder.decode(value, { stream: true });
    }
    html += decoder.decode();
    void reader.cancel();
  } catch {
    return { ok: false, blocked: true };
  }

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = decodeHtmlEntities(titleMatch?.[1] || "").replace(/\s+/g, " ").trim().slice(0, 240);

  const ogSiteMatch =
    html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:site_name["']/i);
  const ogSiteName = decodeHtmlEntities(ogSiteMatch?.[1] || "").trim().slice(0, 120);

  const structured = extractJsonLdJobPosting(html);

  const visibleText = decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();

  const looksBlocked =
    !structured.company &&
    !structured.role &&
    (/just a moment|attention required|access denied|enable javascript and cookies|captcha|sign in to linkedin|verify you are human/i.test(
      `${title} ${visibleText.slice(0, 600)}`
    ) ||
      visibleText.length < 80);

  if (looksBlocked) {
    return { ok: false, blocked: true };
  }

  const structuredPrefix = [
    structured.company ? `Hiring Organization: ${structured.company}` : "",
    structured.role ? `Job Title: ${structured.role}` : "",
    structured.location ? `Location: ${structured.location}` : "",
    structured.salary ? `Salary: ${structured.salary}` : "",
    structured.jobId ? `Job ID: ${structured.jobId}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const combinedText = [structuredPrefix, visibleText].filter(Boolean).join("\n").slice(0, 2500);
  return { ok: true, title, ogSiteName, text: combinedText, structured };
}

// ponytail: in-memory per-instance sliding window; swap to Upstash Redis if multi-region abuse occurs
const ipHits = new Map<string, number[]>();

function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return true; // Same-origin or non-browser requests without Origin header
  if (origin.startsWith("chrome-extension://")) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  if (/^https:\/\/job-trace-web(?:-[a-z0-9-]+)?\.vercel\.app$/i.test(origin)) return true;
  return false;
}

function buildCorsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
  if (origin && isAllowedOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  if (ipHits.size > MAX_BUCKETS) {
    for (const [key, stamps] of ipHits.entries()) {
      const fresh = stamps.filter((t) => now - t < HOUR_WINDOW_MS);
      if (fresh.length === 0) ipHits.delete(key);
      else ipHits.set(key, fresh);
    }
  }

  const recent = (ipHits.get(ip) || []).filter((t) => now - t < HOUR_WINDOW_MS);
  const lastMinute = recent.filter((t) => now - t < MINUTE_WINDOW_MS);

  if (lastMinute.length >= MAX_PER_MINUTE) {
    const oldest = lastMinute[0];
    const retryAfterSec = Math.max(1, Math.ceil((MINUTE_WINDOW_MS - (now - oldest)) / 1000));
    ipHits.set(ip, recent);
    return { allowed: false, retryAfterSec };
  }

  if (recent.length >= MAX_PER_HOUR) {
    const oldest = recent[0];
    const retryAfterSec = Math.max(1, Math.ceil((HOUR_WINDOW_MS - (now - oldest)) / 1000));
    ipHits.set(ip, recent);
    return { allowed: false, retryAfterSec };
  }

  recent.push(now);
  ipHits.set(ip, recent);
  return { allowed: true, retryAfterSec: 0 };
}

function sanitizeInput(val: unknown, maxLen: number): string {
  return String(val || "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .slice(0, maxLen)
    .trim();
}

const SYSTEM_PROMPT = `You extract job posting metadata from messy webpage text.
Return ONLY valid JSON with keys: "company", "role", "location", "jobId".
Rules:
- "company": the actual hiring employer name (NOT job boards like Indeed/LinkedIn/Workday/Greenhouse, NOT UI words like "Help" or "Careers", NOT team names like "Team Sprout", and NO leading ERP numeric codes like "0000050007").
- "role": the clean job title only.
- "location": city/region/remote if clearly stated, else "".
- "jobId": requisition or job ID if present, else "".
- If a field is unknown, return "".`;

export async function OPTIONS(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (!isAllowedOrigin(origin)) {
    return new NextResponse(null, { status: 403 });
  }
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(origin) });
}

function parseJsonObject(raw: string): Record<string, string> | null {
  if (!raw) return null;
  const cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/```(?:json)?/gi, "").replace(/```/g, "").trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]);
    if (parsed && typeof parsed === "object") return parsed as Record<string, string>;
  } catch {}
  return null;
}

let cachedGroqModel: string | null = null;

async function callGroqChat(groqKey: string, model: string, userPrompt: string) {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${groqKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: 150,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
    }),
    signal: AbortSignal.timeout(3000),
  });
  return res;
}

async function discoverGroqModels(groqKey: string): Promise<string[]> {
  try {
    const res = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${groqKey}` },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    const json = await res.json();
    const list: Array<{ id?: string; active?: boolean }> = Array.isArray(json?.data) ? json.data : [];
    const blocked = /whisper|tts|orpheus|playai|guard|embed|rerank|compound|allam/i;
    return list
      .filter((m) => m?.id && m.active !== false && !blocked.test(m.id))
      .map((m) => String(m.id));
  } catch {
    return [];
  }
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  const corsHeaders = buildCorsHeaders(origin);

  if (!isAllowedOrigin(origin)) {
    return NextResponse.json(
      { ok: false, reason: "forbidden_origin" },
      { status: 403, headers: corsHeaders }
    );
  }

  const contentLength = Number(req.headers.get("content-length") || "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return NextResponse.json(
      { ok: false, reason: "payload_too_large" },
      { status: 413, headers: corsHeaders }
    );
  }

  const rate = checkRateLimit(getClientIp(req));
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, reason: "rate_limited", retryAfterSec: rate.retryAfterSec },
      {
        status: 429,
        headers: {
          ...corsHeaders,
          "Retry-After": String(rate.retryAfterSec),
        },
      }
    );
  }

  const groqKey = process.env.GROQ_API_KEY?.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();

  if (!groqKey && !geminiKey) {
    return NextResponse.json(
      { ok: false, skipped: true, reason: "no_api_key" },
      { headers: corsHeaders }
    );
  }

  let body: { url?: string; title?: string; ogSiteName?: string; text?: string };
  try {
    const rawBody = await req.text();
    if (rawBody.length > MAX_BODY_BYTES) {
      return NextResponse.json(
        { ok: false, reason: "payload_too_large" },
        { status: 413, headers: corsHeaders }
      );
    }
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON" },
      { status: 400, headers: corsHeaders }
    );
  }

  const url = sanitizeInput(body.url, 500);
  let title = sanitizeInput(body.title, 240);
  let ogSiteName = sanitizeInput(body.ogSiteName, 120);
  let text = sanitizeInput(body.text, 2500);
  let structuredFallback: ReturnType<typeof extractJsonLdJobPosting> | null = null;

  if (!url && !title && !text) {
    return NextResponse.json(
      { ok: false, error: "Empty payload" },
      { status: 400, headers: corsHeaders }
    );
  }

  // If caller provided only a URL (e.g. web simulator), safely fetch public job page HTML
  if (url && !title && !text) {
    const fetched = await safeFetchPublicJobPage(url);
    if (!fetched.ok) {
      return NextResponse.json(
        { ok: false, reason: "fetch_blocked" },
        { headers: corsHeaders }
      );
    }
    title = fetched.title;
    ogSiteName = fetched.ogSiteName;
    text = fetched.text;
    structuredFallback = fetched.structured;
  }

  const userPrompt = [
    url ? `URL: ${url}` : "",
    title ? `Title: ${title}` : "",
    ogSiteName ? `og:site_name: ${ogSiteName}` : "",
    text ? `Visible text:\n${text}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    let rawOutput = "";
    let upstreamStatus = 0;

    if (groqKey) {
      const tried = new Set<string>();
      const initialModels = [
        ...(cachedGroqModel ? [cachedGroqModel] : []),
        "llama-3.1-8b-instant",
        "llama-3.3-70b-versatile",
      ];

      for (const model of initialModels) {
        if (tried.has(model)) continue;
        tried.add(model);
        const res = await callGroqChat(groqKey, model, userPrompt);
        upstreamStatus = res.status;
        if (res.ok) {
          const data = await res.json();
          rawOutput = data?.choices?.[0]?.message?.content || "";
          if (rawOutput) {
            cachedGroqModel = model;
            break;
          }
        }
      }

      // Self-heal: if hardcoded model IDs aren't available on this Groq account, query /v1/models
      if (!rawOutput) {
        const discovered = await discoverGroqModels(groqKey);
        for (const model of discovered.slice(0, 4)) {
          if (tried.has(model)) continue;
          tried.add(model);
          const res = await callGroqChat(groqKey, model, userPrompt);
          upstreamStatus = res.status;
          if (res.ok) {
            const data = await res.json();
            rawOutput = data?.choices?.[0]?.message?.content || "";
            if (rawOutput) {
              cachedGroqModel = model;
              break;
            }
          }
        }
      }
    } else if (geminiKey) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${encodeURIComponent(geminiKey)}`;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature: 0,
            responseMimeType: "application/json",
          },
        }),
        signal: AbortSignal.timeout(3000),
      });
      upstreamStatus = res.status;
      if (res.ok) {
        const data = await res.json();
        rawOutput = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
      }
    }

    const parsed = parseJsonObject(rawOutput);
    if (!parsed) {
      if (structuredFallback && (structuredFallback.company || structuredFallback.role)) {
        return NextResponse.json(
          {
            ok: true,
            company: stripCompanyEntityCodes(structuredFallback.company || "").slice(0, 120),
            role: (structuredFallback.role || "").slice(0, 160),
            location: (structuredFallback.location || "").slice(0, 120),
            jobId: (structuredFallback.jobId || "").slice(0, 64),
            salary: (structuredFallback.salary || "").slice(0, 80),
          },
          { headers: corsHeaders }
        );
      }
      return NextResponse.json(
        {
          ok: false,
          reason: "parse_failed",
          upstreamStatus,
        },
        { headers: corsHeaders }
      );
    }

    const company = stripCompanyEntityCodes(String(parsed.company || structuredFallback?.company || "")).slice(0, 120);
    const role = String(parsed.role || structuredFallback?.role || "").trim().slice(0, 160);
    const location = String(parsed.location || structuredFallback?.location || "").trim().slice(0, 120);
    const jobId = String(parsed.jobId || structuredFallback?.jobId || "").trim().slice(0, 64);
    const salary = String(structuredFallback?.salary || "").trim().slice(0, 80);

    return NextResponse.json(
      { ok: true, company, role, location, jobId, ...(salary ? { salary } : {}) },
      { headers: corsHeaders }
    );
  } catch {
    return NextResponse.json(
      { ok: false, reason: "upstream_error" },
      { headers: corsHeaders }
    );
  }
}
