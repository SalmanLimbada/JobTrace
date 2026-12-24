import { NextRequest, NextResponse } from "next/server";
import { stripCompanyEntityCodes } from "@/lib/jobId";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store",
};

const SYSTEM_PROMPT = `You extract job posting metadata from messy webpage text.
Return ONLY valid JSON with keys: "company", "role", "location", "jobId".
Rules:
- "company": the actual hiring employer name (NOT job boards like Indeed/LinkedIn/Workday/Greenhouse, NOT UI words like "Help" or "Careers", NOT team names like "Team Sprout", and NO leading ERP numeric codes like "0000050007").
- "role": the clean job title only.
- "location": city/region/remote if clearly stated, else "".
- "jobId": requisition or job ID if present, else "".
- If a field is unknown, return "".`;

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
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
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();

  if (!groqKey && !geminiKey) {
    return NextResponse.json(
      { ok: false, skipped: true, reason: "no_api_key" },
      { headers: CORS_HEADERS }
    );
  }

  let body: { url?: string; title?: string; ogSiteName?: string; text?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON" },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const url = String(body.url || "").slice(0, 500);
  const title = String(body.title || "").slice(0, 240);
  const ogSiteName = String(body.ogSiteName || "").slice(0, 120);
  const text = String(body.text || "").slice(0, 2500);

  if (!url && !title && !text) {
    return NextResponse.json(
      { ok: false, error: "Empty payload" },
      { status: 400, headers: CORS_HEADERS }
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
    let upstreamError = "";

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
        } else {
          upstreamError = (await res.text()).slice(0, 300);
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
          } else {
            upstreamError = (await res.text()).slice(0, 300);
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
      } else {
        upstreamError = (await res.text()).slice(0, 300);
      }
    }

    const parsed = parseJsonObject(rawOutput);
    if (!parsed) {
      return NextResponse.json(
        {
          ok: false,
          reason: "parse_failed",
          upstreamStatus,
          upstreamError: upstreamError || undefined,
        },
        { headers: CORS_HEADERS }
      );
    }

    const company = stripCompanyEntityCodes(String(parsed.company || ""));
    const role = String(parsed.role || "").trim();
    const location = String(parsed.location || "").trim();
    const jobId = String(parsed.jobId || "").trim();

    return NextResponse.json(
      { ok: true, company, role, location, jobId },
      { headers: CORS_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { ok: false, reason: "upstream_error" },
      { headers: CORS_HEADERS }
    );
  }
}
