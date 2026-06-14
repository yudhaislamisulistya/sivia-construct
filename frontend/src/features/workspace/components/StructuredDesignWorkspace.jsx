import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Play, SlidersHorizontal, Gauge, ShieldCheck, AlertTriangle } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useInstanceParameters, instanceParametersRepository, revisionKeys } from "../../modules/api/instances.js";
import { specDefaults } from "../../../lib/engineering/design/index.js";
import { formatEngineeringNumber } from "../../../lib/formatting/numbers.js";
import { Panel, PanelHeader } from "../../../components/ui/Panel.jsx";
import { Button } from "../../../components/ui/Button.jsx";
import { Badge } from "../../../components/ui/Badge.jsx";
import { Field, NumericInput } from "../../../components/ui/Field.jsx";
import { LoadingState } from "../../../components/ui/States.jsx";
import { ModuleIllustration } from "../../../components/construct/ModuleIllustration.jsx";
import { ResultDisclaimer } from "../../../components/construct/Banners.jsx";

const toneFor = (s) => (s === "pass" ? "success" : s === "fail" ? "danger" : s === "warning" ? "warning" : "neutral");
const badgeText = (s) => (s === "pass" ? "OK" : s === "fail" ? "FAIL" : s === "warning" ? "WARN" : "");

/** Structured per-module design editor + real (non-DEMO) computed results. */
export function StructuredDesignWorkspace({ instance, revisionId, meta, spec }) {
  const params = useInstanceParameters(revisionId);
  const qc = useQueryClient();
  const existing = useMemo(() => params.data?.data ?? [], [params.data]);
  const [values, setValues] = useState(null);
  const [results, setResults] = useState(null);
  const [errors, setErrors] = useState([]);
  const [running, setRunning] = useState(false);

  const initial = useMemo(() => {
    const def = specDefaults(spec);
    const byKey = new Map(existing.map((p) => [p.parameter_key, p.numeric_value]));
    const out = {};
    for (const k of Object.keys(def)) {
      const v = byKey.has(k) && byKey.get(k) != null ? byKey.get(k) : def[k];
      out[k] = String(v);
    }
    return out;
  }, [spec, existing]);

  const form = values ?? initial;
  const setField = (k, v) => setValues({ ...form, [k]: v });

  async function run() {
    const nums = {};
    for (const k of Object.keys(form)) nums[k] = form[k] === "" ? null : Number(form[k]);
    const res = spec.compute(nums);
    if (!res.ok) {
      setErrors(res.errors || ["Input tidak valid."]);
      setResults(null);
      toast.error(res.errors?.[0] || "Input tidak valid");
      return;
    }
    setErrors([]);
    setResults(res);
    toast[res.status === "fail" ? "warning" : "success"](`Perhitungan selesai — ${res.summary}`);

    // persist inputs (upsert by key) — best effort
    setRunning(true);
    try {
      const byKey = new Map(existing.map((p) => [p.parameter_key, p]));
      await Promise.all(Object.keys(nums).map((k) => {
        const row = byKey.get(k);
        if (row) return instanceParametersRepository.update(row.id, { numeric_value: nums[k] });
        return instanceParametersRepository.create({ module_instance_revision_id: revisionId, parameter_key: k, numeric_value: nums[k], source: "user" });
      }));
      qc.invalidateQueries({ queryKey: revisionKeys.sub(revisionId, "parameters") });
    } catch { /* persistence is non-blocking */ }
    finally { setRunning(false); }
  }

  if (params.isLoading) return <div className="app-content-inner"><LoadingState label="Memuat editor desain…" /></div>;

  const overall = results?.status;

  return (
    <div className="scroll-y" style={{ height: "100%" }}>
      <div className="app-content-inner" style={{ maxWidth: 1100 }}>
        <div className="row gap-3 between wrap" style={{ marginBottom: "var(--space-5)" }}>
          <div className="row gap-3">
            <span style={{ width: 64, height: 42, color: meta?.accent }}><ModuleIllustration name={meta?.illustration || "matrix"} /></span>
            <div className="col">
              <h1 style={{ fontSize: "var(--text-xl)" }}>{instance.name}</h1>
              <span className="text-sm text-muted">{instance.module?.name} · {spec.standard}</span>
            </div>
          </div>
          <Button variant="primary" icon={Play} loading={running} onClick={run}>Run design</Button>
        </div>

        {overall ? (() => {
          const bar = overall === "pass" ? "pass" : overall === "fail" ? "fail" : overall === "warning" ? "warning" : "info";
          const title = overall === "pass" ? "Desain memenuhi" : overall === "fail" ? "Desain TIDAK memenuhi" : overall === "warning" ? "Perlu perhatian" : "Perhitungan selesai";
          const accent = bar === "info" ? "var(--border-strong)" : `var(--check-${bar})`;
          return (
            <div className="panel" style={{ padding: "12px 16px", marginBottom: "var(--space-4)", borderLeft: `3px solid ${accent}` }}>
              <div className="row gap-2" style={{ alignItems: "center" }}>
                {overall === "pass" ? <ShieldCheck size={18} style={{ color: "var(--check-pass)" }} /> : overall === "info" ? <Gauge size={18} className="text-muted" /> : <AlertTriangle size={18} style={{ color: `var(--check-${bar})` }} />}
                <div className="col">
                  <span className="text-sm font-semibold">{title}</span>
                  <span className="text-xs text-muted">{results.summary}</span>
                </div>
              </div>
            </div>
          );
        })() : null}

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "var(--space-4)", alignItems: "start" }}>
          <Panel>
            <PanelHeader title="Input desain" icon={SlidersHorizontal} subtitle="Isi parameter, lalu tekan Run design" />
            <div className="panel-body col gap-4">
              {spec.groups.map((g) => (
                <div key={g.title} className="col gap-2">
                  <span className="eyebrow">{g.title}</span>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "var(--space-3)" }}>
                    {g.fields.map((f) => (
                      <Field key={f.key} label={f.label}>
                        <NumericInput unit={f.unit || undefined} value={form[f.key] ?? ""} onChange={(v) => setField(f.key, v)} placeholder={String(f.default)} />
                      </Field>
                    ))}
                  </div>
                </div>
              ))}
              {errors.length ? (
                <div className="col gap-1">
                  {errors.map((e, i) => <span key={i} className="text-xs" style={{ color: "var(--check-fail)" }}>• {e}</span>)}
                </div>
              ) : null}
            </div>
          </Panel>

          <Panel>
            <PanelHeader title={results ? "Hasil perhitungan" : "Hasil"} icon={Gauge} subtitle={spec.standard} />
            <div className="panel-body col gap-2">
              {!results ? (
                <p className="text-sm text-muted" style={{ padding: "8px 0" }}>
                  Tekan <strong className="text-strong">Run design</strong> untuk menghitung. Hasil dihitung nyata dari input (bukan DEMO) dan tetap memerlukan verifikasi engineer.
                </p>
              ) : (
                results.rows.map((r, i) => (
                  <div key={i} className="row gap-2 between" style={{ padding: "6px 0", borderBottom: "1px solid var(--border-subtle)" }}>
                    <span className="text-sm">
                      {r.label}
                      {r.note ? <span className="text-2xs text-subtle"> · {r.note}</span> : null}
                    </span>
                    <span className="row gap-1" style={{ alignItems: "center" }}>
                      <span className="mono tabular text-sm text-strong">
                        {r.text != null ? r.text : formatEngineeringNumber(r.value, { decimals: r.dp ?? 2 })}{r.unit ? ` ${r.unit}` : ""}
                      </span>
                      {r.status && r.status !== "info" ? <Badge tone={toneFor(r.status)}>{badgeText(r.status)}</Badge> : null}
                    </span>
                  </div>
                ))
              )}
            </div>
          </Panel>
        </div>

        <div style={{ marginTop: "var(--space-4)" }}>
          <ResultDisclaimer />
        </div>
      </div>
    </div>
  );
}
