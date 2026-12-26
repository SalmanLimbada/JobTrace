"use client";

import { useMemo, useRef, useState, useEffect } from "react";
import Link from "next/link";
import type { JobApplication } from "@/types/job";

interface SankeyDiagramProps {
  jobs: JobApplication[];
  cycleLabel: string;
  timeframeLabel: string;
  theme?: "dark" | "light";
  hasAnyJobs?: boolean;
}

interface SankeyNode {
  id: string;
  label: string;
  count: number;
  color: string;
  col: number;
  x: number;
  y: number;
  h: number;
}

interface SankeyLink {
  id: string;
  source: string;
  target: string;
  value: number;
  color: string;
  path: string;
}

const NODE_W = 10;
const VB_W = 960;
const VB_H = 440;
const PAD_TOP = 54;
const PAD_BOTTOM = 34;
const PAD_LEFT = 24;
const PAD_RIGHT = 28;
const COL_GAP = (VB_W - PAD_LEFT - PAD_RIGHT - NODE_W) / 3;

const PROGRESSION_COLORS: Record<string, string> = {
  "Pre-Screening": "#39c5cf",
  "Assessment": "#a371f7",
  "OA / Assessment": "#a371f7",
  "Phone Screen": "#39c5cf",
  "Technical Screen": "#e3b341",
  "Behavioral": "#d29922",
  "Interview": "#e3b341",
  "Offer": "#3fb950",
  "Waitlisted": "#58a6ff",
};

const FALLBACK_COLORS = ["#39c5cf", "#a371f7", "#e3b341", "#f0883e", "#58a6ff", "#8b949e"];

function getStageColor(name: string, idx: number): string {
  return PROGRESSION_COLORS[name] || FALLBACK_COLORS[idx % FALLBACK_COLORS.length];
}

function getProgressedStage(job: JobApplication): string | null {
  const s = (job.status || "").trim();
  if (job.statusHistory && job.statusHistory.length > 0) {
    const candidates = job.statusHistory
      .map((h) => (h.status || "").trim())
      .filter((st) => st && st !== "Applied" && st !== "Rejected" && st !== "Other" && st !== "Withdrawn" && st !== "Role Closed");
    if (candidates.length > 0) {
      if (candidates.includes("Interview")) return "Interview";
      if (candidates.includes("Technical Screen")) return "Technical Screen";
      if (candidates.includes("Behavioral")) return "Behavioral";
      if (candidates.includes("Assessment")) return "Assessment";
      if (candidates.includes("OA / Assessment")) return "OA / Assessment";
      if (candidates.includes("Pre-Screening")) return "Pre-Screening";
      if (candidates.includes("Phone Screen")) return "Phone Screen";
      if (candidates.includes("Offer")) return "Offer";
      return candidates[candidates.length - 1];
    }
  }
  if (!s || s === "Applied" || s === "Rejected" || s === "Other" || s === "Withdrawn" || s === "Role Closed") {
    return null;
  }
  return s;
}

/**
 * Layouts a column of nodes with a clean vertical gap and a soft minimum height
 * so small stages (e.g. 1 offer, 2 assessments) stay readable without dwarfing major counts.
 */
function layoutColumn(
  defs: Array<{ id: string; label: string; count: number; color: string }>,
  col: number,
  topY: number,
  maxH: number,
  gap: number,
  minH = 14
): SankeyNode[] {
  const nonZero = defs.filter((d) => d.count > 0);
  if (nonZero.length === 0) return [];
  const totalGap = gap * (nonZero.length - 1);
  const availH = Math.max(36, maxH - totalGap);
  const totalCount = nonZero.reduce((sum, d) => sum + d.count, 0);

  const rawHeights = nonZero.map((d) => Math.max(minH, (d.count / totalCount) * availH));
  const rawSum = rawHeights.reduce((a, b) => a + b, 0);
  const scale = rawSum > availH ? availH / rawSum : 1;
  const heights = rawHeights.map((h) => Math.max(Math.min(minH, 10), h * scale));

  const x = PAD_LEFT + col * COL_GAP;
  let y = topY;

  return nonZero.map((d, i) => {
    const h = heights[i];
    const node: SankeyNode = { ...d, col, x, y, h };
    y += h + gap;
    return node;
  });
}

