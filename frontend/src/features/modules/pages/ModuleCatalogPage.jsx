import { Link } from "react-router-dom";
import { ArrowRight, Boxes } from "lucide-react";
import { useEngineeringModules, moduleCapabilities } from "../api/queries.js";
import { MODULE_META, MODULE_GROUPS, moduleMetaByCode } from "../../../config/modules.js";
import { MODULE_LABELS } from "../../../config/navigation.js";
import { routes } from "../../../config/routes.js";
import { humanize } from "../../../lib/formatting/index.js";
import { PageHeader } from "../../../components/ui/PageHeader.jsx";
import { Card } from "../../../components/ui/Panel.jsx";
import { Badge } from "../../../components/ui/Badge.jsx";
import { LoadingState, ErrorState } from "../../../components/ui/States.jsx";
import { ModuleIllustration } from "../../../components/construct/ModuleIllustration.jsx";

export default function ModuleCatalogPage() {
  const { data, isLoading, error, refetch } = useEngineeringModules();
  const modules = data?.data ?? [];

  // group DB modules by their UI group; fall back to static meta if catalog empty
  const byGroup = {};
  const source = modules.length ? modules : Object.entries(MODULE_META).map(([code]) => ({ code, name: MODULE_LABELS[code], method_name: "", dimension: meta(code)?.group }));
  for (const m of source) {
    const metaInfo = moduleMetaByCode(m.code);
    if (!metaInfo) continue;
    (byGroup[metaInfo.group] ||= []).push(m);
  }

  return (
    <div className="app-content-inner">
      <PageHeader
        eyebrow="Catalog"
        title="Engineering Modules"
        description="Ten integrated analysis & design modules — from matrix-method frames to 3D steel buildings."
        icon={Boxes}
      />
      {error ? <ErrorState error={error} onRetry={refetch} /> : null}
      {isLoading ? <LoadingState label="Loading module catalog…" /> : null}

      {!isLoading && !error
        ? Object.entries(MODULE_GROUPS)
            .sort((a, b) => a[1].order - b[1].order)
            .filter(([key]) => byGroup[key]?.length)
            .map(([key, group]) => (
              <section key={key} style={{ marginBottom: "var(--space-8)" }}>
                <div className="row gap-2" style={{ marginBottom: "var(--space-3)" }}>
                  <span className="node-dot" />
                  <h2 style={{ fontSize: "var(--text-md)" }}>{group.label}</h2>
                  <span className="badge badge-neutral">{byGroup[key].length}</span>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(320px,1fr))", gap: "var(--space-4)" }}>
                  {byGroup[key].map((m) => <ModuleCard key={m.code} module={m} />)}
                </div>
              </section>
            ))
        : null}
    </div>
  );
}

function meta(code) { return moduleMetaByCode(code); }

function ModuleCard({ module }) {
  const m = moduleMetaByCode(module.code);
  const caps = moduleCapabilities(module);
  return (
    <Card className="col" style={{ overflow: "hidden" }}>
      <div style={{ height: 96, background: "var(--surface-2)", borderBottom: "1px solid var(--border)", color: m?.accent, position: "relative" }}>
        <div style={{ position: "absolute", inset: 0, padding: "10px 14px" }}>
          <ModuleIllustration name={m?.illustration || "matrix"} />
        </div>
      </div>
      <div className="panel-body col gap-3 grow">
        <div className="between">
          <h3 style={{ fontSize: "var(--text-md)" }}>{module.name || MODULE_LABELS[module.code]}</h3>
          {module.dimension ? <Badge tone="neutral" square>{module.dimension}</Badge> : null}
        </div>
        <div className="row gap-2 wrap">
          <Badge tone="accent">{module.method_name || "—"}</Badge>
          {module.category?.name ? <Badge tone="neutral">{module.category.name}</Badge> : null}
        </div>
        <p className="text-xs text-muted grow">{m?.blurb || module.description}</p>
        {caps.length ? (
          <div className="row gap-1 wrap">
            {caps.slice(0, 4).map((c) => <span key={c.code} className="badge badge-neutral text-2xs">{humanize(c.name)}</span>)}
            {caps.length > 4 ? <span className="text-2xs text-subtle">+{caps.length - 4}</span> : null}
          </div>
        ) : null}
        <Link to={routes.module(m?.slug)} className="btn btn-primary full" style={{ marginTop: 4 }}>
          Open module <ArrowRight size={15} />
        </Link>
      </div>
    </Card>
  );
}
