import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Check, ChevronLeft, ChevronRight, FolderPlus } from "lucide-react";
import { projectSchema, toProjectPayload, PROJECT_TYPES } from "../schemas/projectSchema.js";
import { useCreateProject } from "../api/queries.js";
import { useOrganizations } from "../../organizations/api/queries.js";
import { useStandards, useUnits } from "../../reference/api/queries.js";
import { routes } from "../../../config/routes.js";
import { MODULE_META } from "../../../config/modules.js";
import { MODULE_LABELS } from "../../../config/navigation.js";
import { PostgrestError } from "../../../lib/postgrest/index.js";
import { PageHeader } from "../../../components/ui/PageHeader.jsx";
import { Panel } from "../../../components/ui/Panel.jsx";
import { Field, Input, Textarea, Select, NumericInput } from "../../../components/ui/Field.jsx";
import { Button } from "../../../components/ui/Button.jsx";
import { ModuleIllustration } from "../../../components/construct/ModuleIllustration.jsx";
import { AuthRequiredBanner } from "../../../components/construct/Banners.jsx";

const STEPS = [
  { id: "general", title: "General", fields: ["organization_id", "project_code", "name", "project_type", "description", "client_name"] },
  { id: "engineering", title: "Engineering", fields: ["default_standard_id", "default_length_unit_id", "default_force_unit_id"] },
  { id: "location", title: "Location", fields: ["latitude", "longitude", "elevation"] },
  { id: "modules", title: "Modules", fields: [] },
  { id: "review", title: "Review", fields: [] },
];

