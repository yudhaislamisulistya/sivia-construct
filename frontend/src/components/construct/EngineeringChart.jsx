import { useMemo } from "react";
import {
  ResponsiveContainer, AreaChart, Area, LineChart, Line, XAxis, YAxis,
  Tooltip as RTooltip, ReferenceLine, CartesianGrid,
} from "recharts";
import { formatEngineeringNumber } from "../../lib/formatting/numbers.js";
import { EmptyState } from "../ui/States.jsx";
import { LineChart as LineChartIcon } from "lucide-react";

function ChartTooltip({ active, payload, unit }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="panel" style={{ padding: "6px 10px", boxShadow: "var(--shadow-md)" }}>
      <div className="text-2xs text-subtle mono">station {formatEngineeringNumber(p.station, { decimals: 3 })}</div>
      <div className="text-sm mono tabular text-strong">{formatEngineeringNumber(p.value, { decimals: 3 })} {unit}</div>
    </div>
  );
}

/**
 * Internal-force diagram (axial / shear / moment / displacement). Points:
 * [{ station, value }]. Renders a zero-baseline area with max/min markers.
 */
export function DiagramChart({ points = [], color = "var(--accent)", unit = "", height = 200, label }) {
  const data = useMemo(
    () => (points || []).map((p) => ({ station: Number(p.station ?? p.normalized_station ?? 0), value: Number(p.value ?? 0) })).sort((a, b) => a.station - b.station),
    [points],
  );

  const stats = useMemo(() => {
    if (!data.length) return null;
    let max = data[0], min = data[0];
    for (const d of data) { if (d.value > max.value) max = d; if (d.value < min.value) min = d; }
    return { max, min };
  }, [data]);

  if (!data.length) {
    return <EmptyState icon={LineChartIcon} title="No diagram data" description="Run the analysis to generate this diagram." />;
  }

  return (
    <div className="col gap-2">
      {label ? <div className="between"><span className="eyebrow">{label}</span>{unit ? <span className="text-2xs text-subtle mono">{unit}</span> : null}</div> : null}
      <ResponsiveContainer width="100%" height={height}>
        <AreaChart data={data} margin={{ top: 8, right: 10, left: 0, bottom: 4 }}>
          <defs>
            <linearGradient id="diagFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.35} />
              <stop offset="100%" stopColor={color} stopOpacity={0.04} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--border)" strokeDasharray="2 4" vertical={false} />
          <XAxis dataKey="station" type="number" domain={["dataMin", "dataMax"]} tick={{ fontSize: 10, fill: "var(--text-subtle)" }} stroke="var(--border-strong)" tickFormatter={(v) => formatEngineeringNumber(v, { decimals: 1, grouping: false })} />
          <YAxis tick={{ fontSize: 10, fill: "var(--text-subtle)" }} stroke="var(--border-strong)" width={48} tickFormatter={(v) => formatEngineeringNumber(v, { decimals: 1, grouping: false })} />
          <RTooltip content={<ChartTooltip unit={unit} />} />
          <ReferenceLine y={0} stroke="var(--text-subtle)" strokeWidth={1} />
          <Area type="monotone" dataKey="value" stroke={color} strokeWidth={1.8} fill="url(#diagFill)" dot={false} isAnimationActive={false} />
          {stats ? <ReferenceLine x={stats.max.station} stroke="var(--check-fail)" strokeDasharray="3 3" /> : null}
        </AreaChart>
      </ResponsiveContainer>
      {stats ? (
        <div className="row gap-4 text-2xs text-muted mono tabular" style={{ justifyContent: "center" }}>
          <span>max {formatEngineeringNumber(stats.max.value, { decimals: 3 })} @ {formatEngineeringNumber(stats.max.station, { decimals: 2 })}</span>
          <span>min {formatEngineeringNumber(stats.min.value, { decimals: 3 })} @ {formatEngineeringNumber(stats.min.station, { decimals: 2 })}</span>
        </div>
      ) : null}
    </div>
  );
}

/** Generic multi-series line chart (e.g. tendon profile, comparisons). */
export function SeriesChart({ data = [], xKey = "x", series = [], height = 220, xLabel }) {
  if (!data.length) return <EmptyState icon={LineChartIcon} title="No data" />;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
        <CartesianGrid stroke="var(--border)" strokeDasharray="2 4" />
        <XAxis dataKey={xKey} type="number" domain={["dataMin", "dataMax"]} tick={{ fontSize: 10, fill: "var(--text-subtle)" }} stroke="var(--border-strong)" label={xLabel ? { value: xLabel, position: "insideBottom", offset: -2, fontSize: 10, fill: "var(--text-subtle)" } : undefined} />
        <YAxis tick={{ fontSize: 10, fill: "var(--text-subtle)" }} stroke="var(--border-strong)" width={48} />
        <RTooltip />
        {series.map((s) => (
          <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color || "var(--accent)"} strokeWidth={1.8} dot={false} isAnimationActive={false} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
