import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useDesignCheckSets, useDesignCheckItems } from "../api/queries.js";
import { CHECK_STATUS } from "../../../lib/engineering/designChecks.js";
import { humanize } from "../../../lib/formatting/index.js";
import { formatEngineeringNumber, formatRatio } from "../../../lib/formatting/numbers.js";
import { Panel } from "../../../components/ui/Panel.jsx";
import { Select } from "../../../components/ui/Field.jsx";
import { SearchInput, FilterBar } from "../../../components/ui/SearchInput.jsx";
import { DataTable, Pagination } from "../../../components/ui/DataTable.jsx";
import { DesignCheckBadge } from "../../../components/ui/Badge.jsx";
import { Drawer } from "../../../components/ui/Dialog.jsx";
import { PropertyRow } from "../../../components/ui/Property.jsx";
import { EquationBlock } from "../../../components/construct/EquationBlock.jsx";
import { EmptyState, LoadingState } from "../../../components/ui/States.jsx";
import { ratioColorVar, ratioFill } from "../../../lib/engineering/designChecks.js";

const CATEGORIES = ["axial", "flexure", "shear", "torsion", "interaction", "buckling", "slenderness", "deflection", "drift", "stress", "prestress", "serviceability", "ultimate", "local_buckling", "global_buckling", "reinforcement"];

export function DesignChecksPanel({ projectId }) {
  const sets = useDesignCheckSets({ projectId });
  const setList = sets.data?.data ?? [];
  const [setId, setSetId] = useState(null);
  const activeSetId = setId || setList[0]?.id;

  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState({ column: "dc_ratio", direction: "desc" });
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState(null);
  const pageSize = 50;

  const items = useDesignCheckItems({ setId: activeSetId, status, category, search, sort, page, pageSize });
  const rows = items.data?.data ?? [];

  if (sets.isLoading) return <LoadingState />;
  if (!setList.length) {
    return <Panel><EmptyState icon={ShieldCheck} title="No design checks" description="Design checks appear after an analysis produces capacity results." /></Panel>;
  }

  const columns = [
    { key: "entity", header: "Entity", render: (r) => <span className="mono text-xs">{r.element ? `M${r.element.element_number}` : r.entity_type || "—"}</span> },
    { key: "check_name", header: "Check", render: (r) => <span className="font-medium">{r.check_name || r.check_code}</span> },
    { key: "check_category", header: "Category", render: (r) => humanize(r.check_category) },
    { key: "demand_value", header: "Demand", align: "right", render: (r) => formatEngineeringNumber(r.demand_value, { decimals: 2 }) },
    { key: "capacity_value", header: "Capacity", align: "right", render: (r) => formatEngineeringNumber(r.capacity_value, { decimals: 2 }) },
    { key: "dc_ratio", header: "D/C", align: "right", sortable: true, render: (r) => <DCBar value={r.dc_ratio} allowable={r.allowable_ratio} /> },
    { key: "check_status", header: "Status", render: (r) => <DesignCheckBadge status={r.check_status} /> },
  ];

  return (
    <div className="col gap-3">
      <FilterBar className="between">
        <div className="row gap-2 wrap">
          <Select value={activeSetId} onChange={(e) => { setSetId(e.target.value); setPage(1); }} style={{ width: 220 }}>
            {setList.map((s) => <option key={s.id} value={s.id}>{s.name || "Check set"}</option>)}
          </Select>
          <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Search checks…" />
          <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} style={{ width: 140 }}>
            <option value="">All status</option>
            {Object.values(CHECK_STATUS).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
          <Select value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }} style={{ width: 150 }}>
            <option value="">All categories</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{humanize(c)}</option>)}
          </Select>
        </div>
      </FilterBar>
      <DataTable columns={columns} rows={rows} loading={items.isLoading} sort={sort} onSortChange={setSort} onRowClick={(r) => setDetail(r)} compact emptyTitle="No checks match" emptyIcon={ShieldCheck} />
      <Pagination page={page} pageSize={pageSize} total={items.data?.total ?? 0} onPageChange={setPage} />

      <Drawer open={!!detail} onOpenChange={(o) => !o && setDetail(null)} title={detail?.check_name || "Design check"} description={detail?.check_code}>
        {detail ? (
          <div className="col gap-4">
            <div><DesignCheckBadge status={detail.check_status} /></div>
            <div className="col" style={{ gap: 0 }}>
              <PropertyRow label="Category" value={humanize(detail.check_category)} />
              <PropertyRow label="Demand" value={formatEngineeringNumber(detail.demand_value, { decimals: 3 })} mono />
              <PropertyRow label="Capacity" value={formatEngineeringNumber(detail.capacity_value, { decimals: 3 })} mono />
              <PropertyRow label="D/C ratio" value={formatRatio(detail.dc_ratio)} mono />
              <PropertyRow label="Allowable" value={formatRatio(detail.allowable_ratio)} mono />
              <PropertyRow label="Governing comb." value={detail.governing_combination || "—"} />
              <PropertyRow label="Reference" value={detail.equation_reference || "—"} />
            </div>
            {detail.calculation_details?.formula_latex ? <EquationBlock latex={detail.calculation_details.formula_latex} /> : null}
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}

function DCBar({ value, allowable = 1 }) {
  if (value == null) return <span className="text-subtle">—</span>;
  return (
    <span className="row gap-2" style={{ justifyContent: "flex-end" }}>
      <span className="mono tabular text-xs">{formatRatio(value)}</span>
      <span style={{ width: 48, height: 6, borderRadius: 3, background: "var(--surface-3)", overflow: "hidden", display: "inline-block" }}>
        <span style={{ display: "block", height: "100%", width: `${ratioFill(value) * 100}%`, background: ratioColorVar(value, allowable) }} />
      </span>
    </span>
  );
}