export default function ProjectCreatePage() {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [selectedModules, setSelectedModules] = useState([]);
  const orgs = useOrganizations();
  const standards = useStandards();
  const units = useUnits();
  const createProject = useCreateProject();

  const form = useForm({
    resolver: zodResolver(projectSchema),
    mode: "onBlur",
    defaultValues: {
      organization_id: "", project_code: "", name: "", project_type: "structural_analysis",
      description: "", client_name: "", default_standard_id: "", default_length_unit_id: "",
      default_force_unit_id: "", latitude: "", longitude: "", elevation: "",
    },
  });
  const { register, handleSubmit, trigger, formState: { errors }, watch } = form;
  // eslint-disable-next-line react-hooks/incompatible-library -- RHF watch() is the intended live-values API here
  const values = watch();

  const orgList = orgs.data?.data ?? [];
  const noOrgs = !orgs.isLoading && orgList.length === 0;

  async function next() {
    const ok = await trigger(STEPS[step].fields);
    if (ok) setStep((s) => Math.min(s + 1, STEPS.length - 1));
  }
  function back() { setStep((s) => Math.max(s - 1, 0)); }

  function toggleModule(code) {
    setSelectedModules((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));
  }

  async function onSubmit(data) {
    try {
      const project = await createProject.mutateAsync(toProjectPayload(data));
      toast.success("Project created");
      navigate(routes.project(project.id));
    } catch (err) {
      if (err instanceof PostgrestError && err.isPermission) {
        toast.error("Modul ini membutuhkan autentikasi JWT dan hak akses organisasi.");
      } else {
        toast.error(err?.friendlyMessage || "Failed to create project");
      }
    }
  }

  return (
    <div className="app-content-inner" style={{ maxWidth: 920 }}>
      <PageHeader
        eyebrow="New"
        title="Create Project"
        icon={FolderPlus}
        breadcrumbs={[{ label: "Projects", to: routes.projects }, { label: "New project" }]}
      />

      {/* Stepper */}
      <div className="row gap-1 wrap" style={{ marginBottom: "var(--space-5)" }}>
        {STEPS.map((s, i) => (
          <div key={s.id} className="row gap-2" style={{ flex: 1, minWidth: 120 }}>
            <span className="center mono text-2xs" style={{ width: 24, height: 24, borderRadius: "50%", flexShrink: 0,
              background: i < step ? "var(--accent)" : i === step ? "var(--accent-soft)" : "var(--surface-2)",
              color: i < step ? "#fff" : i === step ? "var(--accent-text)" : "var(--text-subtle)",
              border: `1px solid ${i <= step ? "var(--accent-border)" : "var(--border)"}` }}>
              {i < step ? <Check size={13} /> : i + 1}
            </span>
            <span className="text-xs font-medium" style={{ color: i === step ? "var(--text-strong)" : "var(--text-subtle)" }}>{s.title}</span>
            {i < STEPS.length - 1 ? <span className="grow" style={{ height: 1, background: "var(--border)" }} /> : null}
          </div>
        ))}
      </div>

      {noOrgs ? <AuthRequiredBanner className="" /> : null}

      <form onSubmit={handleSubmit(onSubmit)}>
        <Panel className="panel-body" style={{ marginTop: noOrgs ? "var(--space-4)" : 0 }}>
          {step === 0 ? (
            <div className="col gap-4">
              <Field label="Organization" required error={errors.organization_id?.message} hint={noOrgs ? "No organizations are visible in the current session." : undefined}>
                <Select {...register("organization_id")} invalid={!!errors.organization_id}>
                  <option value="">Select organization…</option>
                  {orgList.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </Select>
              </Field>
              <div className="row gap-4 wrap">
                <Field label="Project code" required error={errors.project_code?.message} className="grow">
                  <Input {...register("project_code")} placeholder="BRG-2026-001" invalid={!!errors.project_code} />
                </Field>
                <Field label="Project type" className="grow">
                  <Select {...register("project_type")}>
                    {PROJECT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </Select>
                </Field>
              </div>
              <Field label="Project name" required error={errors.name?.message}>
                <Input {...register("name")} placeholder="Cisanggarung Steel Box Bridge" invalid={!!errors.name} />
              </Field>
              <Field label="Client" error={errors.client_name?.message}>
                <Input {...register("client_name")} placeholder="Directorate General of Highways" />
              </Field>
              <Field label="Description">
                <Textarea {...register("description")} placeholder="Short description of the project scope…" />
              </Field>
            </div>
          ) : null}

          {step === 1 ? (
            <div className="col gap-4">
              <Field label="Design standard">
                <Select {...register("default_standard_id")}>
                  <option value="">Select standard…</option>
                  {(standards.data?.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
                </Select>
              </Field>
              <div className="row gap-4 wrap">
                <Field label="Length unit" className="grow">
                  <Select {...register("default_length_unit_id")}>
                    <option value="">Select…</option>
                    {(units.data?.data ?? []).filter((u) => u.quantity_type === "length").map((u) => <option key={u.id} value={u.id}>{u.code} — {u.name}</option>)}
                  </Select>
                </Field>
                <Field label="Force unit" className="grow">
                  <Select {...register("default_force_unit_id")}>
                    <option value="">Select…</option>
                    {(units.data?.data ?? []).filter((u) => u.quantity_type === "force").map((u) => <option key={u.id} value={u.id}>{u.code} — {u.name}</option>)}
                  </Select>
                </Field>
              </div>
            </div>
          ) : null}

          {step === 2 ? (
            <div className="row gap-4 wrap">
              <Field label="Latitude" error={errors.latitude?.message} className="grow">
                <NumericInput unit="°" {...form.register("latitude")} />
              </Field>
              <Field label="Longitude" error={errors.longitude?.message} className="grow">
                <NumericInput unit="°" {...form.register("longitude")} />
              </Field>
              <Field label="Elevation" error={errors.elevation?.message} className="grow">
                <NumericInput unit="m" {...form.register("elevation")} />
              </Field>
            </div>
          ) : null}

          {step === 3 ? (
            <div>
              <p className="text-sm text-muted" style={{ marginBottom: "var(--space-4)" }}>Select engineering modules to enable (you can launch them from the project later).</p>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(220px,1fr))", gap: "var(--space-3)" }}>
                {Object.entries(MODULE_META).map(([code, meta]) => {
                  const on = selectedModules.includes(code);
                  return (
                    <button type="button" key={code} onClick={() => toggleModule(code)} className="card panel-body row gap-3"
                      style={{ textAlign: "left", borderColor: on ? "var(--accent)" : "var(--border)", background: on ? "var(--accent-soft)" : "var(--surface)" }}>
                      <span style={{ width: 44, height: 30, color: meta.accent, flexShrink: 0 }}><ModuleIllustration name={meta.illustration} /></span>
                      <span className="col" style={{ minWidth: 0 }}>
                        <span className="text-sm font-medium truncate">{MODULE_LABELS[code]}</span>
                        <span className="text-2xs text-subtle">{on ? "Selected" : "Tap to select"}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {step === 4 ? (
            <div className="col gap-3">
              <Review label="Code" value={values.project_code} />
              <Review label="Name" value={values.name} />
              <Review label="Type" value={PROJECT_TYPES.find((t) => t.value === values.project_type)?.label} />
              <Review label="Client" value={values.client_name || "—"} />
              <Review label="Organization" value={orgList.find((o) => o.id === values.organization_id)?.name || "—"} />
              <Review label="Modules" value={selectedModules.length ? selectedModules.map((c) => MODULE_LABELS[c]).join(", ") : "None selected"} />
            </div>
          ) : null}
        </Panel>

        <div className="between" style={{ marginTop: "var(--space-4)" }}>
          <Button type="button" variant="ghost" onClick={back} disabled={step === 0} icon={ChevronLeft}>Back</Button>
          {step < STEPS.length - 1 ? (
            <Button type="button" variant="primary" onClick={next} iconRight={<ChevronRight size={15} />}>Continue</Button>
          ) : (
            <Button type="submit" variant="primary" loading={createProject.isPending} icon={Check}>Create Project</Button>
          )}
        </div>
      </form>
    </div>
  );
}

function Review({ label, value }) {
  return (
    <div className="between" style={{ padding: "8px 0", borderBottom: "1px solid var(--border-subtle)" }}>
      <span className="text-xs text-muted">{label}</span>
      <span className="text-sm font-medium text-strong">{value || "—"}</span>
    </div>
  );
}
