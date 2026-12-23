interface StatsBannerProps {
  total: number;
  interviews: number;
  offers: number;
  rejected: number;
  avgResponseDays?: number | null;
}

function formatRate(part: number, total: number): string {
  if (total <= 0) return "0%";
  const pct = (part / total) * 100;
  return pct > 0 && pct < 1 ? `${pct.toFixed(1)}%` : `${Math.round(pct)}%`;
}

export default function StatsBanner({
  total,
  interviews,
  offers,
  rejected,
  avgResponseDays,
}: StatsBannerProps) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5 mb-4 sm:mb-5">
      <div className="bg-[#161b22] border border-[#30363d] rounded-lg px-3 py-2.5 sm:px-3.5 sm:py-3">
        <p className="text-[10px] sm:text-[11px] text-blue-400 font-medium uppercase tracking-wider">Total Applied</p>
        <p className="text-lg sm:text-xl font-bold text-blue-400 mt-0.5">{total}</p>
        {avgResponseDays != null && (
          <p className="text-[10px] text-zinc-500 mt-0.5">Avg response: {avgResponseDays}d</p>
        )}
      </div>
      <div className="bg-[#161b22] border border-[#30363d] rounded-lg px-3 py-2.5 sm:px-3.5 sm:py-3">
        <p className="text-[10px] sm:text-[11px] text-amber-400 font-medium uppercase tracking-wider">Interviewing</p>
        <p className="text-lg sm:text-xl font-bold text-amber-400 mt-0.5">{interviews}</p>
        {total > 0 && (
          <p className="text-[10px] text-zinc-500 mt-0.5">{formatRate(interviews, total)} of applied</p>
        )}
      </div>
      <div className="bg-[#161b22] border border-[#30363d] rounded-lg px-3 py-2.5 sm:px-3.5 sm:py-3">
        <p className="text-[10px] sm:text-[11px] text-emerald-400 font-medium uppercase tracking-wider">Offers</p>
        <p className="text-lg sm:text-xl font-bold text-emerald-400 mt-0.5">{offers}</p>
        {total > 0 && (
          <p className="text-[10px] text-zinc-500 mt-0.5">{formatRate(offers, total)} of applied</p>
        )}
      </div>
      <div className="bg-[#161b22] border border-[#30363d] rounded-lg px-3 py-2.5 sm:px-3.5 sm:py-3">
        <p className="text-[10px] sm:text-[11px] text-red-400 font-medium uppercase tracking-wider">Rejected</p>
        <p className="text-lg sm:text-xl font-bold text-red-400 mt-0.5">{rejected}</p>
        {total > 0 && (
          <p className="text-[10px] text-zinc-500 mt-0.5">{formatRate(rejected, total)} of applied</p>
        )}
      </div>
    </div>
  );
}
