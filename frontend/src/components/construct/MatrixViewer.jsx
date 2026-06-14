import { useMemo, useState } from "react";
import { Download, Copy, Maximize2, Check } from "lucide-react";
import { formatEngineeringNumber, formatScientific } from "../../lib/formatting/numbers.js";
import { IconButton } from "../ui/Button.jsx";
import { Tooltip } from "../ui/Tooltip.jsx";
import { Dialog } from "../ui/Dialog.jsx";
import { EmptyState } from "../ui/States.jsx";
import { Sigma } from "lucide-react";

/** Normalise matrix_values (JSONB) to a 2D numeric array. */
function toGrid(values) {
  if (!values) return [];
  if (Array.isArray(values) && Array.isArray(values[0])) return values;
  if (Array.isArray(values)) return values.map((v) => [v]); // vector → column
  if (values.data && Array.isArray(values.data)) return toGrid(values.data);
  return [];
}

function fmt(v, { scientific, precision }) {
  if (v === null || v === undefined || v === "") return "";
  return scientific
    ? formatScientific(Number(v), { decimals: precision })
    : formatEngineeringNumber(Number(v), { decimals: precision, grouping: false });
}

function MatrixGrid({ grid, rowLabels, colLabels, scientific, precision, highlightDiagonal }) {
  if (!grid.length) {
    return <EmptyState icon={Sigma} title="No matrix data" description="This matrix has not been computed yet." />;
  }
  return (
    <div className="table-wrap" style={{ maxHeight: "100%" }}>
      <table className="table table-compact" style={{ fontFamily: "var(--font-mono)", fontVariantNumeric: "tabular-nums" }}>
        <thead>
          <tr>
            <th style={{ position: "sticky", left: 0, zIndex: 3, background: "var(--panel-header)" }} />
            {grid[0].map((_, j) => (
              <th key={j} className="num" style={{ minWidth: 84 }}>{colLabels?.[j] ?? `C${j + 1}`}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.map((row, i) => (
            <tr key={i}>
              <th
                scope="row"
                style={{ position: "sticky", left: 0, zIndex: 2, background: "var(--panel-header)", textAlign: "left", fontSize: "var(--text-2xs)" }}
              >
                {rowLabels?.[i] ?? `R${i + 1}`}
              </th>
              {row.map((cell, j) => {
                const diag = highlightDiagonal && i === j;
                return (
                  <td
                    key={j}
                    className="num"
                    style={{
                      background: diag ? "var(--accent-soft)" : undefined,
                      color: diag ? "var(--accent-text)" : Number(cell) === 0 ? "var(--text-subtle)" : "var(--text)",
                      fontWeight: diag ? 700 : 400,
                    }}
                  >
                    {fmt(cell, { scientific, precision })}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MatrixViewer({ matrix, title }) {
  const [scientific, setScientific] = useState(false);
  const [precision, setPrecision] = useState(4);
  const [highlightDiagonal, setHighlightDiagonal] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [copied, setCopied] = useState(false);

  const grid = useMemo(() => toGrid(matrix?.matrix_values), [matrix]);
  const rowLabels = matrix?.row_labels;
  const colLabels = matrix?.column_labels;
  const name = title || matrix?.matrix_name || matrix?.matrix_type || "Matrix";

  function toCSV() {
    const header = ["", ...(colLabels ?? grid[0]?.map((_, j) => `C${j + 1}`) ?? [])];
    const lines = [header.join(",")];
    grid.forEach((row, i) => {
      lines.push([rowLabels?.[i] ?? `R${i + 1}`, ...row.map((c) => fmt(c, { scientific, precision }))].join(","));
    });
    return lines.join("\n");
  }
  async function copyCSV() {
    try { await navigator.clipboard.writeText(toCSV()); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ }
  }
  function downloadCSV() {
    const blob = new Blob([toCSV()], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `${name.replace(/\s+/g, "_")}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  const controls = (
    <div className="row gap-2 wrap">
      <div className="row gap-1">
        <span className="text-2xs text-subtle">Prec</span>
        <select className="select btn-sm" style={{ width: 56, height: 26 }} value={precision} onChange={(e) => setPrecision(Number(e.target.value))}>
          {[2, 3, 4, 6, 8].map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </div>
      <button className={`chip ${scientific ? "chip-active" : ""}`} style={{ height: 26 }} onClick={() => setScientific((v) => !v)}>Sci</button>
      <button className={`chip ${highlightDiagonal ? "chip-active" : ""}`} style={{ height: 26 }} onClick={() => setHighlightDiagonal((v) => !v)}>Diag</button>
      <Tooltip content={copied ? "Copied!" : "Copy CSV"}>
        <IconButton size="sm" label="Copy CSV" onClick={copyCSV}>{copied ? <Check size={15} /> : <Copy size={15} />}</IconButton>
      </Tooltip>
      <Tooltip content="Download CSV"><IconButton size="sm" label="Download CSV" onClick={downloadCSV}><Download size={15} /></IconButton></Tooltip>
      {!fullscreen ? (
        <Tooltip content="Fullscreen"><IconButton size="sm" label="Fullscreen" onClick={() => setFullscreen(true)}><Maximize2 size={15} /></IconButton></Tooltip>
      ) : null}
    </div>
  );

  return (
    <div className="panel col" style={{ minHeight: 0 }}>
      <div className="panel-header">
        <div className="row gap-2" style={{ minWidth: 0 }}>
          <Sigma size={15} className="text-muted" />
          <div className="col" style={{ minWidth: 0 }}>
            <span className="font-semibold text-strong truncate">{name}</span>
            {matrix?.row_count && matrix?.column_count ? (
              <span className="text-2xs text-subtle mono">{matrix.row_count} × {matrix.column_count}</span>
            ) : null}
          </div>
        </div>
        {controls}
      </div>
      <div className="grow" style={{ minHeight: 0, overflow: "auto", padding: 8 }}>
        <MatrixGrid grid={grid} rowLabels={rowLabels} colLabels={colLabels} scientific={scientific} precision={precision} highlightDiagonal={highlightDiagonal} />
      </div>

      <Dialog open={fullscreen} onOpenChange={setFullscreen} title={name} size="xl" footer={controls}>
        <div style={{ maxHeight: "70vh", overflow: "auto" }}>
          <MatrixGrid grid={grid} rowLabels={rowLabels} colLabels={colLabels} scientific={scientific} precision={precision} highlightDiagonal={highlightDiagonal} />
        </div>
      </Dialog>
    </div>
  );
}

/** Compact vector display (column or row vector). */
export function VectorViewer({ values, labels, title, unit, precision = 4 }) {
  const grid = toGrid(values);
  const flat = grid.length && grid[0].length === 1 ? grid.map((r) => r[0]) : (grid[0] ?? []);
  return (
    <div className="panel">
      <div className="panel-header"><span className="font-semibold text-strong">{title || "Vector"}</span>{unit ? <span className="text-2xs text-subtle mono">{unit}</span> : null}</div>
      <div className="table-wrap" style={{ border: "none" }}>
        <table className="table table-compact">
          <tbody>
            {flat.map((v, i) => (
              <tr key={i}>
                <th style={{ textAlign: "left", fontSize: "var(--text-2xs)" }}>{labels?.[i] ?? `${i + 1}`}</th>
                <td className="num">{formatEngineeringNumber(Number(v), { decimals: precision, grouping: false })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
