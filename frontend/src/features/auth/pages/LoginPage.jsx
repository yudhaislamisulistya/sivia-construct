import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { toast } from "sonner";
import { LogIn, FlaskConical } from "lucide-react";
import { AuthLayout } from "./AuthLayout.jsx";
import { useAuth } from "../useAuth.js";
import { loginRequest, DEMO_CREDENTIALS } from "../authService.js";
import { routes } from "../../../config/routes.js";
import { ENV } from "../../../app/environment.js";
import { PostgrestError } from "../../../lib/postgrest/index.js";
import { Field, Input } from "../../../components/ui/Field.jsx";
import { Button } from "../../../components/ui/Button.jsx";

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { setSession, isAuthenticated, isDemo } = useAuth();
  const [formError, setFormError] = useState(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    defaultValues: isDemo ? { ...DEMO_CREDENTIALS } : { email: "", password: "" },
  });
  const redirectTo = location.state?.from || routes.dashboard;

  async function onSubmit(values) {
    setFormError(null);
    try {
      const result = await loginRequest(values.email.trim(), values.password);
      if (result?.demo) {
        toast.success("Signed in to the demo account");
        navigate(routes.dashboard, { replace: true });
        return;
      }
      if (!result?.access_token) throw new Error("No token returned");
      setSession(result);
      toast.success("Signed in");
      navigate(redirectTo, { replace: true });
    } catch (err) {
      const msg = err instanceof PostgrestError ? (err.friendlyMessage || err.message) : err?.message;
      setFormError(msg || "Sign-in failed");
    }
  }

  return (
    <AuthLayout
      title="Sign in"
      subtitle="Welcome back. Access your projects and engineering modules."
      footer={<>Don&apos;t have an account? <Link to={routes.signup} className="text-accent font-medium">Create one</Link></>}
    >
      {isAuthenticated ? (
        <div className="text-xs text-muted">You are already signed in. <Link to={routes.dashboard} className="text-accent">Go to dashboard</Link>.</div>
      ) : null}

      <form className="col gap-4" onSubmit={handleSubmit(onSubmit)}>
        {formError ? (
          <div className="text-sm" style={{ padding: "8px 12px", background: "var(--danger-soft)", color: "var(--construct-red-600)", borderRadius: "var(--radius-sm)", border: "1px solid rgba(239,68,68,0.3)" }}>
            {formError}
          </div>
        ) : null}
        <Field label="Email" required error={errors.email?.message}>
          <Input type="email" autoComplete="email" placeholder="you@example.com"
            {...register("email", { required: "Email is required" })} invalid={!!errors.email} />
        </Field>
        <Field label="Password" required error={errors.password?.message}>
          <Input type="password" autoComplete="current-password" placeholder="••••••••"
            {...register("password", { required: "Password is required" })} invalid={!!errors.password} />
        </Field>
        <Button type="submit" variant="primary" loading={isSubmitting} icon={LogIn} className="full">Sign in</Button>
      </form>

      <div className="row gap-2" style={{ alignItems: "center" }}>
        <span className="divider grow" /><span className="text-2xs text-subtle">or</span><span className="divider grow" />
      </div>

      <Button variant="subtle" icon={FlaskConical} className="full" onClick={() => navigate(routes.dashboard)}>
        Explore the demo {ENV.authMode === "demo" ? "(active)" : ""}
      </Button>
      {isDemo ? (
        <div className="text-2xs text-muted" style={{ textAlign: "center", padding: "8px 10px", background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: "var(--radius-sm)" }}>
          Demo account (works offline, no backend):<br />
          <span className="mono text-strong">{DEMO_CREDENTIALS.email}</span> / <span className="mono text-strong">{DEMO_CREDENTIALS.password}</span>
        </div>
      ) : (
        <p className="text-2xs text-subtle" style={{ textAlign: "center" }}>
          Demo mode uses local sample data — clearly labelled and never written to the database.
        </p>
      )}
    </AuthLayout>
  );
}
