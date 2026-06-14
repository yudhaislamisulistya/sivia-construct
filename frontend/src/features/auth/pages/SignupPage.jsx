import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { UserPlus } from "lucide-react";
import { AuthLayout } from "./AuthLayout.jsx";
import { useAuth } from "../useAuth.js";
import { signupRequest } from "../authService.js";
import { routes } from "../../../config/routes.js";
import { PostgrestError } from "../../../lib/postgrest/index.js";
import { Field, Input } from "../../../components/ui/Field.jsx";
import { Button } from "../../../components/ui/Button.jsx";

export default function SignupPage() {
  const navigate = useNavigate();
  const { setSession } = useAuth();
  const [formError, setFormError] = useState(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    defaultValues: { full_name: "", email: "", password: "", organization_name: "" },
  });

  async function onSubmit(values) {
    setFormError(null);
    try {
      const result = await signupRequest({
        email: values.email.trim(),
        password: values.password,
        full_name: values.full_name.trim(),
        organization_name: values.organization_name.trim(),
      });
      if (!result?.access_token) throw new Error("No token returned");
      setSession(result);
      toast.success("Account created");
      navigate(routes.dashboard, { replace: true });
    } catch (err) {
      const msg = err instanceof PostgrestError ? (err.friendlyMessage || err.message) : err?.message;
      setFormError(msg || "Sign-up failed");
    }
  }

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Sets up your user and a personal organization so you can start modelling."
      footer={<>Already have an account? <Link to={routes.login} className="text-accent font-medium">Sign in</Link></>}
    >
      <form className="col gap-4" onSubmit={handleSubmit(onSubmit)}>
        {formError ? (
          <div className="text-sm" style={{ padding: "8px 12px", background: "var(--danger-soft)", color: "var(--construct-red-600)", borderRadius: "var(--radius-sm)", border: "1px solid rgba(239,68,68,0.3)" }}>
            {formError}
          </div>
        ) : null}
        <Field label="Full name" error={errors.full_name?.message}>
          <Input autoComplete="name" placeholder="Jane Engineer" {...register("full_name")} />
        </Field>
        <Field label="Email" required error={errors.email?.message}>
          <Input type="email" autoComplete="email" placeholder="you@example.com"
            {...register("email", { required: "Email is required" })} invalid={!!errors.email} />
        </Field>
        <Field label="Password" required hint="At least 8 characters." error={errors.password?.message}>
          <Input type="password" autoComplete="new-password" placeholder="••••••••"
            {...register("password", { required: "Password is required", minLength: { value: 8, message: "At least 8 characters" } })} invalid={!!errors.password} />
        </Field>
        <Field label="Organization name" error={errors.organization_name?.message}>
          <Input placeholder="Acme Engineering (optional)" {...register("organization_name")} />
        </Field>
        <Button type="submit" variant="primary" loading={isSubmitting} icon={UserPlus} className="full">Create account</Button>
      </form>
      <p className="text-2xs text-subtle" style={{ textAlign: "center" }}>
        Requires the auth migrations applied to the database and a matching PGRST_JWT_SECRET on PostgREST.
      </p>
    </AuthLayout>
  );
}