function formatPctLabel(count: number, total: number): string {
  if (total <= 0) return "0%";
  const pct = (count / total) * 100;
  return pct > 0 && pct < 1 ? `${pct.toFixed(1)}%` : `${Math.round(pct)}%`;
}

export default function SankeyDiagram({
  jobs,
  cycleLabel,
  timeframeLabel,
  theme = "dark",
  hasAnyJobs = true,
}: SankeyDiagramProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const isDark = theme === "dark";
  const bgColor = isDark ? "#161b22" : "#ffffff";
  const textPrimary = isDark ? "#f0f6fc" : "#1f2328";
  const textMuted = isDark ? "#8b949e" : "#656d76";

  const { nodes, links, heardBackCount, total, hasStage2, hasStage3 } = useMemo(() => {
    const totalCount = jobs.length;
    if (totalCount === 0) {
      return {
        nodes: [] as SankeyNode[],
        links: [] as SankeyLink[],
        heardBackCount: 0,
        total: 0,
        hasStage2: false,
        hasStage3: false,
      };
    }

    let noResponse = 0;
    let directRejected = 0;
    let otherClosed = 0;
    const stageMap = new Map<string, number>();
    let offers = 0;
    let rejectedAfterProg = 0;
    let stillActive = 0;

    const stageToFinal = new Map<string, { offer: number; rejected: number; active: number }>();

    for (const job of jobs) {
      const s = (job.status || "").trim();
      const progStage = getProgressedStage(job);

      if (!progStage) {
        if (s === "Rejected") directRejected++;
        else if (s === "Other" || s === "Withdrawn" || s === "Role Closed") otherClosed++;
        else noResponse++;
      } else {
        const midStage = progStage === "Offer" ? "Interview" : progStage;
        stageMap.set(midStage, (stageMap.get(midStage) || 0) + 1);

        if (!stageToFinal.has(midStage)) {
          stageToFinal.set(midStage, { offer: 0, rejected: 0, active: 0 });
        }
        const bucket = stageToFinal.get(midStage)!;
        if (s === "Offer") {
          offers++;
          bucket.offer++;
        } else if (s === "Rejected" || s === "Withdrawn" || s === "Role Closed" || s === "Other") {
          rejectedAfterProg++;
          bucket.rejected++;
        } else {
          stillActive++;
          bucket.active++;
        }
      }
    }

    const heardBack = totalCount - noResponse - directRejected - otherClosed;
    const usableH = VB_H - PAD_TOP - PAD_BOTTOM;

    // Reference-style vertical order: success path flows UP (Heard Back at TOP),
    // Rejected in the middle, No Response at the bottom.
    const col0 = layoutColumn(
      [{ id: "apps", label: "Applications", count: totalCount, color: "#58a6ff" }],
      0,
      PAD_TOP + 6,
      usableH - 12,
      0,
      40
    );

    const col1 = layoutColumn(
      [
        { id: "heard", label: "Heard Back", count: heardBack, color: "#d29922" },
        { id: "direct_rej", label: "Rejected", count: directRejected, color: "#f85149" },
        { id: "other", label: "Other / Closed", count: otherClosed, color: "#8b949e" },
        { id: "no_resp", label: "No Response", count: noResponse, color: "#6e7681" },
      ],
      1,
      PAD_TOP + 6,
      usableH - 12,
      26,
      20
    );

    // Keep evaluation stages compact in the upper half so flows branch cleanly upward & right like SankeyMATIC
    const stageEntries = Array.from(stageMap.entries()).sort((a, b) => b[1] - a[1]);
    const upperBandH = Math.min(usableH * 0.56, Math.max(150, stageEntries.length * 64));
    const col2 = layoutColumn(
      stageEntries.map(([name, count], i) => ({
        id: `stage:${name}`,
        label: name,
        count,
        color: getStageColor(name, i),
      })),
      2,
      PAD_TOP + 6,
      upperBandH,
      28,
      18
    );

    const finalDefs = [
      { id: "final:offer", label: "Offer", count: offers, color: "#3fb950" },
      { id: "final:active", label: "Still Active", count: stillActive, color: "#58a6ff" },
      { id: "final:rej", label: "Rejected After Stage", count: rejectedAfterProg, color: "#f85149" },
    ];
    const col3 = layoutColumn(
      finalDefs,
      3,
      PAD_TOP + 12,
      upperBandH * 0.88,
      32,
      18
    );

    const allNodes = [...col0, ...col1, ...col2, ...col3];
    const nodeById = new Map(allNodes.map((n) => [n.id, n]));

    const outOffset = new Map<string, number>();
    const inOffset = new Map<string, number>();
    const rawLinks: Array<{ source: string; target: string; value: number; color: string }> = [];

    for (const n of col1) {
      rawLinks.push({ source: "apps", target: n.id, value: n.count, color: n.color });
    }
    for (const [name, count] of stageEntries) {
      const target = nodeById.get(`stage:${name}`);
      if (target) {
        rawLinks.push({ source: "heard", target: target.id, value: count, color: target.color });
      }
      const bucket = stageToFinal.get(name)!;
      if (bucket.offer > 0) {
        rawLinks.push({ source: `stage:${name}`, target: "final:offer", value: bucket.offer, color: "#3fb950" });
      }
      if (bucket.active > 0) {
        rawLinks.push({ source: `stage:${name}`, target: "final:active", value: bucket.active, color: "#58a6ff" });
      }
      if (bucket.rejected > 0) {
        rawLinks.push({ source: `stage:${name}`, target: "final:rej", value: bucket.rejected, color: "#f85149" });
      }
    }

    const builtLinks: SankeyLink[] = rawLinks
      .map((l, idx) => {
        const src = nodeById.get(l.source);
        const tgt = nodeById.get(l.target);
        if (!src || !tgt || l.value <= 0) return null;

        const sOff = outOffset.get(src.id) || 0;
        const tOff = inOffset.get(tgt.id) || 0;
        const sh = Math.min(Math.max(1.5, (l.value / src.count) * src.h), Math.max(0.5, src.h - sOff));
        const th = Math.min(Math.max(1.5, (l.value / tgt.count) * tgt.h), Math.max(0.5, tgt.h - tOff));
        outOffset.set(src.id, sOff + sh);
        inOffset.set(tgt.id, tOff + th);

        const x0 = src.x + NODE_W;
        const x1 = tgt.x;
        const sy0 = src.y + sOff;
        const sy1 = sy0 + sh;
        const ty0 = tgt.y + tOff;
        const ty1 = ty0 + th;
        const cx = x0 + (x1 - x0) * 0.5;

        const path = [
          `M ${x0} ${sy0}`,
          `C ${cx} ${sy0}, ${cx} ${ty0}, ${x1} ${ty0}`,
          `L ${x1} ${ty1}`,
          `C ${cx} ${ty1}, ${cx} ${sy1}, ${x0} ${sy1}`,
          "Z",
        ].join(" ");

        return {
          id: `${l.source}->${l.target}:${idx}`,
          source: l.source,
          target: l.target,
          value: l.value,
          color: l.color,
          path,
        };
      })
      .filter((x): x is SankeyLink => x !== null);

    return {
      nodes: allNodes,
      links: builtLinks,
      heardBackCount: heardBack,
      total: totalCount,
      hasStage2: col2.length > 0,
      hasStage3: col3.length > 0,
    };
  }, [jobs]);

  async function renderPngBlob(): Promise<Blob | null> {
    const svg = svgRef.current;
    if (!svg) return null;

    const serializer = new XMLSerializer();
    const svgStr = serializer.serializeToString(svg);
    const svgBlob = new Blob([svgStr], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = url;
      });

      const scale = 2;
      const headerH = 56;
      const canvas = document.createElement("canvas");
      canvas.width = VB_W * scale;
      canvas.height = (VB_H + headerH) * scale;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;

      ctx.scale(scale, scale);
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, VB_W, VB_H + headerH);

      ctx.fillStyle = textPrimary;
      ctx.font = "700 16px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif";
      ctx.fillText(`JobTrace — ${cycleLabel} Application Flow`, 24, 28);
      ctx.fillStyle = textMuted;
      ctx.font = "400 12px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif";
      ctx.fillText(`${total} applications · ${timeframeLabel}`, 24, 46);

      ctx.drawImage(img, 0, headerH, VB_W, VB_H);

      return await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((blob) => resolve(blob), "image/png")
      );
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function handleCopyImage() {
    try {
      const blob = await renderPngBlob();
      if (!blob) throw new Error("Failed to render PNG");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      setCopyState("copied");
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopyState("idle"), 1800);
    } catch {
      setCopyState("error");
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopyState("idle"), 2000);
    }
  }

  async function handleExportPng() {
    const blob = await renderPngBlob();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = cycleLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    a.href = url;
    a.download = `jobtrace-${slug}-flow.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const stageHeaders = [
    { label: "APPLICATIONS", x: PAD_LEFT, anchor: "start" as const, show: total > 0 },
    { label: "RESPONSE", x: PAD_LEFT + COL_GAP, anchor: "start" as const, show: total > 0 },
    { label: "STAGE", x: PAD_LEFT + COL_GAP * 2, anchor: "start" as const, show: hasStage2 },
    { label: "OUTCOME", x: PAD_LEFT + COL_GAP * 3 + NODE_W, anchor: "end" as const, show: hasStage3 },
  ];

  const hoveredLink = hoveredId ? links.find((l) => l.id === hoveredId) : null;
  const hoveredNode = hoveredId ? nodes.find((n) => n.id === hoveredId) : null;

  return (
    <div className="rounded-xl border border-[#30363d] bg-[#161b22] p-4 sm:p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="text-sm sm:text-base font-semibold text-[#f0f6fc]">
            Application Pipeline Flow
          </h2>
          <p className="text-xs text-[#8b949e] mt-0.5">
            {total} total {total === 1 ? "application" : "applications"} in {cycleLabel}
            {heardBackCount > 0 ? ` · ${heardBackCount} heard back` : ""}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={total === 0}
            onClick={handleCopyImage}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#30363d] bg-[#21262d] hover:bg-[#30363d] text-xs font-medium text-[#c9d1d9] hover:text-[#f0f6fc] transition-colors cursor-pointer disabled:opacity-40"
          >
            {copyState === "copied" ? (
              <>
                <span className="text-[#3fb950]">✓</span>
                <span>Copied!</span>
              </>
            ) : copyState === "error" ? (
              <span className="text-[#f85149]">Copy failed</span>
            ) : (
              <>
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                </svg>
                <span>Copy Image</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={total === 0}
            onClick={handleExportPng}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#30363d] bg-[#21262d] hover:bg-[#30363d] text-xs font-medium text-[#c9d1d9] hover:text-[#f0f6fc] transition-colors cursor-pointer disabled:opacity-40"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
            <span>Export PNG</span>
          </button>
        </div>
      </div>

      {total === 0 ? (
        <div className="py-16 px-4 text-center border border-dashed border-[#30363d] rounded-lg space-y-3">
          <p className="text-xs text-[#8b949e]">
            {hasAnyJobs
              ? "No applications match this cycle and timeframe."
              : "No applications tracked yet. Add your first application to see your pipeline flow."}
          </p>
          {!hasAnyJobs && (
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#238636] hover:bg-[#2ea043] text-white text-xs font-medium transition-colors"
            >
              Go to Tracker →
            </Link>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${VB_W} ${VB_H}`}
            xmlns="http://www.w3.org/2000/svg"
            className="w-full min-w-[680px] h-auto select-none"
            style={{ background: "transparent" }}
          >
            {/* Crisp stage headers (Stage 4 right-aligned so it never clips) */}
            {stageHeaders.map(
              (h) =>
                h.show && (
                  <text
                    key={h.label}
                    x={h.x}
                    y={24}
                    textAnchor={h.anchor}
                    fill={textMuted}
                    fontSize="10"
                    fontWeight="600"
                    letterSpacing="0.08em"
                    fontFamily="-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
                  >
                    {h.label}
                  </text>
                )
            )}

            {/* Smooth SankeyMATIC-style ribbons */}
            {links.map((link) => {
              const isHighlighted =
                hoveredId === link.id ||
                hoveredId === link.source ||
                hoveredId === link.target;
              const isDimmed = hoveredId !== null && !isHighlighted;
              return (
                <path
                  key={link.id}
                  d={link.path}
                  fill={link.color}
                  fillOpacity={isHighlighted ? 0.58 : isDimmed ? 0.08 : 0.36}
                  className="transition-opacity duration-150 cursor-pointer"
                  onMouseEnter={() => setHoveredId(link.id)}
                  onMouseLeave={() => setHoveredId(null)}
                />
              );
            })}

            {/* Clean flat bars & inline labels */}
            {nodes.map((node) => {
              const isDimmed =
                hoveredId !== null &&
                hoveredId !== node.id &&
                !links.some(
                  (l) =>
                    l.id === hoveredId &&
                    (l.source === node.id || l.target === node.id)
                );
              const labelX = node.col === 3 ? node.x - 10 : node.x + NODE_W + 10;
              const anchor = node.col === 3 ? "end" : "start";
              const cy = node.y + node.h / 2;
              const pct = formatPctLabel(node.count, total);

              return (
                <g
                  key={node.id}
                  opacity={isDimmed ? 0.32 : 1}
                  className="transition-opacity duration-150 cursor-pointer"
                  onMouseEnter={() => setHoveredId(node.id)}
                  onMouseLeave={() => setHoveredId(null)}
                >
                  <rect
                    x={node.x}
                    y={node.y}
                    width={NODE_W}
                    height={node.h}
                    rx={2}
                    fill={node.color}
                  />
                  <text
                    x={labelX}
                    y={cy - 3}
                    textAnchor={anchor}
                    fill={textPrimary}
                    fontSize="12.5"
                    fontWeight="600"
                    fontFamily="-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
                  >
                    {node.label}: {node.count}
                  </text>
                  <text
                    x={labelX}
                    y={cy + 12}
                    textAnchor={anchor}
                    fill={textMuted}
                    fontSize="10.5"
                    fontWeight="500"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {pct}
                  </text>
                </g>
              );
            })}
          </svg>

          {/* Subtle hover readout bar */}
          <div className="h-5 mt-1 flex items-center text-[11px] text-[#8b949e]">
            {hoveredLink ? (
              <span>
                <strong className="text-[#f0f6fc]">
                  {nodes.find((n) => n.id === hoveredLink.source)?.label} →{" "}
                  {nodes.find((n) => n.id === hoveredLink.target)?.label}
                </strong>
                : {hoveredLink.value} applications ({formatPctLabel(hoveredLink.value, total)})
              </span>
            ) : hoveredNode ? (
              <span>
                <strong className="text-[#f0f6fc]">{hoveredNode.label}</strong>:{" "}
                {hoveredNode.count} applications ({formatPctLabel(hoveredNode.count, total)})
              </span>
            ) : (
              <span>Hover any bar or flow to highlight counts and percentages.</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
