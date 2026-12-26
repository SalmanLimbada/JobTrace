import { NextRequest, NextResponse } from "next/server";
import { stripCompanyEntityCodes } from "@/lib/jobId";

const MAX_BODY_BYTES = 16_384; // 16 KB max payload
const MINUTE_WINDOW_MS = 60_000;
const HOUR_WINDOW_MS = 3_600_000;
const MAX_PER_MINUTE = 15;
const MAX_PER_HOUR = 60;
const MAX_BUCKETS = 2000;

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
  const title = sanitizeInput(body.title, 240);
  const ogSiteName = sanitizeInput(body.ogSiteName, 120);
  const text = sanitizeInput(body.text, 2500);

  if (!url && !title && !text) {
    return NextResponse.json(
      { ok: false, error: "Empty payload" },
      { status: 400, headers: corsHeaders }
    );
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
      return NextResponse.json(
        {
          ok: false,
          reason: "parse_failed",
          upstreamStatus,
        },
        { headers: corsHeaders }
      );
    }

    const company = stripCompanyEntityCodes(String(parsed.company || "")).slice(0, 120);
    const role = String(parsed.role || "").trim().slice(0, 160);
    const location = String(parsed.location || "").trim().slice(0, 120);
    const jobId = String(parsed.jobId || "").trim().slice(0, 64);

    return NextResponse.json(
      { ok: true, company, role, location, jobId },
      { headers: corsHeaders }
    );
  } catch {
    return NextResponse.json(
      { ok: false, reason: "upstream_error" },
      { headers: corsHeaders }
    );
  }
}
