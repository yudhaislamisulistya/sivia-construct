
-- ############################################################################  [00_header]
-- ============================================================================
--  Sivia Construct — Integrated BIM and Engineering Platform
--  PostgreSQL 15 database initialization script (init.sql)
--
--  Target image : postgres:15-alpine
--  Mounted at   : /docker-entrypoint-initdb.d/init.sql
--  Database name: supplied via the POSTGRES_DB environment variable
--                 (this script intentionally does NOT run CREATE DATABASE / \c).
--
--  The whole script runs inside a single transaction (BEGIN ... COMMIT) and is
--  safe to re-run on an existing database (fully idempotent).
-- ============================================================================

BEGIN;

SET client_min_messages = warning;
-- Allow helper functions to reference tables that are created later in the script.
SET check_function_bodies = false;
SET search_path = public;

-- ----------------------------------------------------------------------------
-- Extensions
-- ----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid(), crypto helpers
CREATE EXTENSION IF NOT EXISTS citext;     -- case-insensitive email storage

-- ----------------------------------------------------------------------------
-- Application / API roles (idempotent, NOLOGIN, no hard-coded passwords).
--   web_anon      : anonymous PostgREST role, read-only public catalog.
--   authenticated : signed-in users, access governed by Row-Level Security.
--   service_role  : trusted internal services (bypasses RLS).
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'web_anon') THEN
    CREATE ROLE web_anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN;
  END IF;
END
$$;

-- service_role is for internal jobs and is allowed to bypass Row-Level Security.
-- (Requires superuser at init time; degrade gracefully otherwise.)
DO $$
BEGIN
  EXECUTE 'ALTER ROLE service_role BYPASSRLS';
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'service_role BYPASSRLS not set (needs superuser); continuing.';
  WHEN OTHERS THEN
    RAISE NOTICE 'service_role BYPASSRLS not set (%); continuing.', SQLERRM;
END
$$;

-- Let the connecting authenticator role (PostgREST) switch into the API roles.
DO $$
BEGIN
  EXECUTE format('GRANT web_anon, authenticated, service_role TO %I', current_user);
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'Could not grant API roles to %: %; continuing.', current_user, SQLERRM;
END
$$;

GRANT USAGE ON SCHEMA public TO web_anon, authenticated, service_role;

-- ############################################################################  [01_functions]
-- ============================================================================
-- 01  Common helper functions
-- ============================================================================

-- Touch updated_at on every UPDATE.
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
COMMENT ON FUNCTION set_updated_at() IS 'BEFORE UPDATE trigger: sets updated_at to the current timestamp.';

-- Read the "sub" (user id) claim from the PostgREST JWT context.
CREATE OR REPLACE FUNCTION current_app_user_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_claims text;
BEGIN
  v_claims := nullif(current_setting('request.jwt.claims', true), '');
  IF v_claims IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN nullif(v_claims::jsonb ->> 'sub', '')::uuid;
EXCEPTION
  WHEN others THEN
    RETURN NULL;
END;
$$;
COMMENT ON FUNCTION current_app_user_id() IS 'Returns the authenticated user id (JWT "sub" claim) or NULL.';

-- Read the "organization_id" claim from the JWT context.
CREATE OR REPLACE FUNCTION current_organization_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_claims text;
BEGIN
  v_claims := nullif(current_setting('request.jwt.claims', true), '');
  IF v_claims IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN nullif(v_claims::jsonb ->> 'organization_id', '')::uuid;
EXCEPTION
  WHEN others THEN
    RETURN NULL;
END;
$$;
COMMENT ON FUNCTION current_organization_id() IS 'Returns the active organization id (JWT "organization_id" claim) or NULL.';

-- Read the "project_id" claim from the JWT context.
CREATE OR REPLACE FUNCTION current_project_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_claims text;
BEGIN
  v_claims := nullif(current_setting('request.jwt.claims', true), '');
  IF v_claims IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN nullif(v_claims::jsonb ->> 'project_id', '')::uuid;
EXCEPTION
  WHEN others THEN
    RETURN NULL;
END;
$$;
COMMENT ON FUNCTION current_project_id() IS 'Returns the active project id (JWT "project_id" claim) or NULL.';

-- Engineering pass/fail helper. Never divides by zero.
CREATE OR REPLACE FUNCTION calculate_check_status(
  demand          double precision,
  capacity        double precision,
  allowable_ratio double precision DEFAULT 1.0
)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_ratio double precision;
  v_allow double precision;
BEGIN
  IF demand IS NULL OR capacity IS NULL THEN
    RETURN 'not_checked';
  END IF;

  v_allow := COALESCE(allowable_ratio, 1.0);
  IF v_allow <= 0 THEN
    v_allow := 1.0;
  END IF;

  IF capacity = 0 THEN
    -- No capacity: only "no demand" passes; any demand fails.
    IF demand = 0 THEN
      RETURN 'pass';
    ELSE
      RETURN 'fail';
    END IF;
  END IF;

  v_ratio := abs(demand) / abs(capacity);
  IF v_ratio <= v_allow THEN
    RETURN 'pass';
  ELSE
    RETURN 'fail';
  END IF;
END;
$$;
COMMENT ON FUNCTION calculate_check_status(double precision, double precision, double precision)
  IS 'Returns pass / fail / not_checked from demand, capacity and allowable D/C ratio. Division-by-zero safe.';

-- Promote a revision to the "current" revision of its module instance when approved.
CREATE OR REPLACE FUNCTION set_current_model_revision()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.revision_status = 'approved'
     AND (TG_OP = 'INSERT' OR OLD.revision_status IS DISTINCT FROM 'approved') THEN
    UPDATE project_module_instances
       SET current_revision_id = NEW.id,
           updated_at          = now()
     WHERE id = NEW.module_instance_id;
  END IF;
  RETURN NEW;
END;
$$;
COMMENT ON FUNCTION set_current_model_revision() IS 'On revision approval, points the parent module instance current_revision_id at the approved revision.';

-- Generic audit-trail writer. SECURITY DEFINER so it can always write audit_logs
-- regardless of the acting role's direct privileges.
CREATE OR REPLACE FUNCTION write_audit_log()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old      jsonb;
  v_new      jsonb;
  v_row      jsonb;
  v_record   uuid;
  v_org      uuid;
  v_proj     uuid;
  v_headers  jsonb;
  v_reqid    text;
  v_ip       text;
  v_agent    text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_old := to_jsonb(OLD); v_new := NULL;  v_row := v_old;
  ELSIF TG_OP = 'UPDATE' THEN
    v_old := to_jsonb(OLD); v_new := to_jsonb(NEW); v_row := v_new;
  ELSE
    v_old := NULL; v_new := to_jsonb(NEW); v_row := v_new;
  END IF;

  BEGIN v_record := nullif(v_row ->> 'id', '')::uuid; EXCEPTION WHEN others THEN v_record := NULL; END;
  BEGIN v_org := nullif(v_row ->> 'organization_id', '')::uuid; EXCEPTION WHEN others THEN v_org := NULL; END;
  BEGIN v_proj := nullif(v_row ->> 'project_id', '')::uuid; EXCEPTION WHEN others THEN v_proj := NULL; END;
  IF v_org  IS NULL THEN v_org  := current_organization_id(); END IF;
  IF v_proj IS NULL THEN v_proj := current_project_id(); END IF;

  BEGIN
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  EXCEPTION WHEN others THEN
    v_headers := NULL;
  END;
  v_reqid := v_headers ->> 'x-request-id';
  v_ip    := COALESCE(v_headers ->> 'x-forwarded-for', v_headers ->> 'x-real-ip');
  v_agent := v_headers ->> 'user-agent';

  INSERT INTO audit_logs(
    organization_id, user_id, project_id, table_name, record_id, operation,
    old_data, new_data, ip_address, user_agent, request_id)
  VALUES (
    v_org, current_app_user_id(), v_proj, TG_TABLE_NAME, v_record, TG_OP,
    v_old, v_new, v_ip, v_agent, v_reqid);

  RETURN COALESCE(NEW, OLD);
END;
$$;
COMMENT ON FUNCTION write_audit_log() IS 'AFTER INSERT/UPDATE/DELETE trigger: records the change into audit_logs (best-effort tenant + request metadata).';

-- ############################################################################  [02_schema_version]
-- ============================================================================
-- 02  Schema version registry
-- ============================================================================
CREATE TABLE IF NOT EXISTS schema_versions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version     VARCHAR(20) NOT NULL UNIQUE,
  description TEXT,
  applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE schema_versions IS 'Tracks applied schema versions for the Sivia Construct database.';

INSERT INTO schema_versions (version, description)
VALUES ('1.0.0', 'Initial Sivia Construct database schema')
ON CONFLICT (version) DO NOTHING;

-- ############################################################################  [10_identity]
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email CITEXT NOT NULL UNIQUE,
    full_name TEXT,
    avatar_url TEXT,
    phone TEXT,
    job_title TEXT,
    professional_license TEXT,
    preferred_language TEXT NOT NULL DEFAULT 'id',
    timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','suspended','inactive')),
    last_login_at TIMESTAMPTZ,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ
);

COMMENT ON TABLE users IS 'Platform user accounts (authentication identities). Passwords are never stored here; auth is delegated externally.';
COMMENT ON COLUMN users.professional_license IS 'Professional engineering license / registration number (e.g. SKA), free text.';
COMMENT ON COLUMN users.preferred_language IS 'Preferred UI language code (default Indonesian).';
COMMENT ON COLUMN users.timezone IS 'IANA timezone identifier used for displaying timestamps to this user.';
COMMENT ON COLUMN users.status IS 'Account lifecycle status: pending, active, suspended, inactive.';
COMMENT ON COLUMN users.last_login_at IS 'Timestamp of the most recent successful login.';
COMMENT ON COLUMN users.metadata IS 'Flexible per-user metadata bag.';
COMMENT ON COLUMN users.deleted_at IS 'Soft-delete marker; non-null means the user is logically deleted.';

CREATE TABLE IF NOT EXISTS organizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    legal_name TEXT,
    organization_type TEXT NOT NULL DEFAULT 'other' CHECK (organization_type IN ('contractor','consultant','owner','government','university','individual','other')),
    email CITEXT,
    phone TEXT,
    website TEXT,
    logo_url TEXT,
    country_code TEXT NOT NULL DEFAULT 'ID',
    default_currency TEXT NOT NULL DEFAULT 'IDR',
    default_unit_system TEXT NOT NULL DEFAULT 'SI' CHECK (default_unit_system IN ('SI','metric','imperial')),
    subscription_plan TEXT NOT NULL DEFAULT 'free',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','inactive','pending')),
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ,
    created_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
    updated_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL
);

COMMENT ON TABLE organizations IS 'Tenant organizations (top-level multi-tenancy boundary). All projects and catalogs are scoped to an organization.';
COMMENT ON COLUMN organizations.code IS 'Globally unique short code identifying the organization.';
COMMENT ON COLUMN organizations.slug IS 'Globally unique URL-safe slug for the organization.';
COMMENT ON COLUMN organizations.organization_type IS 'Type of organization: contractor, consultant, owner, government, university, individual, other.';
COMMENT ON COLUMN organizations.country_code IS 'ISO country code of the organization (default ID).';
COMMENT ON COLUMN organizations.default_unit_system IS 'Default unit system for new work: SI, metric, imperial.';
COMMENT ON COLUMN organizations.status IS 'Organization lifecycle status: active, suspended, inactive, pending.';
COMMENT ON COLUMN organizations.settings IS 'Flexible organization-level configuration bag.';
COMMENT ON COLUMN organizations.deleted_at IS 'Soft-delete marker; non-null means the organization is logically deleted.';
COMMENT ON COLUMN organizations.created_by IS 'User who created this organization; cleared if the user is deleted.';
COMMENT ON COLUMN organizations.updated_by IS 'User who last updated this organization; cleared if the user is deleted.';

CREATE TABLE IF NOT EXISTS organization_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'viewer' CHECK (role IN ('owner','admin','project_manager','structural_engineer','bridge_engineer','steel_engineer','concrete_engineer','drafter','reviewer','viewer')),
    membership_status TEXT NOT NULL DEFAULT 'active' CHECK (membership_status IN ('active','invited','suspended','inactive')),
    joined_at TIMESTAMPTZ,
    invited_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, user_id)
);

COMMENT ON TABLE organization_members IS 'Membership linking users to organizations with a role; one row per (organization, user).';
COMMENT ON COLUMN organization_members.role IS 'Organization-level role granting baseline permissions.';
COMMENT ON COLUMN organization_members.membership_status IS 'Membership state: active, invited, suspended, inactive.';
COMMENT ON COLUMN organization_members.joined_at IS 'Timestamp the user accepted membership / joined the organization.';
COMMENT ON COLUMN organization_members.invited_by IS 'User who invited this member; cleared if the inviter is deleted.';

-- ############################################################################  [11_units_standards]
-- 11_units_standards.sql
-- Global reference catalogs: unit_definitions, engineering_standards.

CREATE TABLE IF NOT EXISTS unit_definitions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    symbol TEXT,
    quantity_type TEXT NOT NULL DEFAULT 'dimensionless',
    measurement_system TEXT NOT NULL DEFAULT 'SI',
    conversion_factor_to_si DOUBLE PRECISION,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE unit_definitions IS 'Global catalog of measurement units (length, force, stress, etc.) used across modules and parameter definitions.';
COMMENT ON COLUMN unit_definitions.code IS 'Unique machine code identifying the unit (e.g. mm, kN, MPa).';
COMMENT ON COLUMN unit_definitions.symbol IS 'Display symbol for the unit (e.g. mm, kN, MPa).';
COMMENT ON COLUMN unit_definitions.quantity_type IS 'Physical quantity this unit measures (e.g. length, force, stress, dimensionless).';
COMMENT ON COLUMN unit_definitions.measurement_system IS 'Measurement system the unit belongs to (e.g. SI, metric, imperial).';
COMMENT ON COLUMN unit_definitions.conversion_factor_to_si IS 'Multiplicative factor to convert a value in this unit to its SI base unit.';

CREATE TABLE IF NOT EXISTS engineering_standards (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    publisher TEXT,
    edition TEXT,
    year INTEGER,
    discipline TEXT,
    country_code TEXT,
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE engineering_standards IS 'Global catalog of engineering codes and standards (e.g. SNI, AASHTO, AISC) referenced by projects and load combinations.';
COMMENT ON COLUMN engineering_standards.code IS 'Unique machine code identifying the standard (e.g. SNI-1729-2020).';
COMMENT ON COLUMN engineering_standards.publisher IS 'Organization that publishes the standard (e.g. BSN, AASHTO, AISC).';
COMMENT ON COLUMN engineering_standards.edition IS 'Edition or revision label of the standard.';
COMMENT ON COLUMN engineering_standards.year IS 'Publication year of the standard edition.';
COMMENT ON COLUMN engineering_standards.discipline IS 'Engineering discipline the standard applies to (e.g. steel, concrete, bridge).';
COMMENT ON COLUMN engineering_standards.country_code IS 'ISO country code the standard originates from (e.g. ID, US).';

-- ############################################################################  [12_materials_sections]
CREATE TABLE IF NOT EXISTS material_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE material_categories IS 'Catalog of material categories (e.g. steel, concrete, prestressing, timber) grouping individual materials.';
COMMENT ON COLUMN material_categories.code IS 'Unique stable code used for seeding and cross-references.';
COMMENT ON COLUMN material_categories.is_active IS 'Whether this category is selectable in the application.';

CREATE TABLE IF NOT EXISTS materials (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
    category_id UUID NOT NULL REFERENCES material_categories(id) ON DELETE RESTRICT,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    grade TEXT,
    elastic_modulus DOUBLE PRECISION CHECK (elastic_modulus IS NULL OR elastic_modulus > 0),
    poisson_ratio DOUBLE PRECISION,
    density DOUBLE PRECISION,
    thermal_expansion_coefficient DOUBLE PRECISION,
    yield_strength DOUBLE PRECISION CHECK (yield_strength IS NULL OR yield_strength >= 0),
    ultimate_strength DOUBLE PRECISION CHECK (ultimate_strength IS NULL OR ultimate_strength >= 0),
    compressive_strength DOUBLE PRECISION CHECK (compressive_strength IS NULL OR compressive_strength >= 0),
    tensile_strength DOUBLE PRECISION CHECK (tensile_strength IS NULL OR tensile_strength >= 0),
    properties JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_system BOOLEAN NOT NULL DEFAULT false,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE NULLS NOT DISTINCT (organization_id, code)
);
COMMENT ON TABLE materials IS 'Material definitions (system catalog when organization_id is NULL, organization-scoped otherwise) with mechanical properties used by sections and elements.';
COMMENT ON COLUMN materials.organization_id IS 'Owning organization; NULL marks a shared system catalog material.';
COMMENT ON COLUMN materials.category_id IS 'Material category lookup reference.';
COMMENT ON COLUMN materials.code IS 'Material code unique within an organization (system rows dedupe via NULLS NOT DISTINCT).';
COMMENT ON COLUMN materials.elastic_modulus IS 'Modulus of elasticity (E), force per unit area; must be positive when provided.';
COMMENT ON COLUMN materials.poisson_ratio IS 'Poisson ratio (dimensionless).';
COMMENT ON COLUMN materials.density IS 'Mass density of the material.';
COMMENT ON COLUMN materials.thermal_expansion_coefficient IS 'Coefficient of thermal expansion per degree.';
COMMENT ON COLUMN materials.yield_strength IS 'Yield strength (fy); non-negative when provided.';
COMMENT ON COLUMN materials.ultimate_strength IS 'Ultimate strength (fu); non-negative when provided.';
COMMENT ON COLUMN materials.compressive_strength IS 'Compressive strength (fc prime for concrete); non-negative when provided.';
COMMENT ON COLUMN materials.tensile_strength IS 'Tensile strength; non-negative when provided.';
COMMENT ON COLUMN materials.properties IS 'Additional material properties as flexible JSON.';
COMMENT ON COLUMN materials.is_system IS 'Whether this is a built-in system material that organizations may not modify.';

CREATE TABLE IF NOT EXISTS section_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE section_categories IS 'Catalog of section profile categories (e.g. I-shape, hollow, channel, custom) grouping section profiles.';
COMMENT ON COLUMN section_categories.code IS 'Unique stable code used for seeding and cross-references.';
COMMENT ON COLUMN section_categories.is_active IS 'Whether this category is selectable in the application.';

CREATE TABLE IF NOT EXISTS section_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
    category_id UUID NOT NULL REFERENCES section_categories(id) ON DELETE RESTRICT,
    material_id UUID REFERENCES materials(id) ON DELETE SET NULL,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    area DOUBLE PRECISION CHECK (area IS NULL OR area > 0),
    depth DOUBLE PRECISION CHECK (depth IS NULL OR depth >= 0),
    width DOUBLE PRECISION CHECK (width IS NULL OR width >= 0),
    web_thickness DOUBLE PRECISION CHECK (web_thickness IS NULL OR web_thickness >= 0),
    flange_thickness DOUBLE PRECISION CHECK (flange_thickness IS NULL OR flange_thickness >= 0),
    moment_inertia_x DOUBLE PRECISION,
    moment_inertia_y DOUBLE PRECISION,
    torsional_constant DOUBLE PRECISION,
    section_modulus_x DOUBLE PRECISION,
    section_modulus_y DOUBLE PRECISION,
    radius_gyration_x DOUBLE PRECISION,
    radius_gyration_y DOUBLE PRECISION,
    effective_area DOUBLE PRECISION CHECK (effective_area IS NULL OR effective_area > 0),
    geometry_definition JSONB,
    properties JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_system BOOLEAN NOT NULL DEFAULT false,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE NULLS NOT DISTINCT (organization_id, code)
);
COMMENT ON TABLE section_profiles IS 'Cross-section profile definitions (system catalog when organization_id is NULL, organization-scoped otherwise) with geometric and section properties used by structural elements.';
COMMENT ON COLUMN section_profiles.organization_id IS 'Owning organization; NULL marks a shared system catalog profile.';
COMMENT ON COLUMN section_profiles.category_id IS 'Section category lookup reference.';
COMMENT ON COLUMN section_profiles.material_id IS 'Optional default material associated with this section profile.';
COMMENT ON COLUMN section_profiles.code IS 'Section code unique within an organization (system rows dedupe via NULLS NOT DISTINCT).';
COMMENT ON COLUMN section_profiles.area IS 'Gross cross-sectional area; must be positive when provided.';
COMMENT ON COLUMN section_profiles.depth IS 'Overall section depth.';
COMMENT ON COLUMN section_profiles.width IS 'Overall section width.';
COMMENT ON COLUMN section_profiles.web_thickness IS 'Web plate thickness.';
COMMENT ON COLUMN section_profiles.flange_thickness IS 'Flange plate thickness.';
COMMENT ON COLUMN section_profiles.moment_inertia_x IS 'Second moment of area about the local x (strong) axis.';
COMMENT ON COLUMN section_profiles.moment_inertia_y IS 'Second moment of area about the local y (weak) axis.';
COMMENT ON COLUMN section_profiles.torsional_constant IS 'Torsional constant (J) of the section.';
COMMENT ON COLUMN section_profiles.section_modulus_x IS 'Elastic section modulus about the local x axis.';
COMMENT ON COLUMN section_profiles.section_modulus_y IS 'Elastic section modulus about the local y axis.';
COMMENT ON COLUMN section_profiles.radius_gyration_x IS 'Radius of gyration about the local x axis.';
COMMENT ON COLUMN section_profiles.radius_gyration_y IS 'Radius of gyration about the local y axis.';
COMMENT ON COLUMN section_profiles.effective_area IS 'Effective cross-sectional area (e.g. shear or reduced area); must be positive when provided.';
COMMENT ON COLUMN section_profiles.geometry_definition IS 'Parametric or polygon geometry definition as flexible JSON.';
COMMENT ON COLUMN section_profiles.properties IS 'Additional section properties as flexible JSON.';
COMMENT ON COLUMN section_profiles.is_system IS 'Whether this is a built-in system profile that organizations may not modify.';

-- ############################################################################  [13_module_catalog]
CREATE TABLE IF NOT EXISTS module_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT,
    display_order INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE module_categories IS 'Top-level groupings for engineering calculation modules (e.g. structural analysis, bridge, components).';
COMMENT ON COLUMN module_categories.code IS 'Stable machine-readable category code; unique and used for idempotent seeding.';
COMMENT ON COLUMN module_categories.display_order IS 'Ascending sort order for presenting categories in the UI.';

CREATE TABLE IF NOT EXISTS engineering_modules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category_id UUID NOT NULL REFERENCES module_categories(id) ON DELETE RESTRICT,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    short_name TEXT,
    description TEXT,
    method_name TEXT,
    dimension TEXT CHECK (dimension IS NULL OR dimension IN ('2D','3D','section','general')),
    route_slug TEXT,
    launch_path TEXT,
    icon_name TEXT,
    display_order INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT true,
    is_public BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE engineering_modules IS 'Catalog of engineering calculation modules available in the platform.';
COMMENT ON COLUMN engineering_modules.category_id IS 'Lookup FK to the owning module category (RESTRICT: categories with modules cannot be deleted).';
COMMENT ON COLUMN engineering_modules.code IS 'Stable machine-readable module code; unique and used for idempotent seeding.';
COMMENT ON COLUMN engineering_modules.method_name IS 'Underlying engineering/analysis method implemented by the module.';
COMMENT ON COLUMN engineering_modules.dimension IS 'Spatial dimensionality or scope of the module: 2D, 3D, section, or general.';
COMMENT ON COLUMN engineering_modules.route_slug IS 'URL slug used to route to the module in the frontend.';
COMMENT ON COLUMN engineering_modules.launch_path IS 'Application path used to launch the module UI.';
COMMENT ON COLUMN engineering_modules.display_order IS 'Ascending sort order for presenting modules in the UI.';
COMMENT ON COLUMN engineering_modules.is_public IS 'When true, anonymous (web_anon) users may discover this module if also active.';

CREATE TABLE IF NOT EXISTS module_capabilities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE module_capabilities IS 'Reusable capability tags that can be associated with engineering modules.';
COMMENT ON COLUMN module_capabilities.code IS 'Stable machine-readable capability code; unique and used for idempotent seeding.';

CREATE TABLE IF NOT EXISTS engineering_module_capabilities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    engineering_module_id UUID NOT NULL REFERENCES engineering_modules(id) ON DELETE CASCADE,
    capability_id UUID NOT NULL REFERENCES module_capabilities(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (engineering_module_id, capability_id)
);
COMMENT ON TABLE engineering_module_capabilities IS 'Many-to-many junction associating engineering modules with capabilities.';
COMMENT ON COLUMN engineering_module_capabilities.engineering_module_id IS 'FK to the owning engineering module (CASCADE on module deletion).';
COMMENT ON COLUMN engineering_module_capabilities.capability_id IS 'FK to the associated capability (CASCADE on capability deletion).';

CREATE TABLE IF NOT EXISTS module_versions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    engineering_module_id UUID NOT NULL REFERENCES engineering_modules(id) ON DELETE CASCADE,
    version_number TEXT NOT NULL,
    version_label TEXT,
    parameter_schema JSONB NOT NULL DEFAULT '{}'::jsonb,
    validation_schema JSONB NOT NULL DEFAULT '{}'::jsonb,
    result_schema JSONB NOT NULL DEFAULT '{}'::jsonb,
    release_notes TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','deprecated')),
    published_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (engineering_module_id, version_number)
);
COMMENT ON TABLE module_versions IS 'Versioned definitions of an engineering module, including parameter/validation/result schemas.';
COMMENT ON COLUMN module_versions.engineering_module_id IS 'FK to the owning engineering module (CASCADE on module deletion).';
COMMENT ON COLUMN module_versions.version_number IS 'Module version identifier (TEXT), unique per engineering module.';
COMMENT ON COLUMN module_versions.parameter_schema IS 'JSON schema describing accepted input parameters for this module version.';
COMMENT ON COLUMN module_versions.validation_schema IS 'JSON schema describing validation rules applied to inputs for this module version.';
COMMENT ON COLUMN module_versions.result_schema IS 'JSON schema describing the structure of results produced by this module version.';

CREATE TABLE IF NOT EXISTS module_parameter_definitions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    module_version_id UUID NOT NULL REFERENCES module_versions(id) ON DELETE CASCADE,
    parameter_key TEXT NOT NULL,
    label TEXT,
    parameter_group TEXT,
    description TEXT,
    data_type TEXT NOT NULL DEFAULT 'number' CHECK (data_type IN ('number','integer','text','boolean','select','json','vector')),
    unit_id UUID REFERENCES unit_definitions(id) ON DELETE SET NULL,
    default_value JSONB,
    minimum_value DOUBLE PRECISION,
    maximum_value DOUBLE PRECISION,
    options JSONB,
    is_required BOOLEAN NOT NULL DEFAULT false,
    is_calculated BOOLEAN NOT NULL DEFAULT false,
    display_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (module_version_id, parameter_key)
);
COMMENT ON TABLE module_parameter_definitions IS 'Per-version definitions of the individual parameters accepted by an engineering module.';
COMMENT ON COLUMN module_parameter_definitions.module_version_id IS 'FK to the owning module version (CASCADE on version deletion).';
COMMENT ON COLUMN module_parameter_definitions.parameter_key IS 'Machine-readable key for the parameter, unique within the module version.';
COMMENT ON COLUMN module_parameter_definitions.data_type IS 'Data type of the parameter value: number, integer, text, boolean, select, json, or vector.';
COMMENT ON COLUMN module_parameter_definitions.unit_id IS 'Optional lookup FK to the unit of measure for this parameter (SET NULL if the unit is removed).';
COMMENT ON COLUMN module_parameter_definitions.default_value IS 'Default parameter value stored as JSONB to accommodate any data_type.';
COMMENT ON COLUMN module_parameter_definitions.minimum_value IS 'Optional inclusive lower bound for numeric parameters.';
COMMENT ON COLUMN module_parameter_definitions.maximum_value IS 'Optional inclusive upper bound for numeric parameters.';
COMMENT ON COLUMN module_parameter_definitions.options IS 'Allowed choices for select-type parameters, stored as a JSONB array.';
COMMENT ON COLUMN module_parameter_definitions.is_calculated IS 'When true, the parameter is derived/computed rather than user-supplied.';
COMMENT ON COLUMN module_parameter_definitions.display_order IS 'Ascending sort order for presenting parameters in the UI.';

-- ############################################################################  [14_projects]
CREATE TABLE IF NOT EXISTS projects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_code TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    project_type TEXT NOT NULL DEFAULT 'other' CHECK (project_type IN ('structural_analysis','bridge','reinforced_concrete','steel_component','warehouse','integrated_bim','other')),
    project_status TEXT NOT NULL DEFAULT 'active' CHECK (project_status IN ('planning','active','on_hold','completed','archived','cancelled')),
    client_name TEXT,
    project_manager_id UUID REFERENCES users(id) ON DELETE SET NULL,
    default_standard_id UUID REFERENCES engineering_standards(id) ON DELETE SET NULL,
    default_length_unit_id UUID REFERENCES unit_definitions(id) ON DELETE SET NULL,
    default_force_unit_id UUID REFERENCES unit_definitions(id) ON DELETE SET NULL,
    start_date DATE,
    target_end_date DATE,
    latitude DOUBLE PRECISION CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
    longitude DOUBLE PRECISION CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
    elevation DOUBLE PRECISION,
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ,
    created_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
    updated_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
    UNIQUE (organization_id, project_code)
);
COMMENT ON TABLE projects IS 'Engineering projects owned by an organization; top-level container for module instances, models, and analyses.';
COMMENT ON COLUMN projects.project_code IS 'Human-readable project identifier, unique per organization.';
COMMENT ON COLUMN projects.project_type IS 'Engineering discipline classification of the project.';
COMMENT ON COLUMN projects.project_status IS 'Lifecycle status of the project.';
COMMENT ON COLUMN projects.project_manager_id IS 'User acting as the project manager (actor reference).';
COMMENT ON COLUMN projects.default_standard_id IS 'Default engineering design standard applied to the project.';
COMMENT ON COLUMN projects.default_length_unit_id IS 'Default length unit for the project.';
COMMENT ON COLUMN projects.default_force_unit_id IS 'Default force unit for the project.';
COMMENT ON COLUMN projects.latitude IS 'Project site latitude in decimal degrees (WGS84), -90..90.';
COMMENT ON COLUMN projects.longitude IS 'Project site longitude in decimal degrees (WGS84), -180..180.';
COMMENT ON COLUMN projects.elevation IS 'Project site elevation above datum.';

CREATE TABLE IF NOT EXISTS project_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_role TEXT NOT NULL DEFAULT 'viewer' CHECK (project_role IN ('owner','admin','project_manager','structural_engineer','bridge_engineer','steel_engineer','concrete_engineer','drafter','reviewer','viewer')),
    can_edit BOOLEAN NOT NULL DEFAULT false,
    can_run_analysis BOOLEAN NOT NULL DEFAULT false,
    can_review BOOLEAN NOT NULL DEFAULT false,
    can_approve BOOLEAN NOT NULL DEFAULT false,
    can_export BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (project_id, user_id)
);
COMMENT ON TABLE project_members IS 'Membership and per-project permission grants linking users to projects.';
COMMENT ON COLUMN project_members.project_role IS 'Role of the user within the project.';
COMMENT ON COLUMN project_members.can_edit IS 'Whether the member may edit project models and data.';
COMMENT ON COLUMN project_members.can_run_analysis IS 'Whether the member may execute analysis runs.';
COMMENT ON COLUMN project_members.can_review IS 'Whether the member may review submitted revisions.';
COMMENT ON COLUMN project_members.can_approve IS 'Whether the member may approve revisions.';
COMMENT ON COLUMN project_members.can_export IS 'Whether the member may export reports and data.';

-- ############################################################################  [15_module_instances]
CREATE TABLE IF NOT EXISTS project_module_instances (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    engineering_module_id UUID NOT NULL REFERENCES engineering_modules(id) ON DELETE RESTRICT,
    module_version_id UUID REFERENCES module_versions(id) ON DELETE SET NULL,
    instance_code TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','modeling','ready_for_analysis','analyzing','analyzed','under_review','approved','archived')),
    current_revision_id UUID, -- FK added later (circular)
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ,
    created_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
    updated_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
    UNIQUE (project_id, instance_code)
);
COMMENT ON TABLE project_module_instances IS 'A concrete usage of an engineering module within a project (e.g. a specific bridge or frame analysis instance).';
COMMENT ON COLUMN project_module_instances.engineering_module_id IS 'Catalog module this instance is an application of.';
COMMENT ON COLUMN project_module_instances.module_version_id IS 'Pinned module version definition used by this instance; nullable.';
COMMENT ON COLUMN project_module_instances.instance_code IS 'Human-facing identifier for the instance, unique within the project.';
COMMENT ON COLUMN project_module_instances.status IS 'Lifecycle status of the module instance.';
COMMENT ON COLUMN project_module_instances.current_revision_id IS 'Pointer to the active revision; FK added later in 30_circular_fk.sql (circular dependency).';
COMMENT ON COLUMN project_module_instances.settings IS 'Instance-level configuration object.';

CREATE TABLE IF NOT EXISTS module_instance_revisions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    module_instance_id UUID NOT NULL REFERENCES project_module_instances(id) ON DELETE CASCADE,
    revision_number INTEGER NOT NULL CHECK (revision_number > 0),
    revision_code TEXT,
    revision_status TEXT NOT NULL DEFAULT 'draft' CHECK (revision_status IN ('draft','submitted','under_review','approved','rejected','superseded')),
    change_summary TEXT,
    parent_revision_id UUID REFERENCES module_instance_revisions(id) ON DELETE SET NULL,
    parameter_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
    submitted_at TIMESTAMPTZ,
    reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
    approved_at TIMESTAMPTZ,
    is_locked BOOLEAN NOT NULL DEFAULT false,
    updated_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (module_instance_id, revision_number),
    CHECK (approved_at IS NULL OR approved_at >= created_at)
);
COMMENT ON TABLE module_instance_revisions IS 'Versioned snapshot of a module instance capturing its parameter state and review/approval workflow.';
COMMENT ON COLUMN module_instance_revisions.revision_number IS 'Monotonically increasing revision counter within the instance (> 0).';
COMMENT ON COLUMN module_instance_revisions.revision_status IS 'Review/approval lifecycle status of this revision.';
COMMENT ON COLUMN module_instance_revisions.parent_revision_id IS 'Self-reference to the revision this one was derived from.';
COMMENT ON COLUMN module_instance_revisions.parameter_snapshot IS 'Frozen copy of all parameter values at the time of this revision.';
COMMENT ON COLUMN module_instance_revisions.is_locked IS 'When true the revision is immutable and cannot be edited.';

CREATE TABLE IF NOT EXISTS module_instance_parameters (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    module_instance_revision_id UUID NOT NULL REFERENCES module_instance_revisions(id) ON DELETE CASCADE,
    parameter_definition_id UUID REFERENCES module_parameter_definitions(id) ON DELETE SET NULL,
    parameter_key TEXT NOT NULL,
    numeric_value DOUBLE PRECISION,
    text_value TEXT,
    boolean_value BOOLEAN,
    json_value JSONB,
    unit_id UUID REFERENCES unit_definitions(id) ON DELETE SET NULL,
    source TEXT NOT NULL DEFAULT 'user',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (module_instance_revision_id, parameter_key)
);
COMMENT ON TABLE module_instance_parameters IS 'Individual typed parameter values belonging to a module instance revision.';
COMMENT ON COLUMN module_instance_parameters.parameter_definition_id IS 'Catalog parameter definition this value corresponds to; nullable for ad-hoc parameters.';
COMMENT ON COLUMN module_instance_parameters.parameter_key IS 'Stable key identifying the parameter, unique within the revision.';
COMMENT ON COLUMN module_instance_parameters.numeric_value IS 'Value when the parameter is numeric.';
COMMENT ON COLUMN module_instance_parameters.unit_id IS 'Unit of measure associated with the numeric value.';
COMMENT ON COLUMN module_instance_parameters.source IS 'Origin of the value (e.g. user, default, calculated).';

-- ############################################################################  [16_structural_model]
CREATE TABLE IF NOT EXISTS structural_models (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    module_instance_revision_id UUID NOT NULL REFERENCES module_instance_revisions(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    model_dimension TEXT NOT NULL DEFAULT '2D' CHECK (model_dimension IN ('2D','3D')),
    analysis_method TEXT NOT NULL DEFAULT 'matrix_method' CHECK (analysis_method IN ('matrix_method','finite_element_method','flexibility_method','bridge_analysis','component_design','custom')),
    coordinate_system TEXT NOT NULL DEFAULT 'global',
    global_axis TEXT,
    solver_name TEXT,
    solver_version TEXT,
    tolerance DOUBLE PRECISION,
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
    updated_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL
);
COMMENT ON TABLE structural_models IS 'Root structural analysis model belonging to a project and a specific module instance revision; defines dimensionality, analysis method and solver configuration.';
COMMENT ON COLUMN structural_models.model_dimension IS 'Spatial dimensionality of the model: 2D or 3D.';
COMMENT ON COLUMN structural_models.analysis_method IS 'Numerical analysis method used to solve the model.';
COMMENT ON COLUMN structural_models.coordinate_system IS 'Reference coordinate system identifier for the model geometry.';
COMMENT ON COLUMN structural_models.global_axis IS 'Orientation convention of the global axes (e.g. which axis is vertical).';
COMMENT ON COLUMN structural_models.tolerance IS 'Numerical convergence/geometric tolerance used by the solver.';

CREATE TABLE IF NOT EXISTS structural_nodes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    structural_model_id UUID NOT NULL REFERENCES structural_models(id) ON DELETE CASCADE,
    node_number INTEGER NOT NULL,
    node_code TEXT,
    x DOUBLE PRECISION NOT NULL DEFAULT 0,
    y DOUBLE PRECISION NOT NULL DEFAULT 0,
    z DOUBLE PRECISION NOT NULL DEFAULT 0,
    mass_x DOUBLE PRECISION,
    mass_y DOUBLE PRECISION,
    mass_z DOUBLE PRECISION,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (structural_model_id, node_number)
);
COMMENT ON TABLE structural_nodes IS 'Geometric nodes (joints) of a structural model with their global coordinates and lumped masses.';
COMMENT ON COLUMN structural_nodes.node_number IS 'Engineering node number, unique within the parent structural model.';
COMMENT ON COLUMN structural_nodes.x IS 'Global X coordinate of the node.';
COMMENT ON COLUMN structural_nodes.y IS 'Global Y coordinate of the node.';
COMMENT ON COLUMN structural_nodes.z IS 'Global Z coordinate of the node.';
COMMENT ON COLUMN structural_nodes.mass_x IS 'Lumped translational mass assigned at the node in the X direction.';
COMMENT ON COLUMN structural_nodes.mass_y IS 'Lumped translational mass assigned at the node in the Y direction.';
COMMENT ON COLUMN structural_nodes.mass_z IS 'Lumped translational mass assigned at the node in the Z direction.';

CREATE TABLE IF NOT EXISTS structural_elements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    structural_model_id UUID NOT NULL REFERENCES structural_models(id) ON DELETE CASCADE,
    element_number INTEGER NOT NULL,
    element_code TEXT,
    element_type TEXT NOT NULL DEFAULT 'frame' CHECK (element_type IN ('frame','beam','column','truss','brace','cable','shell','plate','spring','link','rigid_link','other')),
    start_node_id UUID NOT NULL REFERENCES structural_nodes(id) ON DELETE RESTRICT,
    end_node_id UUID REFERENCES structural_nodes(id) ON DELETE RESTRICT,
    material_id UUID REFERENCES materials(id) ON DELETE SET NULL,
    section_profile_id UUID REFERENCES section_profiles(id) ON DELETE SET NULL,
    area_override DOUBLE PRECISION,
    local_axis_rotation DOUBLE PRECISION,
    length DOUBLE PRECISION CHECK (length IS NULL OR length >= 0),
    thickness DOUBLE PRECISION CHECK (thickness IS NULL OR thickness >= 0),
    initial_strain DOUBLE PRECISION,
    tension_only BOOLEAN NOT NULL DEFAULT false,
    compression_only BOOLEAN NOT NULL DEFAULT false,
    is_active BOOLEAN NOT NULL DEFAULT true,
    properties JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (structural_model_id, element_number),
    CHECK (end_node_id IS NULL OR start_node_id <> end_node_id)
);
COMMENT ON TABLE structural_elements IS 'Structural members (frame/truss/shell/spring etc.) connecting nodes within a model, with optional material and section assignments.';
COMMENT ON COLUMN structural_elements.element_number IS 'Engineering element number, unique within the parent structural model.';
COMMENT ON COLUMN structural_elements.element_type IS 'Structural element type classification.';
COMMENT ON COLUMN structural_elements.start_node_id IS 'Connectivity start (i) node of the element.';
COMMENT ON COLUMN structural_elements.end_node_id IS 'Connectivity end (j) node of the element; NULL for single-node elements such as springs.';
COMMENT ON COLUMN structural_elements.area_override IS 'Cross-sectional area overriding the assigned section profile area, when set.';
COMMENT ON COLUMN structural_elements.local_axis_rotation IS 'Rotation angle of the element local axes about its longitudinal axis.';
COMMENT ON COLUMN structural_elements.length IS 'Element length; if NULL it is derived from node coordinates.';
COMMENT ON COLUMN structural_elements.thickness IS 'Element thickness for area-type elements (shell/plate).';
COMMENT ON COLUMN structural_elements.initial_strain IS 'Initial (pre-strain) imposed on the element prior to loading.';
COMMENT ON COLUMN structural_elements.tension_only IS 'When true the element carries axial tension only (e.g. cable/brace).';
COMMENT ON COLUMN structural_elements.compression_only IS 'When true the element carries axial compression only.';

CREATE TABLE IF NOT EXISTS structural_element_nodes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    structural_element_id UUID NOT NULL REFERENCES structural_elements(id) ON DELETE CASCADE,
    structural_node_id UUID NOT NULL REFERENCES structural_nodes(id) ON DELETE CASCADE,
    node_order INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (structural_element_id, node_order)
);
COMMENT ON TABLE structural_element_nodes IS 'Ordered connectivity table mapping multi-node structural elements to their constituent nodes.';
COMMENT ON COLUMN structural_element_nodes.node_order IS 'Ordinal position of the node in the element connectivity list, unique within the element.';

CREATE TABLE IF NOT EXISTS supports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    structural_model_id UUID NOT NULL REFERENCES structural_models(id) ON DELETE CASCADE,
    structural_node_id UUID NOT NULL REFERENCES structural_nodes(id) ON DELETE CASCADE,
    support_type TEXT NOT NULL DEFAULT 'custom' CHECK (support_type IN ('fixed','pinned','roller','spring','free','custom')),
    restrain_ux BOOLEAN NOT NULL DEFAULT false,
    restrain_uy BOOLEAN NOT NULL DEFAULT false,
    restrain_uz BOOLEAN NOT NULL DEFAULT false,
    restrain_rx BOOLEAN NOT NULL DEFAULT false,
    restrain_ry BOOLEAN NOT NULL DEFAULT false,
    restrain_rz BOOLEAN NOT NULL DEFAULT false,
    stiffness_ux DOUBLE PRECISION,
    stiffness_uy DOUBLE PRECISION,
    stiffness_uz DOUBLE PRECISION,
    stiffness_rx DOUBLE PRECISION,
    stiffness_ry DOUBLE PRECISION,
    stiffness_rz DOUBLE PRECISION,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (structural_model_id, structural_node_id)
);
COMMENT ON TABLE supports IS 'Boundary conditions applied at structural nodes, defining restrained degrees of freedom and optional spring stiffnesses.';
COMMENT ON COLUMN supports.support_type IS 'Predefined support condition type, or custom for explicit restraint/stiffness definition.';
COMMENT ON COLUMN supports.restrain_ux IS 'When true the translational X degree of freedom is restrained.';
COMMENT ON COLUMN supports.restrain_uy IS 'When true the translational Y degree of freedom is restrained.';
COMMENT ON COLUMN supports.restrain_uz IS 'When true the translational Z degree of freedom is restrained.';
COMMENT ON COLUMN supports.restrain_rx IS 'When true the rotational X degree of freedom is restrained.';
COMMENT ON COLUMN supports.restrain_ry IS 'When true the rotational Y degree of freedom is restrained.';
COMMENT ON COLUMN supports.restrain_rz IS 'When true the rotational Z degree of freedom is restrained.';
COMMENT ON COLUMN supports.stiffness_ux IS 'Spring stiffness for the translational X degree of freedom (spring supports).';
COMMENT ON COLUMN supports.stiffness_uy IS 'Spring stiffness for the translational Y degree of freedom (spring supports).';
COMMENT ON COLUMN supports.stiffness_uz IS 'Spring stiffness for the translational Z degree of freedom (spring supports).';
COMMENT ON COLUMN supports.stiffness_rx IS 'Spring stiffness for the rotational X degree of freedom (spring supports).';
COMMENT ON COLUMN supports.stiffness_ry IS 'Spring stiffness for the rotational Y degree of freedom (spring supports).';
COMMENT ON COLUMN supports.stiffness_rz IS 'Spring stiffness for the rotational Z degree of freedom (spring supports).';

CREATE TABLE IF NOT EXISTS element_releases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    structural_element_id UUID NOT NULL REFERENCES structural_elements(id) ON DELETE CASCADE,
    end_position TEXT NOT NULL CHECK (end_position IN ('start','end')),
    release_ux BOOLEAN NOT NULL DEFAULT false,
    release_uy BOOLEAN NOT NULL DEFAULT false,
    release_uz BOOLEAN NOT NULL DEFAULT false,
    release_rx BOOLEAN NOT NULL DEFAULT false,
    release_ry BOOLEAN NOT NULL DEFAULT false,
    release_rz BOOLEAN NOT NULL DEFAULT false,
    stiffness_ux DOUBLE PRECISION,
    stiffness_uy DOUBLE PRECISION,
    stiffness_uz DOUBLE PRECISION,
    stiffness_rx DOUBLE PRECISION,
    stiffness_ry DOUBLE PRECISION,
    stiffness_rz DOUBLE PRECISION,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (structural_element_id, end_position)
);
COMMENT ON TABLE element_releases IS 'Member end releases (partial fixity) describing freed degrees of freedom and optional partial spring stiffnesses at an element end.';
COMMENT ON COLUMN element_releases.end_position IS 'Element end at which the release applies: start (i) or end (j).';
COMMENT ON COLUMN element_releases.release_ux IS 'When true the translational X degree of freedom is released at this end.';
COMMENT ON COLUMN element_releases.release_uy IS 'When true the translational Y degree of freedom is released at this end.';
COMMENT ON COLUMN element_releases.release_uz IS 'When true the translational Z degree of freedom is released at this end.';
COMMENT ON COLUMN element_releases.release_rx IS 'When true the rotational X degree of freedom is released at this end.';
COMMENT ON COLUMN element_releases.release_ry IS 'When true the rotational Y degree of freedom is released at this end.';
COMMENT ON COLUMN element_releases.release_rz IS 'When true the rotational Z degree of freedom is released at this end.';
COMMENT ON COLUMN element_releases.stiffness_ux IS 'Partial spring stiffness for the translational X degree of freedom at this end.';
COMMENT ON COLUMN element_releases.stiffness_uy IS 'Partial spring stiffness for the translational Y degree of freedom at this end.';
COMMENT ON COLUMN element_releases.stiffness_uz IS 'Partial spring stiffness for the translational Z degree of freedom at this end.';
COMMENT ON COLUMN element_releases.stiffness_rx IS 'Partial spring stiffness for the rotational X degree of freedom at this end.';
COMMENT ON COLUMN element_releases.stiffness_ry IS 'Partial spring stiffness for the rotational Y degree of freedom at this end.';
COMMENT ON COLUMN element_releases.stiffness_rz IS 'Partial spring stiffness for the rotational Z degree of freedom at this end.';

-- ############################################################################  [17_loads]
-- 17_loads.sql — load cases, load combinations, and applied loads

CREATE TABLE IF NOT EXISTS load_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  structural_model_id UUID NOT NULL REFERENCES structural_models(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  load_category TEXT NOT NULL DEFAULT 'dead' CHECK (load_category IN ('dead','superimposed_dead','live','roof_live','wind','earthquake','vehicle','lane','braking','temperature','prestress','construction','settlement','other')),
  analysis_type TEXT NOT NULL DEFAULT 'static' CHECK (analysis_type IN ('static','modal','response_spectrum','time_history','buckling','nonlinear_static')),
  self_weight_multiplier DOUBLE PRECISION NOT NULL DEFAULT 0,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (structural_model_id, code)
);
COMMENT ON TABLE load_cases IS 'Individual load cases defined on a structural model, grouped by load category and analysis type.';
COMMENT ON COLUMN load_cases.load_category IS 'Engineering load category (dead, live, wind, earthquake, vehicle, etc.) used for combination factoring.';
COMMENT ON COLUMN load_cases.analysis_type IS 'Analysis treatment for this load case (static, modal, response_spectrum, time_history, buckling, nonlinear_static).';
COMMENT ON COLUMN load_cases.self_weight_multiplier IS 'Multiplier applied to element self-weight contributed by this load case (0 disables self-weight).';

CREATE TABLE IF NOT EXISTS load_combinations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  structural_model_id UUID NOT NULL REFERENCES structural_models(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  combination_type TEXT NOT NULL DEFAULT 'linear_add' CHECK (combination_type IN ('linear_add','envelope','absolute_add','srss','range')),
  limit_state TEXT NOT NULL DEFAULT 'ultimate' CHECK (limit_state IN ('ultimate','service','strength','extreme','fatigue','construction')),
  engineering_standard_id UUID REFERENCES engineering_standards(id) ON DELETE SET NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (structural_model_id, code)
);
COMMENT ON TABLE load_combinations IS 'Load combinations composing factored load cases per a design standard and limit state.';
COMMENT ON COLUMN load_combinations.combination_type IS 'How constituent cases are combined (linear_add, envelope, absolute_add, srss, range).';
COMMENT ON COLUMN load_combinations.limit_state IS 'Design limit state targeted by this combination (ultimate, service, strength, extreme, fatigue, construction).';

CREATE TABLE IF NOT EXISTS load_combination_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  load_combination_id UUID NOT NULL REFERENCES load_combinations(id) ON DELETE CASCADE,
  load_case_id UUID NOT NULL REFERENCES load_cases(id) ON DELETE CASCADE,
  factor DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  operator TEXT NOT NULL DEFAULT 'add' CHECK (operator IN ('add','subtract','envelope')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE load_combination_items IS 'Membership rows linking load cases into a load combination with factor and combination operator.';
COMMENT ON COLUMN load_combination_items.factor IS 'Load factor applied to the referenced load case within this combination.';
COMMENT ON COLUMN load_combination_items.operator IS 'Operator applied when accumulating this case into the combination (add, subtract, envelope).';

CREATE TABLE IF NOT EXISTS nodal_loads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  load_case_id UUID NOT NULL REFERENCES load_cases(id) ON DELETE CASCADE,
  structural_node_id UUID NOT NULL REFERENCES structural_nodes(id) ON DELETE CASCADE,
  force_x DOUBLE PRECISION NOT NULL DEFAULT 0,
  force_y DOUBLE PRECISION NOT NULL DEFAULT 0,
  force_z DOUBLE PRECISION NOT NULL DEFAULT 0,
  moment_x DOUBLE PRECISION NOT NULL DEFAULT 0,
  moment_y DOUBLE PRECISION NOT NULL DEFAULT 0,
  moment_z DOUBLE PRECISION NOT NULL DEFAULT 0,
  coordinate_system TEXT NOT NULL DEFAULT 'global' CHECK (coordinate_system IN ('global','local')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE nodal_loads IS 'Concentrated forces and moments applied at structural nodes for a given load case.';
COMMENT ON COLUMN nodal_loads.force_x IS 'Applied force component along the X axis of the chosen coordinate system.';
COMMENT ON COLUMN nodal_loads.force_y IS 'Applied force component along the Y axis of the chosen coordinate system.';
COMMENT ON COLUMN nodal_loads.force_z IS 'Applied force component along the Z axis of the chosen coordinate system.';
COMMENT ON COLUMN nodal_loads.moment_x IS 'Applied moment about the X axis of the chosen coordinate system.';
COMMENT ON COLUMN nodal_loads.moment_y IS 'Applied moment about the Y axis of the chosen coordinate system.';
COMMENT ON COLUMN nodal_loads.moment_z IS 'Applied moment about the Z axis of the chosen coordinate system.';
COMMENT ON COLUMN nodal_loads.coordinate_system IS 'Reference frame for the force/moment components (global or local).';

CREATE TABLE IF NOT EXISTS element_loads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  load_case_id UUID NOT NULL REFERENCES load_cases(id) ON DELETE CASCADE,
  structural_element_id UUID NOT NULL REFERENCES structural_elements(id) ON DELETE CASCADE,
  load_type TEXT NOT NULL DEFAULT 'uniform' CHECK (load_type IN ('point','uniform','trapezoidal','moment','temperature','prestress','strain')),
  direction TEXT NOT NULL DEFAULT 'global_y',
  start_position DOUBLE PRECISION NOT NULL DEFAULT 0,
  end_position DOUBLE PRECISION,
  start_value DOUBLE PRECISION,
  end_value DOUBLE PRECISION,
  coordinate_system TEXT NOT NULL DEFAULT 'global' CHECK (coordinate_system IN ('global','local','projected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE element_loads IS 'Distributed, point, moment, thermal, prestress, and strain loads applied to structural elements.';
COMMENT ON COLUMN element_loads.load_type IS 'Type of element load (point, uniform, trapezoidal, moment, temperature, prestress, strain).';
COMMENT ON COLUMN element_loads.direction IS 'Direction/axis along which the load acts (e.g. global_y, local_z).';
COMMENT ON COLUMN element_loads.start_position IS 'Position along the element where the load begins, measured from the start node.';
COMMENT ON COLUMN element_loads.end_position IS 'Position along the element where the load ends (for distributed loads); NULL for point loads.';
COMMENT ON COLUMN element_loads.start_value IS 'Load magnitude at the start position.';
COMMENT ON COLUMN element_loads.end_value IS 'Load magnitude at the end position (for trapezoidal/variable loads).';
COMMENT ON COLUMN element_loads.coordinate_system IS 'Reference frame for the load direction and magnitude (global, local, projected).';

-- ############################################################################  [18_analysis]
CREATE TABLE IF NOT EXISTS analysis_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    structural_model_id UUID NOT NULL REFERENCES structural_models(id) ON DELETE CASCADE,
    module_instance_revision_id UUID REFERENCES module_instance_revisions(id) ON DELETE SET NULL,
    run_number INTEGER NOT NULL CHECK (run_number > 0),
    run_name TEXT,
    analysis_method TEXT,
    solver_name TEXT,
    solver_version TEXT,
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','preparing','running','completed','completed_with_warnings','failed','cancelled')),
    progress_percentage DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (progress_percentage BETWEEN 0 AND 100),
    requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    input_hash TEXT,
    solver_settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    summary JSONB NOT NULL DEFAULT '{}'::jsonb,
    warning_count INTEGER NOT NULL DEFAULT 0,
    error_count INTEGER NOT NULL DEFAULT 0,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (structural_model_id, run_number),
    CHECK (completed_at IS NULL OR started_at IS NULL OR completed_at >= started_at)
);
COMMENT ON TABLE analysis_runs IS 'A single execution of the structural solver against a model, tracking status, progress, solver provenance and result summary.';
COMMENT ON COLUMN analysis_runs.run_number IS 'Sequential run number within a structural model (must be > 0).';
COMMENT ON COLUMN analysis_runs.analysis_method IS 'Solver method actually used for this run (e.g. matrix_method, finite_element_method).';
COMMENT ON COLUMN analysis_runs.progress_percentage IS 'Run completion progress, 0-100.';
COMMENT ON COLUMN analysis_runs.input_hash IS 'Hash of the resolved analysis input, used to detect identical re-runs.';
COMMENT ON COLUMN analysis_runs.solver_settings IS 'Solver configuration/options used for this run.';
COMMENT ON COLUMN analysis_runs.summary IS 'Aggregated result summary (peak demands, max displacement, governing cases, etc.).';
COMMENT ON COLUMN analysis_runs.warning_count IS 'Number of warning-severity messages produced by the run.';
COMMENT ON COLUMN analysis_runs.error_count IS 'Number of error-severity messages produced by the run.';

CREATE TABLE IF NOT EXISTS analysis_run_cases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    analysis_run_id UUID NOT NULL REFERENCES analysis_runs(id) ON DELETE CASCADE,
    load_case_id UUID REFERENCES load_cases(id) ON DELETE SET NULL,
    load_combination_id UUID REFERENCES load_combinations(id) ON DELETE SET NULL,
    case_name TEXT,
    case_type TEXT NOT NULL DEFAULT 'load_case' CHECK (case_type IN ('load_case','load_combination','modal','envelope')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','completed','failed','skipped')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE analysis_run_cases IS 'One analyzed load case or load combination within an analysis run; results tables hang off these rows.';
COMMENT ON COLUMN analysis_run_cases.case_type IS 'Whether this case is a single load case, a load combination, a modal case, or an envelope.';
COMMENT ON COLUMN analysis_run_cases.status IS 'Per-case solve status within the run.';

CREATE TABLE IF NOT EXISTS calculation_steps (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    analysis_run_id UUID NOT NULL REFERENCES analysis_runs(id) ON DELETE CASCADE,
    analysis_run_case_id UUID REFERENCES analysis_run_cases(id) ON DELETE CASCADE,
    parent_step_id UUID REFERENCES calculation_steps(id) ON DELETE CASCADE,
    sequence_number INTEGER NOT NULL,
    step_code TEXT,
    title TEXT,
    description TEXT,
    calculation_method TEXT,
    formula_latex TEXT,
    input_values JSONB NOT NULL DEFAULT '{}'::jsonb,
    output_values JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_success BOOLEAN NOT NULL DEFAULT true,
    warning_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE calculation_steps IS 'Hierarchical, human-readable record of the engineering calculation steps performed during an analysis run (formulas, inputs, outputs).';
COMMENT ON COLUMN calculation_steps.parent_step_id IS 'Self-reference to a parent step, enabling nested calculation trees.';
COMMENT ON COLUMN calculation_steps.sequence_number IS 'Ordering of this step among its siblings.';
COMMENT ON COLUMN calculation_steps.formula_latex IS 'LaTeX representation of the formula evaluated in this step.';
COMMENT ON COLUMN calculation_steps.input_values IS 'Named input quantities consumed by this calculation step.';
COMMENT ON COLUMN calculation_steps.output_values IS 'Named output quantities produced by this calculation step.';
COMMENT ON COLUMN calculation_steps.is_success IS 'Whether this calculation step completed successfully.';

CREATE TABLE IF NOT EXISTS analysis_matrices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    analysis_run_id UUID NOT NULL REFERENCES analysis_runs(id) ON DELETE CASCADE,
    analysis_run_case_id UUID REFERENCES analysis_run_cases(id) ON DELETE CASCADE,
    calculation_step_id UUID REFERENCES calculation_steps(id) ON DELETE SET NULL,
    structural_element_id UUID REFERENCES structural_elements(id) ON DELETE CASCADE,
    matrix_type TEXT NOT NULL CHECK (matrix_type IN ('local_stiffness','transformation','transformed_stiffness','global_stiffness','reduced_stiffness','flexibility','compatibility','mass','load_vector','displacement_vector','reaction_vector','member_force_vector','redundant_force_vector','custom')),
    matrix_name TEXT,
    matrix_order INTEGER,
    row_count INTEGER NOT NULL CHECK (row_count > 0),
    column_count INTEGER NOT NULL CHECK (column_count > 0),
    row_labels JSONB,
    column_labels JSONB,
    matrix_values JSONB,
    unit_id UUID REFERENCES unit_definitions(id) ON DELETE SET NULL,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE analysis_matrices IS 'Stored matrices/vectors generated during matrix or flexibility analysis (stiffness, transformation, flexibility, load/displacement/reaction vectors, etc.).';
COMMENT ON COLUMN analysis_matrices.matrix_type IS 'Kind of matrix or vector stored (local/global stiffness, transformation, flexibility, compatibility, mass, or vectors).';
COMMENT ON COLUMN analysis_matrices.matrix_order IS 'Square order of the matrix when applicable.';
COMMENT ON COLUMN analysis_matrices.row_count IS 'Number of rows in the stored matrix (must be > 0).';
COMMENT ON COLUMN analysis_matrices.column_count IS 'Number of columns in the stored matrix (must be > 0).';
COMMENT ON COLUMN analysis_matrices.row_labels IS 'Ordered labels for the matrix rows (e.g. DOF identifiers).';
COMMENT ON COLUMN analysis_matrices.column_labels IS 'Ordered labels for the matrix columns (e.g. DOF identifiers).';
COMMENT ON COLUMN analysis_matrices.matrix_values IS 'The matrix entries themselves, stored as a JSON array of arrays.';

-- ############################################################################  [19_results_common]
-- 19_results_common.sql
-- Common analysis result tables shared across all analysis methods.

CREATE TABLE IF NOT EXISTS node_displacement_results (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    analysis_run_case_id UUID NOT NULL REFERENCES analysis_run_cases(id) ON DELETE CASCADE,
    structural_node_id UUID NOT NULL REFERENCES structural_nodes(id) ON DELETE CASCADE,
    step_number INTEGER NOT NULL DEFAULT 1,
    ux DOUBLE PRECISION,
    uy DOUBLE PRECISION,
    uz DOUBLE PRECISION,
    rx DOUBLE PRECISION,
    ry DOUBLE PRECISION,
    rz DOUBLE PRECISION,
    resultant_translation DOUBLE PRECISION,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE node_displacement_results IS 'Nodal displacement results (translations and rotations) per analysis run case and load step.';
COMMENT ON COLUMN node_displacement_results.step_number IS 'Analysis/load step index (1 for static, >1 for incremental/time-history steps).';
COMMENT ON COLUMN node_displacement_results.ux IS 'Translation along the global X axis.';
COMMENT ON COLUMN node_displacement_results.uy IS 'Translation along the global Y axis.';
COMMENT ON COLUMN node_displacement_results.uz IS 'Translation along the global Z axis.';
COMMENT ON COLUMN node_displacement_results.rx IS 'Rotation about the global X axis.';
COMMENT ON COLUMN node_displacement_results.ry IS 'Rotation about the global Y axis.';
COMMENT ON COLUMN node_displacement_results.rz IS 'Rotation about the global Z axis.';
COMMENT ON COLUMN node_displacement_results.resultant_translation IS 'Resultant translation magnitude sqrt(ux^2 + uy^2 + uz^2).';

CREATE TABLE IF NOT EXISTS node_reaction_results (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    analysis_run_case_id UUID NOT NULL REFERENCES analysis_run_cases(id) ON DELETE CASCADE,
    structural_node_id UUID NOT NULL REFERENCES structural_nodes(id) ON DELETE CASCADE,
    step_number INTEGER NOT NULL DEFAULT 1,
    reaction_x DOUBLE PRECISION,
    reaction_y DOUBLE PRECISION,
    reaction_z DOUBLE PRECISION,
    moment_x DOUBLE PRECISION,
    moment_y DOUBLE PRECISION,
    moment_z DOUBLE PRECISION,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE node_reaction_results IS 'Support reaction forces and moments at restrained nodes per analysis run case and load step.';
COMMENT ON COLUMN node_reaction_results.step_number IS 'Analysis/load step index (1 for static, >1 for incremental/time-history steps).';
COMMENT ON COLUMN node_reaction_results.reaction_x IS 'Reaction force along the global X axis.';
COMMENT ON COLUMN node_reaction_results.reaction_y IS 'Reaction force along the global Y axis.';
COMMENT ON COLUMN node_reaction_results.reaction_z IS 'Reaction force along the global Z axis.';
COMMENT ON COLUMN node_reaction_results.moment_x IS 'Reaction moment about the global X axis.';
COMMENT ON COLUMN node_reaction_results.moment_y IS 'Reaction moment about the global Y axis.';
COMMENT ON COLUMN node_reaction_results.moment_z IS 'Reaction moment about the global Z axis.';

CREATE TABLE IF NOT EXISTS element_force_results (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    analysis_run_case_id UUID NOT NULL REFERENCES analysis_run_cases(id) ON DELETE CASCADE,
    structural_element_id UUID NOT NULL REFERENCES structural_elements(id) ON DELETE CASCADE,
    station DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (station >= 0),
    step_number INTEGER NOT NULL DEFAULT 1,
    axial_force DOUBLE PRECISION,
    shear_y DOUBLE PRECISION,
    shear_z DOUBLE PRECISION,
    torsion DOUBLE PRECISION,
    moment_y DOUBLE PRECISION,
    moment_z DOUBLE PRECISION,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE element_force_results IS 'Internal member forces (axial, shear, torsion, bending) sampled along element stations per analysis run case.';
COMMENT ON COLUMN element_force_results.station IS 'Distance along the element local axis (from start node) where the force is sampled.';
COMMENT ON COLUMN element_force_results.step_number IS 'Analysis/load step index (1 for static, >1 for incremental/time-history steps).';
COMMENT ON COLUMN element_force_results.axial_force IS 'Internal axial force (tension positive) in the element local x direction.';
COMMENT ON COLUMN element_force_results.shear_y IS 'Internal shear force along the element local y axis.';
COMMENT ON COLUMN element_force_results.shear_z IS 'Internal shear force along the element local z axis.';
COMMENT ON COLUMN element_force_results.torsion IS 'Internal torsional moment about the element local x axis.';
COMMENT ON COLUMN element_force_results.moment_y IS 'Internal bending moment about the element local y axis.';
COMMENT ON COLUMN element_force_results.moment_z IS 'Internal bending moment about the element local z axis.';

CREATE TABLE IF NOT EXISTS element_stress_results (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    analysis_run_case_id UUID NOT NULL REFERENCES analysis_run_cases(id) ON DELETE CASCADE,
    structural_element_id UUID NOT NULL REFERENCES structural_elements(id) ON DELETE CASCADE,
    station DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (station >= 0),
    normal_stress DOUBLE PRECISION,
    shear_stress DOUBLE PRECISION,
    principal_stress_1 DOUBLE PRECISION,
    principal_stress_2 DOUBLE PRECISION,
    principal_stress_3 DOUBLE PRECISION,
    von_mises_stress DOUBLE PRECISION,
    strain DOUBLE PRECISION,
    utilization_ratio DOUBLE PRECISION CHECK (utilization_ratio IS NULL OR utilization_ratio >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE element_stress_results IS 'Element stress and strain results sampled along element stations per analysis run case.';
COMMENT ON COLUMN element_stress_results.station IS 'Distance along the element local axis (from start node) where the stress is sampled.';
COMMENT ON COLUMN element_stress_results.normal_stress IS 'Normal (axial/bending) stress at the station.';
COMMENT ON COLUMN element_stress_results.shear_stress IS 'Shear stress at the station.';
COMMENT ON COLUMN element_stress_results.principal_stress_1 IS 'First (maximum) principal stress at the station.';
COMMENT ON COLUMN element_stress_results.principal_stress_2 IS 'Second (intermediate) principal stress at the station.';
COMMENT ON COLUMN element_stress_results.principal_stress_3 IS 'Third (minimum) principal stress at the station.';
COMMENT ON COLUMN element_stress_results.von_mises_stress IS 'Von Mises equivalent stress at the station.';
COMMENT ON COLUMN element_stress_results.strain IS 'Computed strain at the station.';
COMMENT ON COLUMN element_stress_results.utilization_ratio IS 'Demand/capacity utilization ratio at the station (>= 0).';

CREATE TABLE IF NOT EXISTS internal_force_diagram_points (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    analysis_run_case_id UUID NOT NULL REFERENCES analysis_run_cases(id) ON DELETE CASCADE,
    structural_element_id UUID NOT NULL REFERENCES structural_elements(id) ON DELETE CASCADE,
    diagram_type TEXT NOT NULL CHECK (diagram_type IN ('axial','shear_y','shear_z','torsion','moment_y','moment_z','displacement')),
    station DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (station >= 0),
    value DOUBLE PRECISION,
    normalized_station DOUBLE PRECISION,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE internal_force_diagram_points IS 'Sampled points used to render internal force / displacement diagrams along structural elements.';
COMMENT ON COLUMN internal_force_diagram_points.diagram_type IS 'Quantity plotted by this diagram point (axial, shear, torsion, moment, or displacement).';
COMMENT ON COLUMN internal_force_diagram_points.station IS 'Distance along the element local axis (from start node) for this diagram point.';
COMMENT ON COLUMN internal_force_diagram_points.value IS 'Plotted value of the diagram quantity at this station.';
COMMENT ON COLUMN internal_force_diagram_points.normalized_station IS 'Station normalized to the element length (0 at start, 1 at end).';

CREATE TABLE IF NOT EXISTS analysis_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    analysis_run_id UUID NOT NULL REFERENCES analysis_runs(id) ON DELETE CASCADE,
    severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info','warning','error','debug')),
    message_code TEXT,
    message TEXT,
    entity_type TEXT,
    entity_id UUID,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE analysis_messages IS 'Solver-generated messages (info/warning/error/debug) emitted during an analysis run.';
COMMENT ON COLUMN analysis_messages.severity IS 'Message severity level: info, warning, error, or debug.';
COMMENT ON COLUMN analysis_messages.message_code IS 'Stable machine-readable code identifying the message type.';
COMMENT ON COLUMN analysis_messages.entity_type IS 'Type of entity the message refers to (e.g. node, element, load_case).';
COMMENT ON COLUMN analysis_messages.entity_id IS 'Identifier of the referenced entity (loose reference, no FK enforced).';
COMMENT ON COLUMN analysis_messages.details IS 'Structured additional context for the message.';

-- ############################################################################  [20_frame_truss_flex]
CREATE TABLE IF NOT EXISTS frame_2d_models (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    structural_model_id UUID NOT NULL UNIQUE REFERENCES structural_models(id) ON DELETE CASCADE,
    dof_per_node INTEGER NOT NULL DEFAULT 3,
    include_axial_deformation BOOLEAN NOT NULL DEFAULT true,
    include_shear_deformation BOOLEAN NOT NULL DEFAULT false,
    include_rigid_end_offset BOOLEAN NOT NULL DEFAULT false,
    plane_axis TEXT NOT NULL DEFAULT 'XY' CHECK (plane_axis IN ('XY','XZ','YZ')),
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE frame_2d_models IS 'Configuration for 2D frame analysis derived from a structural model.';
COMMENT ON COLUMN frame_2d_models.dof_per_node IS 'Degrees of freedom per node for the 2D frame formulation (typically 3: ux, uy, rz).';
COMMENT ON COLUMN frame_2d_models.include_axial_deformation IS 'Whether axial deformation is included in the member stiffness formulation.';
COMMENT ON COLUMN frame_2d_models.include_shear_deformation IS 'Whether shear deformation (Timoshenko) is included in the member stiffness formulation.';
COMMENT ON COLUMN frame_2d_models.include_rigid_end_offset IS 'Whether rigid end offsets at member ends are modeled.';
COMMENT ON COLUMN frame_2d_models.plane_axis IS 'Plane in which the 2D frame is defined.';
COMMENT ON COLUMN frame_2d_models.settings IS 'Free-form solver and modeling settings for the 2D frame model.';

CREATE TABLE IF NOT EXISTS frame_2d_member_properties (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    structural_element_id UUID NOT NULL UNIQUE REFERENCES structural_elements(id) ON DELETE CASCADE,
    end_i_offset DOUBLE PRECISION,
    end_j_offset DOUBLE PRECISION,
    effective_length_factor DOUBLE PRECISION CHECK (effective_length_factor IS NULL OR effective_length_factor > 0),
    member_orientation DOUBLE PRECISION,
    distributed_load_axis TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE frame_2d_member_properties IS 'Per-element 2D frame member properties such as rigid end offsets and effective length.';
COMMENT ON COLUMN frame_2d_member_properties.end_i_offset IS 'Rigid end offset length at the i (start) end of the member.';
COMMENT ON COLUMN frame_2d_member_properties.end_j_offset IS 'Rigid end offset length at the j (end) end of the member.';
COMMENT ON COLUMN frame_2d_member_properties.effective_length_factor IS 'Effective length factor (K) used for member stability checks.';
COMMENT ON COLUMN frame_2d_member_properties.member_orientation IS 'Member orientation angle of the local axes about the member axis.';
COMMENT ON COLUMN frame_2d_member_properties.distributed_load_axis IS 'Reference axis (local/global) used to interpret distributed loads on the member.';

CREATE TABLE IF NOT EXISTS frame_2d_member_end_forces (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    analysis_run_case_id UUID NOT NULL REFERENCES analysis_run_cases(id) ON DELETE CASCADE,
    structural_element_id UUID NOT NULL REFERENCES structural_elements(id) ON DELETE CASCADE,
    end_position TEXT NOT NULL CHECK (end_position IN ('start','end')),
    axial_force DOUBLE PRECISION,
    shear_force DOUBLE PRECISION,
    bending_moment DOUBLE PRECISION,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE frame_2d_member_end_forces IS 'Member end forces (axial, shear, moment) per analysis run case for 2D frame elements.';
COMMENT ON COLUMN frame_2d_member_end_forces.end_position IS 'Which member end the forces apply to (start = i end, end = j end).';
COMMENT ON COLUMN frame_2d_member_end_forces.axial_force IS 'Axial force at the member end in solver units.';
COMMENT ON COLUMN frame_2d_member_end_forces.shear_force IS 'Shear force at the member end in solver units.';
COMMENT ON COLUMN frame_2d_member_end_forces.bending_moment IS 'Bending moment at the member end in solver units.';

CREATE TABLE IF NOT EXISTS truss_model_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    structural_model_id UUID NOT NULL UNIQUE REFERENCES structural_models(id) ON DELETE CASCADE,
    truss_dimension TEXT NOT NULL DEFAULT '2D' CHECK (truss_dimension IN ('2D','3D')),
    include_self_weight BOOLEAN NOT NULL DEFAULT false,
    include_initial_strain BOOLEAN NOT NULL DEFAULT false,
    geometric_non_linearity BOOLEAN NOT NULL DEFAULT false,
    deformation_scale DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE truss_model_settings IS 'Analysis settings for a truss derived from a structural model.';
COMMENT ON COLUMN truss_model_settings.truss_dimension IS 'Dimensionality of the truss formulation (2D or 3D).';
COMMENT ON COLUMN truss_model_settings.include_self_weight IS 'Whether member self-weight is included in the truss analysis.';
COMMENT ON COLUMN truss_model_settings.include_initial_strain IS 'Whether initial (pre-) strain effects are included in the analysis.';
COMMENT ON COLUMN truss_model_settings.geometric_non_linearity IS 'Whether geometric (large-displacement) nonlinearity is enabled.';
COMMENT ON COLUMN truss_model_settings.deformation_scale IS 'Display scale factor applied to deformed-shape visualization.';

CREATE TABLE IF NOT EXISTS truss_member_results (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    analysis_run_case_id UUID NOT NULL REFERENCES analysis_run_cases(id) ON DELETE CASCADE,
    structural_element_id UUID NOT NULL REFERENCES structural_elements(id) ON DELETE CASCADE,
    axial_force DOUBLE PRECISION,
    axial_stress DOUBLE PRECISION,
    axial_strain DOUBLE PRECISION,
    elongation DOUBLE PRECISION,
    result_status TEXT NOT NULL DEFAULT 'zero_force' CHECK (result_status IN ('tension','compression','zero_force','inactive')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE truss_member_results IS 'Per-member truss analysis results (axial force/stress/strain) per analysis run case.';
COMMENT ON COLUMN truss_member_results.axial_force IS 'Axial force in the truss member in solver units (positive = tension by convention).';
COMMENT ON COLUMN truss_member_results.axial_stress IS 'Axial stress in the truss member.';
COMMENT ON COLUMN truss_member_results.axial_strain IS 'Axial strain in the truss member.';
COMMENT ON COLUMN truss_member_results.elongation IS 'Total axial elongation of the truss member.';
COMMENT ON COLUMN truss_member_results.result_status IS 'Classification of the member force state.';

CREATE TABLE IF NOT EXISTS flexibility_models (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    structural_model_id UUID NOT NULL UNIQUE REFERENCES structural_models(id) ON DELETE CASCADE,
    degree_of_indeterminacy INTEGER NOT NULL DEFAULT 0 CHECK (degree_of_indeterminacy >= 0),
    primary_structure_description TEXT,
    selection_method TEXT,
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE flexibility_models IS 'Configuration for the flexibility (force) method of structural analysis on a model.';
COMMENT ON COLUMN flexibility_models.degree_of_indeterminacy IS 'Degree of static indeterminacy, i.e. the number of redundant forces.';
COMMENT ON COLUMN flexibility_models.primary_structure_description IS 'Human-readable description of the chosen released primary (determinate) structure.';
COMMENT ON COLUMN flexibility_models.selection_method IS 'Method used to select the redundants / primary structure.';
COMMENT ON COLUMN flexibility_models.settings IS 'Free-form settings for the flexibility-method solution.';

CREATE TABLE IF NOT EXISTS flexibility_redundants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    flexibility_model_id UUID NOT NULL REFERENCES flexibility_models(id) ON DELETE CASCADE,
    redundant_number INTEGER NOT NULL,
    redundant_code TEXT,
    structural_node_id UUID REFERENCES structural_nodes(id) ON DELETE SET NULL,
    structural_element_id UUID REFERENCES structural_elements(id) ON DELETE SET NULL,
    degree_of_freedom TEXT,
    direction TEXT,
    solved_value DOUBLE PRECISION,
    unit_id UUID REFERENCES unit_definitions(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (flexibility_model_id, redundant_number)
);
COMMENT ON TABLE flexibility_redundants IS 'Redundant forces/moments defined for the flexibility method of a model.';
COMMENT ON COLUMN flexibility_redundants.redundant_number IS 'Sequential index of the redundant within the flexibility model.';
COMMENT ON COLUMN flexibility_redundants.redundant_code IS 'Optional code/label identifying the redundant (e.g. X1, X2).';
COMMENT ON COLUMN flexibility_redundants.degree_of_freedom IS 'Degree of freedom associated with the redundant release.';
COMMENT ON COLUMN flexibility_redundants.direction IS 'Direction/axis of the redundant action.';
COMMENT ON COLUMN flexibility_redundants.solved_value IS 'Solved magnitude of the redundant force/moment from compatibility equations.';

CREATE TABLE IF NOT EXISTS flexibility_coefficients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    analysis_run_id UUID NOT NULL REFERENCES analysis_runs(id) ON DELETE CASCADE,
    row_redundant_id UUID NOT NULL REFERENCES flexibility_redundants(id) ON DELETE CASCADE,
    column_redundant_id UUID NOT NULL REFERENCES flexibility_redundants(id) ON DELETE CASCADE,
    coefficient_value DOUBLE PRECISION,
    calculation_details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE flexibility_coefficients IS 'Flexibility-matrix coefficients (delta_ij) between pairs of redundants for an analysis run.';
COMMENT ON COLUMN flexibility_coefficients.row_redundant_id IS 'Row index redundant (i) of the flexibility coefficient.';
COMMENT ON COLUMN flexibility_coefficients.column_redundant_id IS 'Column index redundant (j) of the flexibility coefficient.';
COMMENT ON COLUMN flexibility_coefficients.coefficient_value IS 'Flexibility coefficient delta_ij relating redundant j to displacement at redundant i.';
COMMENT ON COLUMN flexibility_coefficients.calculation_details IS 'Supporting calculation details for the coefficient.';

CREATE TABLE IF NOT EXISTS compatibility_equations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    analysis_run_id UUID NOT NULL REFERENCES analysis_runs(id) ON DELETE CASCADE,
    equation_number INTEGER NOT NULL,
    equation_latex TEXT,
    load_displacement DOUBLE PRECISION,
    prescribed_displacement DOUBLE PRECISION,
    solved_redundant_value DOUBLE PRECISION,
    calculation_details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE compatibility_equations IS 'Compatibility equations of the flexibility method solved per analysis run.';
COMMENT ON COLUMN compatibility_equations.equation_number IS 'Sequential index of the compatibility equation.';
COMMENT ON COLUMN compatibility_equations.equation_latex IS 'LaTeX representation of the compatibility equation for display.';
COMMENT ON COLUMN compatibility_equations.load_displacement IS 'Displacement at the redundant due to applied loads on the primary structure (delta_iL).';
COMMENT ON COLUMN compatibility_equations.prescribed_displacement IS 'Prescribed/known displacement at the redundant (typically zero).';
COMMENT ON COLUMN compatibility_equations.solved_redundant_value IS 'Solved redundant value satisfying this compatibility equation.';
COMMENT ON COLUMN compatibility_equations.calculation_details IS 'Supporting calculation details for the compatibility equation.';

-- ############################################################################  [21_bridge_common]
CREATE TABLE IF NOT EXISTS bridge_models (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    module_instance_revision_id UUID NOT NULL REFERENCES module_instance_revisions(id) ON DELETE CASCADE,
    structural_model_id UUID REFERENCES structural_models(id) ON DELETE SET NULL,
    bridge_type TEXT NOT NULL CHECK (bridge_type IN ('steel_box','steel_bridge_simulation','pcu_u_girder')),
    alignment_type TEXT NOT NULL DEFAULT 'straight' CHECK (alignment_type IN ('straight','curved','skewed','custom')),
    total_length DOUBLE PRECISION CHECK (total_length IS NULL OR total_length >= 0),
    deck_width DOUBLE PRECISION CHECK (deck_width IS NULL OR deck_width >= 0),
    number_of_spans INTEGER CHECK (number_of_spans IS NULL OR number_of_spans > 0),
    number_of_girders INTEGER CHECK (number_of_girders IS NULL OR number_of_girders > 0),
    skew_angle DOUBLE PRECISION,
    horizontal_radius DOUBLE PRECISION,
    vertical_curve_length DOUBLE PRECISION,
    design_standard_id UUID REFERENCES engineering_standards(id) ON DELETE SET NULL,
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
    updated_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL
);
COMMENT ON TABLE bridge_models IS 'Top-level bridge definition linking a project module instance revision to bridge geometry and the structural analysis model; supports steel box, steel bridge simulation, and PCU U-girder bridge types.';
COMMENT ON COLUMN bridge_models.bridge_type IS 'Bridge structural typology: steel_box | steel_bridge_simulation | pcu_u_girder.';
COMMENT ON COLUMN bridge_models.alignment_type IS 'Horizontal alignment classification: straight | curved | skewed | custom.';
COMMENT ON COLUMN bridge_models.total_length IS 'Overall bridge length along the alignment (SI units).';
COMMENT ON COLUMN bridge_models.deck_width IS 'Total deck width (SI units).';
COMMENT ON COLUMN bridge_models.number_of_spans IS 'Total number of spans in the bridge.';
COMMENT ON COLUMN bridge_models.number_of_girders IS 'Total number of longitudinal girders.';
COMMENT ON COLUMN bridge_models.skew_angle IS 'Skew angle of the bridge relative to the perpendicular (degrees).';
COMMENT ON COLUMN bridge_models.horizontal_radius IS 'Radius of horizontal curvature of the alignment (SI units).';
COMMENT ON COLUMN bridge_models.vertical_curve_length IS 'Length of the vertical curve along the alignment (SI units).';
COMMENT ON COLUMN bridge_models.settings IS 'Free-form configuration object for bridge-level options.';

CREATE TABLE IF NOT EXISTS bridge_spans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bridge_model_id UUID NOT NULL REFERENCES bridge_models(id) ON DELETE CASCADE,
    span_number INTEGER NOT NULL,
    span_length DOUBLE PRECISION CHECK (span_length IS NULL OR span_length >= 0),
    start_station DOUBLE PRECISION CHECK (start_station IS NULL OR start_station >= 0),
    end_station DOUBLE PRECISION CHECK (end_station IS NULL OR end_station >= 0),
    girder_type TEXT,
    girder_count INTEGER CHECK (girder_count IS NULL OR girder_count > 0),
    girder_spacing DOUBLE PRECISION,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (bridge_model_id, span_number)
);
COMMENT ON TABLE bridge_spans IS 'Individual spans of a bridge model, ordered by span_number, each with its station range and girder layout.';
COMMENT ON COLUMN bridge_spans.span_number IS 'Sequential span index within the bridge model (unique per bridge_model_id).';
COMMENT ON COLUMN bridge_spans.span_length IS 'Length of the span along the alignment (SI units).';
COMMENT ON COLUMN bridge_spans.start_station IS 'Station coordinate at the start of the span (SI units, >= 0).';
COMMENT ON COLUMN bridge_spans.end_station IS 'Station coordinate at the end of the span (SI units, >= 0).';
COMMENT ON COLUMN bridge_spans.girder_count IS 'Number of girders in this span.';
COMMENT ON COLUMN bridge_spans.girder_spacing IS 'Center-to-center spacing between adjacent girders (SI units).';

CREATE TABLE IF NOT EXISTS bridge_decks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bridge_model_id UUID NOT NULL REFERENCES bridge_models(id) ON DELETE CASCADE,
    material_id UUID REFERENCES materials(id) ON DELETE SET NULL,
    deck_width DOUBLE PRECISION,
    deck_thickness DOUBLE PRECISION,
    cross_slope DOUBLE PRECISION,
    wearing_surface_thickness DOUBLE PRECISION,
    parapet_type TEXT,
    properties JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE bridge_decks IS 'Bridge deck definition (slab) for a bridge model, including geometry, cross slope, and wearing surface.';
COMMENT ON COLUMN bridge_decks.deck_width IS 'Width of the deck slab (SI units).';
COMMENT ON COLUMN bridge_decks.deck_thickness IS 'Thickness of the deck slab (SI units).';
COMMENT ON COLUMN bridge_decks.cross_slope IS 'Transverse cross slope of the deck (slope/grade).';
COMMENT ON COLUMN bridge_decks.wearing_surface_thickness IS 'Thickness of the wearing/asphalt surface above the deck slab (SI units).';
COMMENT ON COLUMN bridge_decks.properties IS 'Free-form additional deck properties object.';

CREATE TABLE IF NOT EXISTS bridge_substructures (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bridge_model_id UUID NOT NULL REFERENCES bridge_models(id) ON DELETE CASCADE,
    substructure_type TEXT NOT NULL CHECK (substructure_type IN ('abutment','pier','pier_cap','pile_cap','pile','footing')),
    station DOUBLE PRECISION CHECK (station IS NULL OR station >= 0),
    height DOUBLE PRECISION,
    width DOUBLE PRECISION,
    material_id UUID REFERENCES materials(id) ON DELETE SET NULL,
    foundation_type TEXT,
    properties JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE bridge_substructures IS 'Bridge substructure elements (abutments, piers, caps, pile caps, piles, footings) for a bridge model.';
COMMENT ON COLUMN bridge_substructures.substructure_type IS 'Type of substructure element: abutment | pier | pier_cap | pile_cap | pile | footing.';
COMMENT ON COLUMN bridge_substructures.station IS 'Station coordinate of the substructure along the alignment (SI units, >= 0).';
COMMENT ON COLUMN bridge_substructures.height IS 'Height of the substructure element (SI units).';
COMMENT ON COLUMN bridge_substructures.width IS 'Width of the substructure element (SI units).';
COMMENT ON COLUMN bridge_substructures.properties IS 'Free-form additional substructure properties object.';

CREATE TABLE IF NOT EXISTS bridge_bearings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bridge_model_id UUID NOT NULL REFERENCES bridge_models(id) ON DELETE CASCADE,
    bridge_span_id UUID REFERENCES bridge_spans(id) ON DELETE SET NULL,
    bearing_code TEXT,
    bearing_type TEXT,
    station DOUBLE PRECISION CHECK (station IS NULL OR station >= 0),
    capacity_vertical DOUBLE PRECISION,
    capacity_horizontal DOUBLE PRECISION,
    movement_capacity DOUBLE PRECISION,
    properties JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE bridge_bearings IS 'Bridge bearings supporting the superstructure, optionally associated with a specific span, including vertical/horizontal capacities and movement capacity.';
COMMENT ON COLUMN bridge_bearings.station IS 'Station coordinate of the bearing along the alignment (SI units, >= 0).';
COMMENT ON COLUMN bridge_bearings.capacity_vertical IS 'Vertical load capacity of the bearing (SI units).';
COMMENT ON COLUMN bridge_bearings.capacity_horizontal IS 'Horizontal load capacity of the bearing (SI units).';
COMMENT ON COLUMN bridge_bearings.movement_capacity IS 'Allowable movement (translation) capacity of the bearing (SI units).';
COMMENT ON COLUMN bridge_bearings.properties IS 'Free-form additional bearing properties object.';

CREATE TABLE IF NOT EXISTS bridge_load_lanes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bridge_model_id UUID NOT NULL REFERENCES bridge_models(id) ON DELETE CASCADE,
    lane_number INTEGER NOT NULL,
    lane_width DOUBLE PRECISION,
    offset_from_centerline DOUBLE PRECISION,
    direction TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (bridge_model_id, lane_number)
);
COMMENT ON TABLE bridge_load_lanes IS 'Traffic load lanes defined on a bridge model for live load placement, ordered by lane_number.';
COMMENT ON COLUMN bridge_load_lanes.lane_number IS 'Sequential lane index within the bridge model (unique per bridge_model_id).';
COMMENT ON COLUMN bridge_load_lanes.lane_width IS 'Width of the load lane (SI units).';
COMMENT ON COLUMN bridge_load_lanes.offset_from_centerline IS 'Transverse offset of the lane from the bridge centerline (SI units).';

CREATE TABLE IF NOT EXISTS bridge_vehicle_definitions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bridge_model_id UUID NOT NULL REFERENCES bridge_models(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    name TEXT,
    axle_configuration JSONB,
    dynamic_load_allowance DOUBLE PRECISION,
    standard_id UUID REFERENCES engineering_standards(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE bridge_vehicle_definitions IS 'Design vehicle (live load) definitions for a bridge model, including axle configuration and dynamic load allowance, optionally tied to a design standard.';
COMMENT ON COLUMN bridge_vehicle_definitions.code IS 'Identifier code for the vehicle/live load model (e.g. standard truck designation).';
COMMENT ON COLUMN bridge_vehicle_definitions.axle_configuration IS 'Array/matrix-semantic JSONB describing axle spacings and loads for the vehicle.';
COMMENT ON COLUMN bridge_vehicle_definitions.dynamic_load_allowance IS 'Dynamic load allowance / impact factor applied to the vehicle live load.';

-- ############################################################################  [22_steel_box]
-- ============================================================================
-- 22_steel_box.sql
-- Steel box girder bridge modelling: girders, section stations, plate
-- components, stiffeners, diaphragms, shear studs, construction stages, and
-- design results.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- steel_box_girders
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS steel_box_girders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bridge_model_id UUID NOT NULL REFERENCES bridge_models(id) ON DELETE CASCADE,
    bridge_span_id UUID REFERENCES bridge_spans(id) ON DELETE SET NULL,
    girder_number INTEGER NOT NULL,
    box_type TEXT NOT NULL CHECK (box_type IN ('single_open','single_closed','twin_open','twin_closed','custom')),
    section_code TEXT,
    box_depth DOUBLE PRECISION,
    top_width DOUBLE PRECISION,
    bottom_width DOUBLE PRECISION,
    web_count INTEGER,
    material_id UUID REFERENCES materials(id) ON DELETE SET NULL,
    properties JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
    updated_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
    UNIQUE (bridge_model_id, girder_number)
);
COMMENT ON TABLE steel_box_girders IS 'Steel box girder definitions for a bridge model, parameterising the overall box cross-section and material.';
COMMENT ON COLUMN steel_box_girders.bridge_model_id IS 'Owning bridge model (cascade-deleted with the model).';
COMMENT ON COLUMN steel_box_girders.bridge_span_id IS 'Optional span this girder belongs to; null when the girder is continuous over multiple spans.';
COMMENT ON COLUMN steel_box_girders.girder_number IS 'Sequential girder index within the bridge model (unique per model).';
COMMENT ON COLUMN steel_box_girders.box_type IS 'Box configuration type: single_open, single_closed, twin_open, twin_closed, or custom.';
COMMENT ON COLUMN steel_box_girders.box_depth IS 'Overall depth of the box section (engineering length).';
COMMENT ON COLUMN steel_box_girders.top_width IS 'Top width of the box section (engineering length).';
COMMENT ON COLUMN steel_box_girders.bottom_width IS 'Bottom width of the box section (engineering length).';
COMMENT ON COLUMN steel_box_girders.web_count IS 'Number of webs comprising the box cross-section.';
COMMENT ON COLUMN steel_box_girders.material_id IS 'Steel material catalog reference for the girder.';
COMMENT ON COLUMN steel_box_girders.properties IS 'Free-form additional girder properties (object-semantic JSONB).';

-- ----------------------------------------------------------------------------
-- steel_box_section_stations
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS steel_box_section_stations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    steel_box_girder_id UUID NOT NULL REFERENCES steel_box_girders(id) ON DELETE CASCADE,
    station DOUBLE PRECISION NOT NULL CHECK (station >= 0),
    box_depth DOUBLE PRECISION,
    top_flange_width DOUBLE PRECISION,
    top_flange_thickness DOUBLE PRECISION,
    bottom_flange_width DOUBLE PRECISION,
    bottom_flange_thickness DOUBLE PRECISION,
    web_thickness DOUBLE PRECISION,
    effective_slab_width DOUBLE PRECISION,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE steel_box_section_stations IS 'Cross-section geometry of a steel box girder defined at discrete longitudinal stations (variable-section support).';
COMMENT ON COLUMN steel_box_section_stations.steel_box_girder_id IS 'Owning steel box girder (cascade-deleted with the girder).';
COMMENT ON COLUMN steel_box_section_stations.station IS 'Longitudinal station along the girder where this section is defined (>= 0).';
COMMENT ON COLUMN steel_box_section_stations.box_depth IS 'Box depth at this station (engineering length).';
COMMENT ON COLUMN steel_box_section_stations.top_flange_width IS 'Top flange plate width at this station.';
COMMENT ON COLUMN steel_box_section_stations.top_flange_thickness IS 'Top flange plate thickness at this station.';
COMMENT ON COLUMN steel_box_section_stations.bottom_flange_width IS 'Bottom flange plate width at this station.';
COMMENT ON COLUMN steel_box_section_stations.bottom_flange_thickness IS 'Bottom flange plate thickness at this station.';
COMMENT ON COLUMN steel_box_section_stations.web_thickness IS 'Web plate thickness at this station.';
COMMENT ON COLUMN steel_box_section_stations.effective_slab_width IS 'Effective composite slab width contributing at this station.';

-- ----------------------------------------------------------------------------
-- steel_box_plate_components
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS steel_box_plate_components (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    steel_box_girder_id UUID NOT NULL REFERENCES steel_box_girders(id) ON DELETE CASCADE,
    component_type TEXT NOT NULL CHECK (component_type IN ('top_flange','bottom_flange','left_web','right_web','internal_web','splice_plate')),
    station_start DOUBLE PRECISION CHECK (station_start IS NULL OR station_start >= 0),
    station_end DOUBLE PRECISION CHECK (station_end IS NULL OR station_end >= 0),
    plate_width DOUBLE PRECISION,
    plate_thickness DOUBLE PRECISION,
    material_id UUID REFERENCES materials(id) ON DELETE SET NULL,
    properties JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE steel_box_plate_components IS 'Individual steel plate components (flanges, webs, splice plates) making up a steel box girder over a station range.';
COMMENT ON COLUMN steel_box_plate_components.steel_box_girder_id IS 'Owning steel box girder (cascade-deleted with the girder).';
COMMENT ON COLUMN steel_box_plate_components.component_type IS 'Plate role: top_flange, bottom_flange, left_web, right_web, internal_web, or splice_plate.';
COMMENT ON COLUMN steel_box_plate_components.station_start IS 'Start station of the plate component along the girder (>= 0).';
COMMENT ON COLUMN steel_box_plate_components.station_end IS 'End station of the plate component along the girder (>= 0).';
COMMENT ON COLUMN steel_box_plate_components.plate_width IS 'Width of the plate component (engineering length).';
COMMENT ON COLUMN steel_box_plate_components.plate_thickness IS 'Thickness of the plate component (engineering length).';
COMMENT ON COLUMN steel_box_plate_components.material_id IS 'Steel material catalog reference for this plate.';
COMMENT ON COLUMN steel_box_plate_components.properties IS 'Free-form additional plate properties (object-semantic JSONB).';

-- ----------------------------------------------------------------------------
-- steel_box_stiffeners
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS steel_box_stiffeners (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    steel_box_girder_id UUID NOT NULL REFERENCES steel_box_girders(id) ON DELETE CASCADE,
    stiffener_type TEXT NOT NULL DEFAULT 'longitudinal' CHECK (stiffener_type IN ('longitudinal','transverse','bearing','intermediate')),
    orientation TEXT,
    station_start DOUBLE PRECISION CHECK (station_start IS NULL OR station_start >= 0),
    station_end DOUBLE PRECISION CHECK (station_end IS NULL OR station_end >= 0),
    spacing DOUBLE PRECISION,
    section_profile_id UUID REFERENCES section_profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE steel_box_stiffeners IS 'Longitudinal/transverse/bearing stiffeners applied to a steel box girder over a station range.';
COMMENT ON COLUMN steel_box_stiffeners.steel_box_girder_id IS 'Owning steel box girder (cascade-deleted with the girder).';
COMMENT ON COLUMN steel_box_stiffeners.stiffener_type IS 'Stiffener type: longitudinal, transverse, bearing, or intermediate.';
COMMENT ON COLUMN steel_box_stiffeners.orientation IS 'Free-text orientation/placement description of the stiffener.';
COMMENT ON COLUMN steel_box_stiffeners.station_start IS 'Start station of the stiffener run along the girder (>= 0).';
COMMENT ON COLUMN steel_box_stiffeners.station_end IS 'End station of the stiffener run along the girder (>= 0).';
COMMENT ON COLUMN steel_box_stiffeners.spacing IS 'Center-to-center spacing of repeated stiffeners (engineering length).';
COMMENT ON COLUMN steel_box_stiffeners.section_profile_id IS 'Section profile catalog reference defining the stiffener cross-section.';

-- ----------------------------------------------------------------------------
-- steel_box_diaphragms
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS steel_box_diaphragms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    steel_box_girder_id UUID NOT NULL REFERENCES steel_box_girders(id) ON DELETE CASCADE,
    diaphragm_type TEXT NOT NULL DEFAULT 'intermediate' CHECK (diaphragm_type IN ('support','intermediate','end','internal')),
    station DOUBLE PRECISION CHECK (station IS NULL OR station >= 0),
    section_profile_id UUID REFERENCES section_profiles(id) ON DELETE SET NULL,
    configuration TEXT,
    properties JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE steel_box_diaphragms IS 'Diaphragms (support, intermediate, end, internal) located along a steel box girder.';
COMMENT ON COLUMN steel_box_diaphragms.steel_box_girder_id IS 'Owning steel box girder (cascade-deleted with the girder).';
COMMENT ON COLUMN steel_box_diaphragms.diaphragm_type IS 'Diaphragm type: support, intermediate, end, or internal.';
COMMENT ON COLUMN steel_box_diaphragms.station IS 'Longitudinal station of the diaphragm along the girder (>= 0).';
COMMENT ON COLUMN steel_box_diaphragms.section_profile_id IS 'Section profile catalog reference defining the diaphragm members.';
COMMENT ON COLUMN steel_box_diaphragms.configuration IS 'Free-text description of the diaphragm bracing configuration.';
COMMENT ON COLUMN steel_box_diaphragms.properties IS 'Free-form additional diaphragm properties (object-semantic JSONB).';

-- ----------------------------------------------------------------------------
-- steel_box_shear_studs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS steel_box_shear_studs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    steel_box_girder_id UUID NOT NULL REFERENCES steel_box_girders(id) ON DELETE CASCADE,
    station_start DOUBLE PRECISION CHECK (station_start IS NULL OR station_start >= 0),
    station_end DOUBLE PRECISION CHECK (station_end IS NULL OR station_end >= 0),
    diameter DOUBLE PRECISION,
    height DOUBLE PRECISION,
    longitudinal_spacing DOUBLE PRECISION,
    transverse_spacing DOUBLE PRECISION,
    number_of_rows INTEGER,
    material_id UUID REFERENCES materials(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE steel_box_shear_studs IS 'Shear stud connector layout providing composite action between a steel box girder and the deck slab over a station range.';
COMMENT ON COLUMN steel_box_shear_studs.steel_box_girder_id IS 'Owning steel box girder (cascade-deleted with the girder).';
COMMENT ON COLUMN steel_box_shear_studs.station_start IS 'Start station of the shear stud zone along the girder (>= 0).';
COMMENT ON COLUMN steel_box_shear_studs.station_end IS 'End station of the shear stud zone along the girder (>= 0).';
COMMENT ON COLUMN steel_box_shear_studs.diameter IS 'Shear stud diameter (engineering length).';
COMMENT ON COLUMN steel_box_shear_studs.height IS 'Shear stud height (engineering length).';
COMMENT ON COLUMN steel_box_shear_studs.longitudinal_spacing IS 'Longitudinal spacing between stud rows (engineering length).';
COMMENT ON COLUMN steel_box_shear_studs.transverse_spacing IS 'Transverse spacing between studs within a row (engineering length).';
COMMENT ON COLUMN steel_box_shear_studs.number_of_rows IS 'Number of transverse stud rows in this zone.';
COMMENT ON COLUMN steel_box_shear_studs.material_id IS 'Material catalog reference for the shear studs.';

-- ----------------------------------------------------------------------------
-- bridge_construction_stages
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bridge_construction_stages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bridge_model_id UUID NOT NULL REFERENCES bridge_models(id) ON DELETE CASCADE,
    stage_number INTEGER NOT NULL,
    stage_code TEXT,
    name TEXT,
    stage_type TEXT NOT NULL DEFAULT 'custom' CHECK (stage_type IN ('steel_only','wet_concrete','composite','service','ultimate','custom')),
    start_day INTEGER,
    duration_days INTEGER,
    active_components JSONB,
    load_case_id UUID REFERENCES load_cases(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (bridge_model_id, stage_number)
);
COMMENT ON TABLE bridge_construction_stages IS 'Sequenced construction stages of a bridge model, capturing staged-loading and time-dependent analysis steps.';
COMMENT ON COLUMN bridge_construction_stages.bridge_model_id IS 'Owning bridge model (cascade-deleted with the model).';
COMMENT ON COLUMN bridge_construction_stages.stage_number IS 'Sequential stage index within the bridge model (unique per model).';
COMMENT ON COLUMN bridge_construction_stages.stage_type IS 'Construction stage type: steel_only, wet_concrete, composite, service, ultimate, or custom.';
COMMENT ON COLUMN bridge_construction_stages.start_day IS 'Day offset (from construction start) at which this stage begins.';
COMMENT ON COLUMN bridge_construction_stages.duration_days IS 'Duration of this construction stage in days.';
COMMENT ON COLUMN bridge_construction_stages.active_components IS 'Array-semantic JSONB listing structural components active during this stage.';
COMMENT ON COLUMN bridge_construction_stages.load_case_id IS 'Optional load case applied during this construction stage.';

-- ----------------------------------------------------------------------------
-- steel_box_design_results
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS steel_box_design_results (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    analysis_run_id UUID NOT NULL REFERENCES analysis_runs(id) ON DELETE CASCADE,
    steel_box_girder_id UUID NOT NULL REFERENCES steel_box_girders(id) ON DELETE CASCADE,
    station DOUBLE PRECISION CHECK (station IS NULL OR station >= 0),
    plastic_neutral_axis DOUBLE PRECISION,
    nominal_moment_capacity DOUBLE PRECISION CHECK (nominal_moment_capacity IS NULL OR nominal_moment_capacity >= 0),
    design_moment_capacity DOUBLE PRECISION CHECK (design_moment_capacity IS NULL OR design_moment_capacity >= 0),
    nominal_shear_capacity DOUBLE PRECISION CHECK (nominal_shear_capacity IS NULL OR nominal_shear_capacity >= 0),
    design_shear_capacity DOUBLE PRECISION CHECK (design_shear_capacity IS NULL OR design_shear_capacity >= 0),
    moment_demand DOUBLE PRECISION,
    shear_demand DOUBLE PRECISION,
    moment_dc_ratio DOUBLE PRECISION CHECK (moment_dc_ratio IS NULL OR moment_dc_ratio >= 0),
    shear_dc_ratio DOUBLE PRECISION CHECK (shear_dc_ratio IS NULL OR shear_dc_ratio >= 0),
    deflection DOUBLE PRECISION,
    allowable_deflection DOUBLE PRECISION,
    ductility_ratio DOUBLE PRECISION,
    check_status TEXT NOT NULL DEFAULT 'not_checked' CHECK (check_status IN ('pass','fail','warning','not_checked','not_applicable')),
    calculation_details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE steel_box_design_results IS 'Per-station strength and serviceability design check results for a steel box girder produced by an analysis run.';
COMMENT ON COLUMN steel_box_design_results.analysis_run_id IS 'Analysis run that produced this design result (cascade-deleted with the run).';
COMMENT ON COLUMN steel_box_design_results.steel_box_girder_id IS 'Steel box girder this result applies to (cascade-deleted with the girder).';
COMMENT ON COLUMN steel_box_design_results.station IS 'Longitudinal station at which the design check was evaluated (>= 0).';
COMMENT ON COLUMN steel_box_design_results.plastic_neutral_axis IS 'Plastic Neutral Axis (PNA) location';
COMMENT ON COLUMN steel_box_design_results.nominal_moment_capacity IS 'Nominal flexural moment capacity (>= 0).';
COMMENT ON COLUMN steel_box_design_results.design_moment_capacity IS 'Factored design flexural moment capacity (>= 0).';
COMMENT ON COLUMN steel_box_design_results.nominal_shear_capacity IS 'Nominal shear capacity (>= 0).';
COMMENT ON COLUMN steel_box_design_results.design_shear_capacity IS 'Factored design shear capacity (>= 0).';
COMMENT ON COLUMN steel_box_design_results.moment_demand IS 'Factored moment demand at this station.';
COMMENT ON COLUMN steel_box_design_results.shear_demand IS 'Factored shear demand at this station.';
COMMENT ON COLUMN steel_box_design_results.moment_dc_ratio IS 'Moment demand-to-capacity (D/C) ratio (>= 0).';
COMMENT ON COLUMN steel_box_design_results.shear_dc_ratio IS 'Shear demand-to-capacity (D/C) ratio (>= 0).';
COMMENT ON COLUMN steel_box_design_results.deflection IS 'Computed deflection at this station.';
COMMENT ON COLUMN steel_box_design_results.allowable_deflection IS 'Allowable deflection limit at this station.';
COMMENT ON COLUMN steel_box_design_results.ductility_ratio IS 'Section ductility ratio.';
COMMENT ON COLUMN steel_box_design_results.check_status IS 'Overall design check outcome: pass, fail, warning, not_checked, or not_applicable.';
COMMENT ON COLUMN steel_box_design_results.calculation_details IS 'Object-semantic JSONB capturing intermediate calculation details.';

-- ############################################################################  [23_scbd_pcu]
CREATE TABLE IF NOT EXISTS scbd_models (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bridge_model_id UUID NOT NULL UNIQUE REFERENCES bridge_models(id) ON DELETE CASCADE,
  simulation_objective TEXT,
  default_geometry_variant_id UUID, -- FK added later (circular)
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL
);
COMMENT ON TABLE scbd_models IS 'Steel bridge conceptual/comparative design (SCBD) simulation model attached to a bridge for evaluating geometry variants.';
COMMENT ON COLUMN scbd_models.bridge_model_id IS 'Owning bridge model (one SCBD model per bridge).';
COMMENT ON COLUMN scbd_models.simulation_objective IS 'Free-text statement of what the simulation is optimizing or comparing.';
COMMENT ON COLUMN scbd_models.default_geometry_variant_id IS 'Default/baseline geometry variant; circular FK to scbd_geometry_variants added later in 30_circular_fk.sql.';
COMMENT ON COLUMN scbd_models.settings IS 'Object-semantic JSONB simulation settings/configuration.';

CREATE TABLE IF NOT EXISTS scbd_geometry_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scbd_model_id UUID NOT NULL REFERENCES scbd_models(id) ON DELETE CASCADE,
  variant_code TEXT NOT NULL,
  name TEXT,
  description TEXT,
  span_configuration JSONB NOT NULL DEFAULT '{}'::jsonb,
  girder_configuration JSONB NOT NULL DEFAULT '{}'::jsonb,
  deck_configuration JSONB NOT NULL DEFAULT '{}'::jsonb,
  pier_configuration JSONB NOT NULL DEFAULT '{}'::jsonb,
  alignment_configuration JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_baseline BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (scbd_model_id, variant_code)
);
COMMENT ON TABLE scbd_geometry_variants IS 'A candidate geometry configuration belonging to an SCBD model, compared against other variants.';
COMMENT ON COLUMN scbd_geometry_variants.scbd_model_id IS 'Owning SCBD model.';
COMMENT ON COLUMN scbd_geometry_variants.variant_code IS 'Variant identifier code, unique within the SCBD model.';
COMMENT ON COLUMN scbd_geometry_variants.span_configuration IS 'Object-semantic JSONB describing span layout for this variant.';
COMMENT ON COLUMN scbd_geometry_variants.girder_configuration IS 'Object-semantic JSONB describing girder layout for this variant.';
COMMENT ON COLUMN scbd_geometry_variants.deck_configuration IS 'Object-semantic JSONB describing deck configuration for this variant.';
COMMENT ON COLUMN scbd_geometry_variants.pier_configuration IS 'Object-semantic JSONB describing pier/substructure configuration for this variant.';
COMMENT ON COLUMN scbd_geometry_variants.alignment_configuration IS 'Object-semantic JSONB describing alignment configuration for this variant.';
COMMENT ON COLUMN scbd_geometry_variants.is_baseline IS 'True when this variant is the baseline reference for comparison.';

CREATE TABLE IF NOT EXISTS scbd_simulation_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scbd_geometry_variant_id UUID NOT NULL REFERENCES scbd_geometry_variants(id) ON DELETE CASCADE,
  analysis_run_id UUID REFERENCES analysis_runs(id) ON DELETE SET NULL,
  geometry_score DOUBLE PRECISION,
  maximum_displacement DOUBLE PRECISION,
  maximum_stress DOUBLE PRECISION,
  maximum_dc_ratio DOUBLE PRECISION CHECK (maximum_dc_ratio IS NULL OR maximum_dc_ratio >= 0),
  total_steel_weight DOUBLE PRECISION,
  comparison_rank INTEGER,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE scbd_simulation_runs IS 'Result of running analysis on a single SCBD geometry variant, with comparison metrics.';
COMMENT ON COLUMN scbd_simulation_runs.scbd_geometry_variant_id IS 'Geometry variant this simulation run evaluated.';
COMMENT ON COLUMN scbd_simulation_runs.analysis_run_id IS 'Optional structural analysis run that produced these results.';
COMMENT ON COLUMN scbd_simulation_runs.geometry_score IS 'Composite scoring metric for ranking this geometry variant.';
COMMENT ON COLUMN scbd_simulation_runs.maximum_displacement IS 'Maximum displacement observed across the model for this variant.';
COMMENT ON COLUMN scbd_simulation_runs.maximum_stress IS 'Maximum stress observed across the model for this variant.';
COMMENT ON COLUMN scbd_simulation_runs.maximum_dc_ratio IS 'Maximum demand/capacity ratio across the model for this variant.';
COMMENT ON COLUMN scbd_simulation_runs.total_steel_weight IS 'Total steel weight of this variant, used for cost/efficiency comparison.';
COMMENT ON COLUMN scbd_simulation_runs.comparison_rank IS 'Rank of this variant relative to siblings (1 = best).';
COMMENT ON COLUMN scbd_simulation_runs.summary IS 'Object-semantic JSONB summary of simulation outputs.';

CREATE TABLE IF NOT EXISTS pcu_girders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bridge_model_id UUID NOT NULL REFERENCES bridge_models(id) ON DELETE CASCADE,
  bridge_span_id UUID NOT NULL REFERENCES bridge_spans(id) ON DELETE CASCADE,
  girder_number INTEGER NOT NULL,
  section_code TEXT,
  girder_depth DOUBLE PRECISION CHECK (girder_depth IS NULL OR girder_depth >= 0),
  top_flange_width DOUBLE PRECISION CHECK (top_flange_width IS NULL OR top_flange_width >= 0),
  bottom_width DOUBLE PRECISION CHECK (bottom_width IS NULL OR bottom_width >= 0),
  web_thickness DOUBLE PRECISION CHECK (web_thickness IS NULL OR web_thickness >= 0),
  concrete_material_id UUID REFERENCES materials(id) ON DELETE SET NULL,
  prestressing_material_id UUID REFERENCES materials(id) ON DELETE SET NULL,
  properties JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL
);
COMMENT ON TABLE pcu_girders IS 'Prestressed concrete U-girder (PCU) belonging to a bridge span.';
COMMENT ON COLUMN pcu_girders.bridge_model_id IS 'Owning bridge model.';
COMMENT ON COLUMN pcu_girders.bridge_span_id IS 'Span that this U-girder belongs to.';
COMMENT ON COLUMN pcu_girders.girder_number IS 'Sequential girder index within the span.';
COMMENT ON COLUMN pcu_girders.girder_depth IS 'Overall depth of the U-girder section.';
COMMENT ON COLUMN pcu_girders.top_flange_width IS 'Width of the top flange of the U-girder section.';
COMMENT ON COLUMN pcu_girders.bottom_width IS 'Width of the bottom of the U-girder section.';
COMMENT ON COLUMN pcu_girders.web_thickness IS 'Web thickness of the U-girder section.';
COMMENT ON COLUMN pcu_girders.concrete_material_id IS 'Concrete material used for the girder.';
COMMENT ON COLUMN pcu_girders.prestressing_material_id IS 'Prestressing steel material used for tendons.';
COMMENT ON COLUMN pcu_girders.properties IS 'Object-semantic JSONB section/geometry properties.';

CREATE TABLE IF NOT EXISTS prestressing_tendons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pcu_girder_id UUID NOT NULL REFERENCES pcu_girders(id) ON DELETE CASCADE,
  tendon_code TEXT,
  tendon_type TEXT,
  strand_diameter DOUBLE PRECISION CHECK (strand_diameter IS NULL OR strand_diameter > 0),
  strand_area DOUBLE PRECISION CHECK (strand_area IS NULL OR strand_area > 0),
  strand_count INTEGER CHECK (strand_count IS NULL OR strand_count > 0),
  initial_jacking_force DOUBLE PRECISION,
  initial_jacking_stress DOUBLE PRECISION,
  anchorage_type TEXT,
  duct_diameter DOUBLE PRECISION,
  is_bonded BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE prestressing_tendons IS 'A prestressing tendon (group of strands) within a PCU girder.';
COMMENT ON COLUMN prestressing_tendons.pcu_girder_id IS 'Owning PCU girder.';
COMMENT ON COLUMN prestressing_tendons.strand_diameter IS 'Nominal diameter of a single strand.';
COMMENT ON COLUMN prestressing_tendons.strand_area IS 'Cross-sectional area of a single strand.';
COMMENT ON COLUMN prestressing_tendons.strand_count IS 'Number of strands in this tendon.';
COMMENT ON COLUMN prestressing_tendons.initial_jacking_force IS 'Initial jacking force applied at stressing.';
COMMENT ON COLUMN prestressing_tendons.initial_jacking_stress IS 'Initial jacking stress in the strands at stressing.';
COMMENT ON COLUMN prestressing_tendons.duct_diameter IS 'Diameter of the post-tensioning duct.';
COMMENT ON COLUMN prestressing_tendons.is_bonded IS 'True when the tendon is bonded (grouted) to the surrounding concrete.';

CREATE TABLE IF NOT EXISTS tendon_profile_points (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prestressing_tendon_id UUID NOT NULL REFERENCES prestressing_tendons(id) ON DELETE CASCADE,
  point_order INTEGER NOT NULL,
  station DOUBLE PRECISION CHECK (station IS NULL OR station >= 0),
  eccentricity_vertical DOUBLE PRECISION,
  eccentricity_horizontal DOUBLE PRECISION,
  curve_type TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (prestressing_tendon_id, point_order)
);
COMMENT ON TABLE tendon_profile_points IS 'Ordered geometry control points defining the vertical/horizontal profile of a tendon along the girder.';
COMMENT ON COLUMN tendon_profile_points.prestressing_tendon_id IS 'Owning prestressing tendon.';
COMMENT ON COLUMN tendon_profile_points.point_order IS 'Ordering index of the profile point along the tendon.';
COMMENT ON COLUMN tendon_profile_points.station IS 'Longitudinal station of the profile point along the girder.';
COMMENT ON COLUMN tendon_profile_points.eccentricity_vertical IS 'Vertical eccentricity of the tendon centroid from the section reference at this point.';
COMMENT ON COLUMN tendon_profile_points.eccentricity_horizontal IS 'Horizontal eccentricity of the tendon centroid from the section reference at this point.';
COMMENT ON COLUMN tendon_profile_points.curve_type IS 'Profile segment type (e.g. parabolic, straight) approaching this point.';

CREATE TABLE IF NOT EXISTS prestress_stages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pcu_girder_id UUID NOT NULL REFERENCES pcu_girders(id) ON DELETE CASCADE,
  stage_number INTEGER NOT NULL,
  stage_type TEXT NOT NULL CHECK (stage_type IN ('jacking','transfer','erection','deck_casting','service','ultimate')),
  concrete_age_days DOUBLE PRECISION,
  applied_force DOUBLE PRECISION,
  effective_force DOUBLE PRECISION,
  section_properties JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (pcu_girder_id, stage_number)
);
COMMENT ON TABLE prestress_stages IS 'A construction/loading stage in the prestressing time history of a PCU girder.';
COMMENT ON COLUMN prestress_stages.pcu_girder_id IS 'Owning PCU girder.';
COMMENT ON COLUMN prestress_stages.stage_number IS 'Sequential stage index within the girder, unique per girder.';
COMMENT ON COLUMN prestress_stages.stage_type IS 'Type of prestress stage.';
COMMENT ON COLUMN prestress_stages.concrete_age_days IS 'Age of the concrete in days at this stage (drives creep/shrinkage).';
COMMENT ON COLUMN prestress_stages.applied_force IS 'Prestress force applied at this stage before losses.';
COMMENT ON COLUMN prestress_stages.effective_force IS 'Effective prestress force at this stage after applicable losses.';
COMMENT ON COLUMN prestress_stages.section_properties IS 'Object-semantic JSONB section properties effective at this stage.';

CREATE TABLE IF NOT EXISTS prestress_loss_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prestressing_tendon_id UUID NOT NULL REFERENCES prestressing_tendons(id) ON DELETE CASCADE,
  prestress_stage_id UUID NOT NULL REFERENCES prestress_stages(id) ON DELETE CASCADE,
  loss_type TEXT NOT NULL CHECK (loss_type IN ('anchorage_slip','friction','elastic_shortening','creep','shrinkage','relaxation','total')),
  loss_value DOUBLE PRECISION,
  loss_percentage DOUBLE PRECISION CHECK (loss_percentage IS NULL OR loss_percentage BETWEEN 0 AND 100),
  remaining_force DOUBLE PRECISION,
  calculation_details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE prestress_loss_results IS 'Computed prestress loss of a given type for a tendon at a specific prestress stage.';
COMMENT ON COLUMN prestress_loss_results.prestressing_tendon_id IS 'Tendon the loss applies to.';
COMMENT ON COLUMN prestress_loss_results.prestress_stage_id IS 'Prestress stage at which the loss is evaluated.';
COMMENT ON COLUMN prestress_loss_results.loss_type IS 'Mechanism of prestress loss.';
COMMENT ON COLUMN prestress_loss_results.loss_value IS 'Magnitude of the prestress loss (force or stress) for this mechanism.';
COMMENT ON COLUMN prestress_loss_results.loss_percentage IS 'Loss expressed as a percentage of initial prestress (0-100).';
COMMENT ON COLUMN prestress_loss_results.remaining_force IS 'Remaining effective prestress force after this loss.';
COMMENT ON COLUMN prestress_loss_results.calculation_details IS 'Object-semantic JSONB detailing the loss calculation.';

CREATE TABLE IF NOT EXISTS pcu_design_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  analysis_run_id UUID NOT NULL REFERENCES analysis_runs(id) ON DELETE CASCADE,
  pcu_girder_id UUID NOT NULL REFERENCES pcu_girders(id) ON DELETE CASCADE,
  station DOUBLE PRECISION CHECK (station IS NULL OR station >= 0),
  construction_stage TEXT,
  top_fibre_stress DOUBLE PRECISION,
  bottom_fibre_stress DOUBLE PRECISION,
  allowable_compression DOUBLE PRECISION,
  allowable_tension DOUBLE PRECISION,
  camber DOUBLE PRECISION,
  deflection DOUBLE PRECISION,
  moment_demand DOUBLE PRECISION,
  moment_capacity DOUBLE PRECISION CHECK (moment_capacity IS NULL OR moment_capacity >= 0),
  shear_demand DOUBLE PRECISION,
  shear_capacity DOUBLE PRECISION CHECK (shear_capacity IS NULL OR shear_capacity >= 0),
  dc_ratio DOUBLE PRECISION CHECK (dc_ratio IS NULL OR dc_ratio >= 0),
  check_category TEXT,
  check_status TEXT NOT NULL DEFAULT 'not_checked' CHECK (check_status IN ('pass','fail','warning','not_checked','not_applicable')),
  calculation_details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE pcu_design_results IS 'Design check results for a PCU girder at a station, produced by an analysis run.';
COMMENT ON COLUMN pcu_design_results.analysis_run_id IS 'Analysis run that produced these results.';
COMMENT ON COLUMN pcu_design_results.pcu_girder_id IS 'PCU girder being checked.';
COMMENT ON COLUMN pcu_design_results.station IS 'Longitudinal station along the girder at which the check is evaluated.';
COMMENT ON COLUMN pcu_design_results.construction_stage IS 'Construction/loading stage label for this result.';
COMMENT ON COLUMN pcu_design_results.top_fibre_stress IS 'Concrete stress at the top fibre of the section.';
COMMENT ON COLUMN pcu_design_results.bottom_fibre_stress IS 'Concrete stress at the bottom fibre of the section.';
COMMENT ON COLUMN pcu_design_results.allowable_compression IS 'Allowable compressive stress limit at this stage.';
COMMENT ON COLUMN pcu_design_results.allowable_tension IS 'Allowable tensile stress limit at this stage.';
COMMENT ON COLUMN pcu_design_results.camber IS 'Computed camber at this station.';
COMMENT ON COLUMN pcu_design_results.deflection IS 'Computed deflection at this station.';
COMMENT ON COLUMN pcu_design_results.moment_demand IS 'Factored moment demand at this station.';
COMMENT ON COLUMN pcu_design_results.moment_capacity IS 'Moment capacity at this station.';
COMMENT ON COLUMN pcu_design_results.shear_demand IS 'Factored shear demand at this station.';
COMMENT ON COLUMN pcu_design_results.shear_capacity IS 'Shear capacity at this station.';
COMMENT ON COLUMN pcu_design_results.dc_ratio IS 'Governing demand/capacity ratio at this station.';
COMMENT ON COLUMN pcu_design_results.check_status IS 'Outcome of the design check.';
COMMENT ON COLUMN pcu_design_results.calculation_details IS 'Object-semantic JSONB detailing the design calculation.';

-- ############################################################################  [24_components]
CREATE TABLE IF NOT EXISTS rc_biaxial_column_designs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    module_instance_revision_id UUID NOT NULL REFERENCES module_instance_revisions(id) ON DELETE CASCADE,
    design_standard_id UUID REFERENCES engineering_standards(id) ON DELETE SET NULL,
    section_shape TEXT NOT NULL DEFAULT 'rectangular' CHECK (section_shape IN ('rectangular','circular')),
    section_width DOUBLE PRECISION CHECK (section_width IS NULL OR section_width >= 0),
    section_depth DOUBLE PRECISION CHECK (section_depth IS NULL OR section_depth >= 0),
    section_diameter DOUBLE PRECISION CHECK (section_diameter IS NULL OR section_diameter >= 0),
    column_length DOUBLE PRECISION CHECK (column_length IS NULL OR column_length >= 0),
    effective_length_x DOUBLE PRECISION CHECK (effective_length_x IS NULL OR effective_length_x > 0),
    effective_length_y DOUBLE PRECISION CHECK (effective_length_y IS NULL OR effective_length_y > 0),
    concrete_material_id UUID REFERENCES materials(id) ON DELETE SET NULL,
    reinforcement_material_id UUID REFERENCES materials(id) ON DELETE SET NULL,
    clear_cover DOUBLE PRECISION,
    tie_diameter DOUBLE PRECISION CHECK (tie_diameter IS NULL OR tie_diameter > 0),
    tie_spacing DOUBLE PRECISION,
    axial_load DOUBLE PRECISION,
    moment_x DOUBLE PRECISION,
    moment_y DOUBLE PRECISION,
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
    updated_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL
);
COMMENT ON TABLE rc_biaxial_column_designs IS 'Reinforced concrete biaxial column design definitions: section geometry, materials, confinement, and applied biaxial demands.';
COMMENT ON COLUMN rc_biaxial_column_designs.section_shape IS 'Column cross-section shape: rectangular or circular.';
COMMENT ON COLUMN rc_biaxial_column_designs.section_width IS 'Rectangular section width (gross dimension), engineering length.';
COMMENT ON COLUMN rc_biaxial_column_designs.section_depth IS 'Rectangular section depth (gross dimension), engineering length.';
COMMENT ON COLUMN rc_biaxial_column_designs.section_diameter IS 'Circular section gross diameter, engineering length.';
COMMENT ON COLUMN rc_biaxial_column_designs.column_length IS 'Unbraced/physical column length, engineering length.';
COMMENT ON COLUMN rc_biaxial_column_designs.effective_length_x IS 'Effective buckling length about the X axis.';
COMMENT ON COLUMN rc_biaxial_column_designs.effective_length_y IS 'Effective buckling length about the Y axis.';
COMMENT ON COLUMN rc_biaxial_column_designs.clear_cover IS 'Clear concrete cover to the transverse reinforcement.';
COMMENT ON COLUMN rc_biaxial_column_designs.tie_diameter IS 'Transverse tie / hoop bar diameter.';
COMMENT ON COLUMN rc_biaxial_column_designs.tie_spacing IS 'Center-to-center spacing of transverse ties along the column.';
COMMENT ON COLUMN rc_biaxial_column_designs.axial_load IS 'Governing factored axial load demand on the column.';
COMMENT ON COLUMN rc_biaxial_column_designs.moment_x IS 'Applied bending moment about the X axis.';
COMMENT ON COLUMN rc_biaxial_column_designs.moment_y IS 'Applied bending moment about the Y axis.';

CREATE TABLE IF NOT EXISTS rc_column_rebars (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    rc_biaxial_column_design_id UUID NOT NULL REFERENCES rc_biaxial_column_designs(id) ON DELETE CASCADE,
    bar_number INTEGER NOT NULL,
    bar_diameter DOUBLE PRECISION CHECK (bar_diameter IS NULL OR bar_diameter > 0),
    position_x DOUBLE PRECISION,
    position_y DOUBLE PRECISION,
    bar_area DOUBLE PRECISION CHECK (bar_area IS NULL OR bar_area > 0),
    is_corner_bar BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE rc_column_rebars IS 'Individual longitudinal reinforcing bars placed in an RC biaxial column section.';
COMMENT ON COLUMN rc_column_rebars.bar_number IS 'Ordinal index of the bar within the column section layout.';
COMMENT ON COLUMN rc_column_rebars.bar_diameter IS 'Nominal diameter of the longitudinal reinforcing bar.';
COMMENT ON COLUMN rc_column_rebars.position_x IS 'X coordinate of the bar centroid in the section local frame.';
COMMENT ON COLUMN rc_column_rebars.position_y IS 'Y coordinate of the bar centroid in the section local frame.';
COMMENT ON COLUMN rc_column_rebars.bar_area IS 'Cross-sectional area of the individual reinforcing bar.';
COMMENT ON COLUMN rc_column_rebars.is_corner_bar IS 'True if the bar is located at a section corner (governs confinement detailing).';

CREATE TABLE IF NOT EXISTS rc_biaxial_load_cases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    rc_biaxial_column_design_id UUID NOT NULL REFERENCES rc_biaxial_column_designs(id) ON DELETE CASCADE,
    load_case_code TEXT,
    axial_force DOUBLE PRECISION,
    moment_x DOUBLE PRECISION,
    moment_y DOUBLE PRECISION,
    load_factor DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE rc_biaxial_load_cases IS 'Factored biaxial demand combinations (P, Mx, My) evaluated against an RC column interaction surface.';
COMMENT ON COLUMN rc_biaxial_load_cases.axial_force IS 'Axial force demand for this load case (compression positive convention).';
COMMENT ON COLUMN rc_biaxial_load_cases.moment_x IS 'Bending moment demand about the X axis for this load case.';
COMMENT ON COLUMN rc_biaxial_load_cases.moment_y IS 'Bending moment demand about the Y axis for this load case.';
COMMENT ON COLUMN rc_biaxial_load_cases.load_factor IS 'Load factor applied to this load case in the design combination.';

CREATE TABLE IF NOT EXISTS rc_interaction_surfaces (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    rc_biaxial_column_design_id UUID NOT NULL REFERENCES rc_biaxial_column_designs(id) ON DELETE CASCADE,
    analysis_run_id UUID REFERENCES analysis_runs(id) ON DELETE SET NULL,
    surface_type TEXT NOT NULL DEFAULT 'nominal' CHECK (surface_type IN ('nominal','design','factored')),
    angle_increment DOUBLE PRECISION,
    axial_increment DOUBLE PRECISION,
    maximum_axial_capacity DOUBLE PRECISION,
    minimum_axial_capacity DOUBLE PRECISION,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE rc_interaction_surfaces IS 'Computed P-Mx-My biaxial interaction surface for an RC column design (nominal, design, or factored).';
COMMENT ON COLUMN rc_interaction_surfaces.surface_type IS 'Surface basis: nominal (unfactored), design (phi-reduced), or factored.';
COMMENT ON COLUMN rc_interaction_surfaces.angle_increment IS 'Neutral-axis angle sweep increment used to discretize the surface.';
COMMENT ON COLUMN rc_interaction_surfaces.axial_increment IS 'Axial-load increment used to discretize the surface.';
COMMENT ON COLUMN rc_interaction_surfaces.maximum_axial_capacity IS 'Maximum (pure compression) axial capacity of the surface.';
COMMENT ON COLUMN rc_interaction_surfaces.minimum_axial_capacity IS 'Minimum (pure tension) axial capacity of the surface.';

CREATE TABLE IF NOT EXISTS rc_interaction_surface_points (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    interaction_surface_id UUID NOT NULL REFERENCES rc_interaction_surfaces(id) ON DELETE CASCADE,
    point_number INTEGER NOT NULL,
    neutral_axis_angle DOUBLE PRECISION,
    neutral_axis_depth DOUBLE PRECISION,
    axial_capacity DOUBLE PRECISION,
    moment_capacity_x DOUBLE PRECISION,
    moment_capacity_y DOUBLE PRECISION,
    strain_state JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE rc_interaction_surface_points IS 'Discrete points (P, Mx, My) sampled on an RC column biaxial interaction surface.';
COMMENT ON COLUMN rc_interaction_surface_points.point_number IS 'Ordinal index of the sampled point on the interaction surface.';
COMMENT ON COLUMN rc_interaction_surface_points.neutral_axis_angle IS 'Orientation angle of the assumed neutral axis for this point.';
COMMENT ON COLUMN rc_interaction_surface_points.neutral_axis_depth IS 'Depth of the neutral axis from the extreme compression fibre for this point.';
COMMENT ON COLUMN rc_interaction_surface_points.axial_capacity IS 'Axial capacity at this point of the interaction surface.';
COMMENT ON COLUMN rc_interaction_surface_points.moment_capacity_x IS 'Moment capacity about the X axis at this surface point.';
COMMENT ON COLUMN rc_interaction_surface_points.moment_capacity_y IS 'Moment capacity about the Y axis at this surface point.';
COMMENT ON COLUMN rc_interaction_surface_points.strain_state IS 'Array/matrix-semantic JSONB capturing the fibre strain distribution at this point.';

CREATE TABLE IF NOT EXISTS rc_biaxial_design_results (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    rc_biaxial_column_design_id UUID NOT NULL REFERENCES rc_biaxial_column_designs(id) ON DELETE CASCADE,
    rc_biaxial_load_case_id UUID NOT NULL REFERENCES rc_biaxial_load_cases(id) ON DELETE CASCADE,
    interaction_surface_id UUID REFERENCES rc_interaction_surfaces(id) ON DELETE SET NULL,
    nominal_axial_capacity DOUBLE PRECISION CHECK (nominal_axial_capacity IS NULL OR nominal_axial_capacity >= 0),
    design_axial_capacity DOUBLE PRECISION CHECK (design_axial_capacity IS NULL OR design_axial_capacity >= 0),
    nominal_moment_x DOUBLE PRECISION,
    nominal_moment_y DOUBLE PRECISION,
    design_moment_x DOUBLE PRECISION,
    design_moment_y DOUBLE PRECISION,
    utilization_ratio DOUBLE PRECISION CHECK (utilization_ratio IS NULL OR utilization_ratio >= 0),
    governing_angle DOUBLE PRECISION,
    reinforcement_ratio DOUBLE PRECISION CHECK (reinforcement_ratio IS NULL OR reinforcement_ratio >= 0),
    check_status TEXT NOT NULL DEFAULT 'not_checked' CHECK (check_status IN ('pass','fail','warning','not_checked','not_applicable')),
    calculation_details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE rc_biaxial_design_results IS 'Per-load-case biaxial column design check results: capacities, utilization, and pass/fail status.';
COMMENT ON COLUMN rc_biaxial_design_results.nominal_axial_capacity IS 'Nominal (unfactored) axial capacity at the demand eccentricity.';
COMMENT ON COLUMN rc_biaxial_design_results.design_axial_capacity IS 'Design (phi-reduced) axial capacity at the demand eccentricity.';
COMMENT ON COLUMN rc_biaxial_design_results.nominal_moment_x IS 'Nominal moment capacity about the X axis at the demand point.';
COMMENT ON COLUMN rc_biaxial_design_results.nominal_moment_y IS 'Nominal moment capacity about the Y axis at the demand point.';
COMMENT ON COLUMN rc_biaxial_design_results.design_moment_x IS 'Design (phi-reduced) moment capacity about the X axis.';
COMMENT ON COLUMN rc_biaxial_design_results.design_moment_y IS 'Design (phi-reduced) moment capacity about the Y axis.';
COMMENT ON COLUMN rc_biaxial_design_results.utilization_ratio IS 'Demand-to-capacity (D/C) utilization ratio for this load case.';
COMMENT ON COLUMN rc_biaxial_design_results.governing_angle IS 'Neutral-axis angle that governs the controlling capacity for this load case.';
COMMENT ON COLUMN rc_biaxial_design_results.reinforcement_ratio IS 'Longitudinal reinforcement ratio (As/Ag) of the column section.';
COMMENT ON COLUMN rc_biaxial_design_results.check_status IS 'Outcome of the design check for this load case.';

CREATE TABLE IF NOT EXISTS steel_compression_designs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    module_instance_revision_id UUID NOT NULL REFERENCES module_instance_revisions(id) ON DELETE CASCADE,
    design_standard_id UUID REFERENCES engineering_standards(id) ON DELETE SET NULL,
    section_profile_id UUID REFERENCES section_profiles(id) ON DELETE SET NULL,
    material_id UUID REFERENCES materials(id) ON DELETE SET NULL,
    member_length DOUBLE PRECISION CHECK (member_length IS NULL OR member_length > 0),
    unbraced_length_x DOUBLE PRECISION CHECK (unbraced_length_x IS NULL OR unbraced_length_x > 0),
    unbraced_length_y DOUBLE PRECISION CHECK (unbraced_length_y IS NULL OR unbraced_length_y > 0),
    effective_length_factor_x DOUBLE PRECISION CHECK (effective_length_factor_x IS NULL OR effective_length_factor_x > 0),
    effective_length_factor_y DOUBLE PRECISION CHECK (effective_length_factor_y IS NULL OR effective_length_factor_y > 0),
    effective_length_factor_z DOUBLE PRECISION CHECK (effective_length_factor_z IS NULL OR effective_length_factor_z > 0),
    required_axial_strength DOUBLE PRECISION,
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
    updated_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL
);
COMMENT ON TABLE steel_compression_designs IS 'Steel compression member (column/strut) design definitions: section, material, lengths, and effective-length factors.';
COMMENT ON COLUMN steel_compression_designs.member_length IS 'Physical length of the compression member.';
COMMENT ON COLUMN steel_compression_designs.unbraced_length_x IS 'Unbraced length for buckling about the X axis.';
COMMENT ON COLUMN steel_compression_designs.unbraced_length_y IS 'Unbraced length for buckling about the Y axis.';
COMMENT ON COLUMN steel_compression_designs.effective_length_factor_x IS 'Effective length factor (K) about the X axis.';
COMMENT ON COLUMN steel_compression_designs.effective_length_factor_y IS 'Effective length factor (K) about the Y axis.';
COMMENT ON COLUMN steel_compression_designs.effective_length_factor_z IS 'Effective length factor (K) for the torsional/Z axis.';
COMMENT ON COLUMN steel_compression_designs.required_axial_strength IS 'Required factored axial compressive strength (demand).';

CREATE TABLE IF NOT EXISTS steel_buckling_checks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    steel_compression_design_id UUID NOT NULL REFERENCES steel_compression_designs(id) ON DELETE CASCADE,
    buckling_axis TEXT NOT NULL CHECK (buckling_axis IN ('x','y','z','torsional','flexural_torsional','local')),
    effective_length DOUBLE PRECISION,
    radius_of_gyration DOUBLE PRECISION,
    slenderness_ratio DOUBLE PRECISION,
    elastic_buckling_stress DOUBLE PRECISION,
    critical_stress DOUBLE PRECISION,
    nominal_capacity DOUBLE PRECISION CHECK (nominal_capacity IS NULL OR nominal_capacity >= 0),
    resistance_factor DOUBLE PRECISION,
    design_capacity DOUBLE PRECISION CHECK (design_capacity IS NULL OR design_capacity >= 0),
    required_strength DOUBLE PRECISION,
    dc_ratio DOUBLE PRECISION CHECK (dc_ratio IS NULL OR dc_ratio >= 0),
    buckling_mode TEXT,
    check_status TEXT NOT NULL DEFAULT 'not_checked' CHECK (check_status IN ('pass','fail','warning','not_checked','not_applicable')),
    equation_reference TEXT,
    calculation_details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE steel_buckling_checks IS 'Per-buckling-mode capacity checks for a steel compression member (flexural, torsional, flexural-torsional, local).';
COMMENT ON COLUMN steel_buckling_checks.buckling_axis IS 'Buckling axis/mode being evaluated.';
COMMENT ON COLUMN steel_buckling_checks.effective_length IS 'Effective (KL) length used for this buckling check.';
COMMENT ON COLUMN steel_buckling_checks.radius_of_gyration IS 'Radius of gyration of the section about the relevant axis.';
COMMENT ON COLUMN steel_buckling_checks.slenderness_ratio IS 'Slenderness ratio (KL/r) for this buckling mode.';
COMMENT ON COLUMN steel_buckling_checks.elastic_buckling_stress IS 'Elastic (Euler) critical buckling stress, Fe.';
COMMENT ON COLUMN steel_buckling_checks.critical_stress IS 'Critical (inelastic) buckling stress, Fcr.';
COMMENT ON COLUMN steel_buckling_checks.nominal_capacity IS 'Nominal compressive strength for this buckling mode.';
COMMENT ON COLUMN steel_buckling_checks.resistance_factor IS 'Resistance/strength reduction factor applied (phi or 1/omega).';
COMMENT ON COLUMN steel_buckling_checks.design_capacity IS 'Design (factored) compressive capacity for this buckling mode.';
COMMENT ON COLUMN steel_buckling_checks.required_strength IS 'Required axial strength (demand) compared against this mode.';
COMMENT ON COLUMN steel_buckling_checks.dc_ratio IS 'Demand-to-capacity (D/C) ratio for this buckling mode.';
COMMENT ON COLUMN steel_buckling_checks.buckling_mode IS 'Descriptive label of the governing buckling mode.';
COMMENT ON COLUMN steel_buckling_checks.check_status IS 'Outcome of this buckling check.';
COMMENT ON COLUMN steel_buckling_checks.equation_reference IS 'Code clause/equation reference used for this check.';

CREATE TABLE IF NOT EXISTS steel_compression_design_results (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    steel_compression_design_id UUID NOT NULL REFERENCES steel_compression_designs(id) ON DELETE CASCADE,
    governing_axis TEXT,
    governing_slenderness DOUBLE PRECISION,
    nominal_capacity DOUBLE PRECISION CHECK (nominal_capacity IS NULL OR nominal_capacity >= 0),
    design_capacity DOUBLE PRECISION CHECK (design_capacity IS NULL OR design_capacity >= 0),
    required_strength DOUBLE PRECISION,
    dc_ratio DOUBLE PRECISION CHECK (dc_ratio IS NULL OR dc_ratio >= 0),
    local_buckling_status TEXT,
    global_buckling_status TEXT,
    overall_status TEXT NOT NULL DEFAULT 'not_checked' CHECK (overall_status IN ('pass','fail','warning','not_checked','not_applicable')),
    summary JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE steel_compression_design_results IS 'Governing summary result of a steel compression member design across all evaluated buckling modes.';
COMMENT ON COLUMN steel_compression_design_results.governing_axis IS 'Axis/mode that governs the member compressive capacity.';
COMMENT ON COLUMN steel_compression_design_results.governing_slenderness IS 'Slenderness ratio (KL/r) of the governing buckling mode.';
COMMENT ON COLUMN steel_compression_design_results.nominal_capacity IS 'Governing nominal compressive strength of the member.';
COMMENT ON COLUMN steel_compression_design_results.design_capacity IS 'Governing design (factored) compressive capacity of the member.';
COMMENT ON COLUMN steel_compression_design_results.required_strength IS 'Required axial strength (demand) on the member.';
COMMENT ON COLUMN steel_compression_design_results.dc_ratio IS 'Governing demand-to-capacity (D/C) ratio for the member.';
COMMENT ON COLUMN steel_compression_design_results.local_buckling_status IS 'Local (element slenderness) buckling check status descriptor.';
COMMENT ON COLUMN steel_compression_design_results.global_buckling_status IS 'Global (member) buckling check status descriptor.';
COMMENT ON COLUMN steel_compression_design_results.overall_status IS 'Overall design outcome for the compression member.';

-- ############################################################################  [25_warehouse]
CREATE TABLE IF NOT EXISTS warehouse_models (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    module_instance_revision_id UUID NOT NULL REFERENCES module_instance_revisions(id) ON DELETE CASCADE,
    structural_model_id UUID REFERENCES structural_models(id) ON DELETE SET NULL,
    warehouse_code TEXT,
    length DOUBLE PRECISION CHECK (length IS NULL OR length >= 0),
    width DOUBLE PRECISION CHECK (width IS NULL OR width >= 0),
    eave_height DOUBLE PRECISION,
    ridge_height DOUBLE PRECISION,
    roof_slope DOUBLE PRECISION,
    number_of_bays INTEGER CHECK (number_of_bays IS NULL OR number_of_bays > 0),
    bay_spacing DOUBLE PRECISION,
    number_of_frames INTEGER CHECK (number_of_frames IS NULL OR number_of_frames > 0),
    frame_spacing DOUBLE PRECISION,
    building_system TEXT NOT NULL DEFAULT 'portal_frame' CHECK (building_system IN ('portal_frame','truss_roof','multi_span_portal','lean_to','custom')),
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
    updated_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL
);
COMMENT ON TABLE warehouse_models IS 'Industrial warehouse / steel building models (portal frame, truss roof, etc.) belonging to a project module instance revision.';
COMMENT ON COLUMN warehouse_models.eave_height IS 'Height from base to eave (top of column / start of roof slope).';
COMMENT ON COLUMN warehouse_models.ridge_height IS 'Height from base to roof ridge (apex).';
COMMENT ON COLUMN warehouse_models.roof_slope IS 'Roof pitch/slope (rise over run or angle, per model units).';
COMMENT ON COLUMN warehouse_models.number_of_bays IS 'Number of longitudinal bays between transverse frames.';
COMMENT ON COLUMN warehouse_models.bay_spacing IS 'Centre-to-centre spacing between bays.';
COMMENT ON COLUMN warehouse_models.number_of_frames IS 'Number of transverse (portal/truss) frames.';
COMMENT ON COLUMN warehouse_models.frame_spacing IS 'Centre-to-centre spacing between transverse frames.';
COMMENT ON COLUMN warehouse_models.building_system IS 'Lateral/gravity framing system type for the building.';

CREATE TABLE IF NOT EXISTS warehouse_grid_lines (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    warehouse_model_id UUID NOT NULL REFERENCES warehouse_models(id) ON DELETE CASCADE,
    grid_axis TEXT NOT NULL CHECK (grid_axis IN ('X','Y','Z')),
    grid_label TEXT,
    grid_order INTEGER,
    coordinate_value DOUBLE PRECISION,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE warehouse_grid_lines IS 'Reference grid lines defining the warehouse layout per axis.';
COMMENT ON COLUMN warehouse_grid_lines.grid_axis IS 'Axis the grid line belongs to (X, Y, or Z).';
COMMENT ON COLUMN warehouse_grid_lines.grid_order IS 'Ordering index of the grid line along its axis.';
COMMENT ON COLUMN warehouse_grid_lines.coordinate_value IS 'Coordinate position of the grid line along its axis.';

CREATE TABLE IF NOT EXISTS warehouse_levels (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    warehouse_model_id UUID NOT NULL REFERENCES warehouse_models(id) ON DELETE CASCADE,
    level_code TEXT,
    name TEXT,
    elevation DOUBLE PRECISION,
    level_type TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE warehouse_levels IS 'Vertical reference levels (floors, eave, ridge, etc.) of a warehouse model.';
COMMENT ON COLUMN warehouse_levels.elevation IS 'Elevation of the level relative to the model datum.';
COMMENT ON COLUMN warehouse_levels.level_type IS 'Semantic type of the level (e.g. base, mezzanine, eave, ridge).';

CREATE TABLE IF NOT EXISTS warehouse_member_groups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    warehouse_model_id UUID NOT NULL REFERENCES warehouse_models(id) ON DELETE CASCADE,
    group_code TEXT,
    name TEXT,
    member_type TEXT NOT NULL CHECK (member_type IN ('column','rafter','haunch','tie_beam','roof_bracing','wall_bracing','purlin','girt','sag_rod','base_plate','anchor_bolt')),
    section_profile_id UUID REFERENCES section_profiles(id) ON DELETE SET NULL,
    material_id UUID REFERENCES materials(id) ON DELETE SET NULL,
    design_parameters JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE warehouse_member_groups IS 'Groups of structural members sharing a member type, section and material for warehouse design.';
COMMENT ON COLUMN warehouse_member_groups.member_type IS 'Structural role of members in this group.';
COMMENT ON COLUMN warehouse_member_groups.design_parameters IS 'Design parameters/overrides applied to the member group (effective lengths, factors, etc.).';

CREATE TABLE IF NOT EXISTS warehouse_frames (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    warehouse_model_id UUID NOT NULL REFERENCES warehouse_models(id) ON DELETE CASCADE,
    frame_number INTEGER NOT NULL,
    grid_position TEXT,
    frame_type TEXT,
    span_width DOUBLE PRECISION,
    column_height DOUBLE PRECISION,
    roof_slope DOUBLE PRECISION,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (warehouse_model_id, frame_number)
);
COMMENT ON TABLE warehouse_frames IS 'Individual transverse frames (portal/truss) of a warehouse model.';
COMMENT ON COLUMN warehouse_frames.frame_number IS 'Sequential frame number, unique within the warehouse model.';
COMMENT ON COLUMN warehouse_frames.span_width IS 'Clear span width of the frame.';
COMMENT ON COLUMN warehouse_frames.column_height IS 'Column height of the frame (base to eave).';
COMMENT ON COLUMN warehouse_frames.roof_slope IS 'Roof slope of this frame (may differ per frame).';

CREATE TABLE IF NOT EXISTS warehouse_bracing_systems (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    warehouse_model_id UUID NOT NULL REFERENCES warehouse_models(id) ON DELETE CASCADE,
    bracing_type TEXT,
    location_type TEXT,
    start_grid TEXT,
    end_grid TEXT,
    section_profile_id UUID REFERENCES section_profiles(id) ON DELETE SET NULL,
    configuration TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE warehouse_bracing_systems IS 'Bracing systems (roof/wall) providing lateral stability to the warehouse.';
COMMENT ON COLUMN warehouse_bracing_systems.location_type IS 'Where the bracing is located (e.g. roof, wall, end bay).';
COMMENT ON COLUMN warehouse_bracing_systems.configuration IS 'Geometric configuration of the bracing (e.g. X, K, diagonal).';

CREATE TABLE IF NOT EXISTS warehouse_secondary_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    warehouse_model_id UUID NOT NULL REFERENCES warehouse_models(id) ON DELETE CASCADE,
    member_type TEXT NOT NULL CHECK (member_type IN ('purlin','girt','sag_rod','eave_strut','roof_bracing','wall_bracing')),
    member_code TEXT,
    section_profile_id UUID REFERENCES section_profiles(id) ON DELETE SET NULL,
    spacing DOUBLE PRECISION,
    span DOUBLE PRECISION,
    orientation TEXT,
    properties JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE warehouse_secondary_members IS 'Secondary steel members (purlins, girts, sag rods, etc.) of the warehouse.';
COMMENT ON COLUMN warehouse_secondary_members.member_type IS 'Type of secondary member.';
COMMENT ON COLUMN warehouse_secondary_members.spacing IS 'Centre-to-centre spacing of the secondary members.';
COMMENT ON COLUMN warehouse_secondary_members.span IS 'Span length of an individual secondary member.';

CREATE TABLE IF NOT EXISTS warehouse_load_zones (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    warehouse_model_id UUID NOT NULL REFERENCES warehouse_models(id) ON DELETE CASCADE,
    load_case_id UUID NOT NULL REFERENCES load_cases(id) ON DELETE CASCADE,
    zone_code TEXT,
    surface_type TEXT,
    start_grid TEXT,
    end_grid TEXT,
    pressure DOUBLE PRECISION,
    direction TEXT,
    distribution_data JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE warehouse_load_zones IS 'Surface load zones (wind/snow/live pressure regions) mapped to a load case.';
COMMENT ON COLUMN warehouse_load_zones.surface_type IS 'Surface the zone applies to (e.g. roof, wall, canopy).';
COMMENT ON COLUMN warehouse_load_zones.pressure IS 'Applied surface pressure over the zone.';
COMMENT ON COLUMN warehouse_load_zones.distribution_data IS 'Spatial distribution data of the load over the zone.';

CREATE TABLE IF NOT EXISTS warehouse_design_results (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    analysis_run_id UUID NOT NULL REFERENCES analysis_runs(id) ON DELETE CASCADE,
    warehouse_model_id UUID NOT NULL REFERENCES warehouse_models(id) ON DELETE CASCADE,
    structural_element_id UUID REFERENCES structural_elements(id) ON DELETE SET NULL,
    check_category TEXT,
    required_strength DOUBLE PRECISION,
    design_capacity DOUBLE PRECISION CHECK (design_capacity IS NULL OR design_capacity >= 0),
    dc_ratio DOUBLE PRECISION CHECK (dc_ratio IS NULL OR dc_ratio >= 0),
    displacement DOUBLE PRECISION,
    allowable_displacement DOUBLE PRECISION,
    drift_ratio DOUBLE PRECISION,
    allowable_drift_ratio DOUBLE PRECISION,
    governing_load_combination TEXT,
    check_status TEXT NOT NULL DEFAULT 'not_checked' CHECK (check_status IN ('pass','fail','warning','not_checked','not_applicable')),
    calculation_details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE warehouse_design_results IS 'Per-element/category design check results for a warehouse analysis run.';
COMMENT ON COLUMN warehouse_design_results.required_strength IS 'Required (demand) strength for the governing combination.';
COMMENT ON COLUMN warehouse_design_results.design_capacity IS 'Design (factored) capacity of the element/check.';
COMMENT ON COLUMN warehouse_design_results.dc_ratio IS 'Demand-to-capacity (utilization) ratio.';
COMMENT ON COLUMN warehouse_design_results.drift_ratio IS 'Computed lateral drift ratio.';
COMMENT ON COLUMN warehouse_design_results.allowable_drift_ratio IS 'Code-allowable lateral drift ratio limit.';
COMMENT ON COLUMN warehouse_design_results.check_status IS 'Overall result status of the design check.';

-- ############################################################################  [26_bim_design_files]
-- ============================================================================
-- 26_bim_design_files.sql
-- BIM models/elements, visualization states, design check sets/items,
-- files, exports, reports.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- bim_models
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bim_models (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    module_instance_revision_id UUID REFERENCES module_instance_revisions(id) ON DELETE SET NULL,
    model_code TEXT,
    name TEXT,
    discipline TEXT,
    coordinate_system TEXT,
    origin_x DOUBLE PRECISION,
    origin_y DOUBLE PRECISION,
    origin_z DOUBLE PRECISION,
    north_angle DOUBLE PRECISION,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','published','archived')),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
    updated_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL
);
COMMENT ON TABLE bim_models IS 'BIM (Building Information Model) container for a project, grouping 3D coordination/IFC elements with a defined coordinate system and origin.';
COMMENT ON COLUMN bim_models.discipline IS 'BIM discipline (e.g. structural, architectural, MEP).';
COMMENT ON COLUMN bim_models.coordinate_system IS 'Name/identifier of the model coordinate reference system.';
COMMENT ON COLUMN bim_models.origin_x IS 'X coordinate of the model origin (project base point).';
COMMENT ON COLUMN bim_models.origin_y IS 'Y coordinate of the model origin (project base point).';
COMMENT ON COLUMN bim_models.origin_z IS 'Z coordinate of the model origin (project base point).';
COMMENT ON COLUMN bim_models.north_angle IS 'Rotation angle from project north to true north, in degrees.';
COMMENT ON COLUMN bim_models.status IS 'Lifecycle status of the BIM model: draft, active, published, archived.';

-- ----------------------------------------------------------------------------
-- bim_elements
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bim_elements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bim_model_id UUID NOT NULL REFERENCES bim_models(id) ON DELETE CASCADE,
    parent_element_id UUID REFERENCES bim_elements(id) ON DELETE SET NULL,
    element_code TEXT,
    global_id TEXT,
    element_type TEXT,
    name TEXT,
    material_id UUID REFERENCES materials(id) ON DELETE SET NULL,
    section_profile_id UUID REFERENCES section_profiles(id) ON DELETE SET NULL,
    geometry_type TEXT,
    geometry_data JSONB,
    placement_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    property_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    ifc_class TEXT,
    ifc_global_id TEXT,
    is_structural BOOLEAN NOT NULL DEFAULT true,
    is_visible BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE bim_elements IS 'Individual BIM element belonging to a bim_model, optionally nested under a parent element, with geometry, placement and IFC mapping.';
COMMENT ON COLUMN bim_elements.parent_element_id IS 'Self-reference to the containing/aggregating BIM element (assembly hierarchy).';
COMMENT ON COLUMN bim_elements.global_id IS 'Stable globally-unique element identifier used across exchanges.';
COMMENT ON COLUMN bim_elements.geometry_type IS 'Geometry representation kind (e.g. swept_solid, brep, mesh, bounding_box).';
COMMENT ON COLUMN bim_elements.geometry_data IS 'Raw geometry definition payload (array/matrix-semantic JSONB).';
COMMENT ON COLUMN bim_elements.placement_data IS 'Local/global placement transform of the element (object-semantic JSONB).';
COMMENT ON COLUMN bim_elements.property_data IS 'Arbitrary element property sets (object-semantic JSONB).';
COMMENT ON COLUMN bim_elements.ifc_class IS 'IFC entity class name for the element (e.g. IfcBeam, IfcColumn).';
COMMENT ON COLUMN bim_elements.ifc_global_id IS 'IFC GlobalId (22-character compressed GUID) for the element.';
COMMENT ON COLUMN bim_elements.is_structural IS 'True when the element participates in the structural system.';
COMMENT ON COLUMN bim_elements.is_visible IS 'Default visibility flag for the element in viewers.';

-- ----------------------------------------------------------------------------
-- visualization_states
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS visualization_states (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    module_instance_revision_id UUID REFERENCES module_instance_revisions(id) ON DELETE SET NULL,
    analysis_run_id UUID REFERENCES analysis_runs(id) ON DELETE SET NULL,
    name TEXT,
    view_type TEXT CHECK (view_type IS NULL OR view_type IN ('plan','elevation','isometric','perspective','custom')),
    camera_position JSONB NOT NULL DEFAULT '{}'::jsonb,
    camera_target JSONB NOT NULL DEFAULT '{}'::jsonb,
    display_mode TEXT CHECK (display_mode IS NULL OR display_mode IN ('wireframe','shaded','solid','transparent','deformed','contour')),
    result_component TEXT,
    load_case_or_combination TEXT,
    deformation_scale DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    legend_settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    visibility_settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
    updated_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL
);
COMMENT ON TABLE visualization_states IS 'Saved 3D/2D viewer state for a project: camera, display mode, result component and visibility settings, optionally tied to an analysis run.';
COMMENT ON COLUMN visualization_states.view_type IS 'View orientation kind: plan, elevation, isometric, perspective, custom.';
COMMENT ON COLUMN visualization_states.camera_position IS 'Camera eye position (object-semantic JSONB).';
COMMENT ON COLUMN visualization_states.camera_target IS 'Camera look-at/target point (object-semantic JSONB).';
COMMENT ON COLUMN visualization_states.display_mode IS 'Rendering mode: wireframe, shaded, solid, transparent, deformed, contour.';
COMMENT ON COLUMN visualization_states.result_component IS 'Result component being visualized (e.g. displacement, axial_force, stress).';
COMMENT ON COLUMN visualization_states.load_case_or_combination IS 'Identifier of the load case or combination whose results are displayed.';
COMMENT ON COLUMN visualization_states.deformation_scale IS 'Multiplier applied to displacements when rendering the deformed shape.';
COMMENT ON COLUMN visualization_states.legend_settings IS 'Color legend/contour configuration (object-semantic JSONB).';
COMMENT ON COLUMN visualization_states.visibility_settings IS 'Per-category/element visibility configuration (object-semantic JSONB).';

-- ----------------------------------------------------------------------------
-- design_check_sets
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS design_check_sets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    module_instance_revision_id UUID NOT NULL REFERENCES module_instance_revisions(id) ON DELETE CASCADE,
    analysis_run_id UUID REFERENCES analysis_runs(id) ON DELETE SET NULL,
    name TEXT,
    design_standard_id UUID REFERENCES engineering_standards(id) ON DELETE SET NULL,
    limit_state TEXT NOT NULL DEFAULT 'ultimate' CHECK (limit_state IN ('ultimate','service','strength','extreme','fatigue','construction')),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','running','completed','reviewed','approved','failed')),
    requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
    reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
    summary JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
    updated_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL
);
COMMENT ON TABLE design_check_sets IS 'A grouped run of design code checks for a project/module revision against a design standard and limit state, with review/approval workflow.';
COMMENT ON COLUMN design_check_sets.limit_state IS 'Limit state evaluated: ultimate, service, strength, extreme, fatigue, construction.';
COMMENT ON COLUMN design_check_sets.status IS 'Workflow status: draft, running, completed, reviewed, approved, failed.';
COMMENT ON COLUMN design_check_sets.requested_by IS 'User who requested the design check run.';
COMMENT ON COLUMN design_check_sets.reviewed_by IS 'User who reviewed the design check set.';
COMMENT ON COLUMN design_check_sets.approved_by IS 'User who approved the design check set.';
COMMENT ON COLUMN design_check_sets.summary IS 'Aggregated pass/fail summary of the check set (object-semantic JSONB).';

-- ----------------------------------------------------------------------------
-- design_check_items
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS design_check_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    design_check_set_id UUID NOT NULL REFERENCES design_check_sets(id) ON DELETE CASCADE,
    structural_element_id UUID REFERENCES structural_elements(id) ON DELETE SET NULL,
    entity_type TEXT,
    entity_id UUID,
    check_code TEXT,
    check_name TEXT,
    check_category TEXT CHECK (check_category IS NULL OR check_category IN ('axial','flexure','shear','torsion','interaction','buckling','slenderness','deflection','drift','stress','prestress','serviceability','ultimate','local_buckling','global_buckling','reinforcement')),
    station DOUBLE PRECISION CHECK (station IS NULL OR station >= 0),
    demand_value DOUBLE PRECISION,
    capacity_value DOUBLE PRECISION CHECK (capacity_value IS NULL OR capacity_value >= 0),
    dc_ratio DOUBLE PRECISION CHECK (dc_ratio IS NULL OR dc_ratio >= 0),
    allowable_ratio DOUBLE PRECISION CHECK (allowable_ratio IS NULL OR allowable_ratio > 0),
    unit_id UUID REFERENCES unit_definitions(id) ON DELETE SET NULL,
    check_status TEXT NOT NULL DEFAULT 'not_checked' CHECK (check_status IN ('pass','fail','warning','not_checked','not_applicable')),
    equation_reference TEXT,
    calculation_details JSONB NOT NULL DEFAULT '{}'::jsonb,
    governing_combination TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE design_check_items IS 'Individual design code check result within a design_check_set, capturing demand, capacity, D/C ratio and pass/fail status for a given entity/location.';
COMMENT ON COLUMN design_check_items.structural_element_id IS 'Structural element this check applies to, when applicable.';
COMMENT ON COLUMN design_check_items.entity_type IS 'Type of the checked entity when not a structural_element (polymorphic reference).';
COMMENT ON COLUMN design_check_items.entity_id IS 'Identifier of the checked entity for the given entity_type (polymorphic reference, no FK).';
COMMENT ON COLUMN design_check_items.check_category IS 'Category of the design check (e.g. axial, flexure, shear, buckling, deflection).';
COMMENT ON COLUMN design_check_items.station IS 'Longitudinal station/location along the member where the check is evaluated.';
COMMENT ON COLUMN design_check_items.demand_value IS 'Demand (required strength/effect) value for the check.';
COMMENT ON COLUMN design_check_items.capacity_value IS 'Capacity (available strength/resistance) value for the check.';
COMMENT ON COLUMN design_check_items.dc_ratio IS 'Demand-to-capacity (utilization) ratio for the check.';
COMMENT ON COLUMN design_check_items.allowable_ratio IS 'Allowable/limiting D/C ratio threshold used to judge the check.';
COMMENT ON COLUMN design_check_items.equation_reference IS 'Code clause/equation reference governing this check.';
COMMENT ON COLUMN design_check_items.calculation_details IS 'Detailed calculation breakdown for the check (object-semantic JSONB).';
COMMENT ON COLUMN design_check_items.governing_combination IS 'Load combination that governs this check.';

-- ----------------------------------------------------------------------------
-- files
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS files (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
    uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
    original_name TEXT,
    stored_name TEXT,
    file_extension TEXT,
    mime_type TEXT,
    file_size BIGINT CHECK (file_size IS NULL OR file_size >= 0),
    storage_provider TEXT,
    storage_bucket TEXT,
    storage_key TEXT,
    public_url TEXT,
    checksum_sha256 TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ,
    created_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
    updated_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL
);
COMMENT ON TABLE files IS 'Stored file/object metadata owned by an organization (optionally scoped to a project), referencing an external object store via provider/bucket/key.';
COMMENT ON COLUMN files.uploaded_by IS 'User who uploaded the file.';
COMMENT ON COLUMN files.original_name IS 'Original client-supplied filename.';
COMMENT ON COLUMN files.stored_name IS 'Name under which the object is stored.';
COMMENT ON COLUMN files.file_size IS 'Size of the stored file in bytes.';
COMMENT ON COLUMN files.storage_provider IS 'Object storage backend identifier (e.g. s3, gcs, supabase).';
COMMENT ON COLUMN files.storage_bucket IS 'Storage bucket/container name.';
COMMENT ON COLUMN files.storage_key IS 'Object key/path within the storage bucket.';
COMMENT ON COLUMN files.public_url IS 'Public access URL when the object is publicly exposed.';
COMMENT ON COLUMN files.checksum_sha256 IS 'SHA-256 checksum of the file contents for integrity verification.';
COMMENT ON COLUMN files.metadata IS 'Arbitrary file metadata (object-semantic JSONB).';
COMMENT ON COLUMN files.deleted_at IS 'Soft-delete timestamp; NULL when the file is active.';

-- ----------------------------------------------------------------------------
-- exports
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS exports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    module_instance_revision_id UUID REFERENCES module_instance_revisions(id) ON DELETE SET NULL,
    analysis_run_id UUID REFERENCES analysis_runs(id) ON DELETE SET NULL,
    export_type TEXT NOT NULL CHECK (export_type IN ('PDF','HTML','CSV','XLSX','JSON','IFC','DXF','OBJ','GLTF','solver_input','solver_output')),
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','processing','completed','failed','cancelled')),
    requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
    file_id UUID REFERENCES files(id) ON DELETE SET NULL,
    options JSONB NOT NULL DEFAULT '{}'::jsonb,
    error_message TEXT,
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
    updated_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
    CHECK (completed_at IS NULL OR started_at IS NULL OR completed_at >= started_at)
);
COMMENT ON TABLE exports IS 'Export/generation job that produces an artifact (report, drawing, model exchange, solver I/O) for a project, tracking status and the resulting file.';
COMMENT ON COLUMN exports.export_type IS 'Output format/kind: PDF, HTML, CSV, XLSX, JSON, IFC, DXF, OBJ, GLTF, solver_input, solver_output.';
COMMENT ON COLUMN exports.status IS 'Job status: queued, processing, completed, failed, cancelled.';
COMMENT ON COLUMN exports.requested_by IS 'User who requested the export.';
COMMENT ON COLUMN exports.file_id IS 'Resulting file produced by the export job, when completed.';
COMMENT ON COLUMN exports.options IS 'Export configuration/options (object-semantic JSONB).';
COMMENT ON COLUMN exports.error_message IS 'Failure detail when the export status is failed.';
COMMENT ON COLUMN exports.started_at IS 'Timestamp the export job started processing.';
COMMENT ON COLUMN exports.completed_at IS 'Timestamp the export job finished; must be >= started_at when both set.';

-- ----------------------------------------------------------------------------
-- reports
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    module_instance_revision_id UUID REFERENCES module_instance_revisions(id) ON DELETE SET NULL,
    analysis_run_id UUID REFERENCES analysis_runs(id) ON DELETE SET NULL,
    design_check_set_id UUID REFERENCES design_check_sets(id) ON DELETE SET NULL,
    report_code TEXT,
    title TEXT,
    report_type TEXT,
    revision_number INTEGER NOT NULL DEFAULT 1 CHECK (revision_number > 0),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','generating','generated','approved','archived','failed')),
    template_name TEXT,
    file_id UUID REFERENCES files(id) ON DELETE SET NULL,
    report_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    generated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    generated_at TIMESTAMPTZ,
    approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
    approved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
    updated_by UUID DEFAULT current_app_user_id() REFERENCES users(id) ON DELETE SET NULL,
    CHECK (approved_at IS NULL OR approved_at >= created_at)
);
COMMENT ON TABLE reports IS 'Generated engineering report for a project, optionally tied to an analysis run and/or design check set, with revision and approval tracking.';
COMMENT ON COLUMN reports.report_type IS 'Type/category of the report (e.g. design_report, analysis_report, summary).';
COMMENT ON COLUMN reports.revision_number IS 'Revision number of the report; must be greater than zero.';
COMMENT ON COLUMN reports.status IS 'Lifecycle status: draft, generating, generated, approved, archived, failed.';
COMMENT ON COLUMN reports.template_name IS 'Name of the report template used for generation.';
COMMENT ON COLUMN reports.file_id IS 'Generated report file artifact.';
COMMENT ON COLUMN reports.report_data IS 'Structured content/data backing the report (object-semantic JSONB).';
COMMENT ON COLUMN reports.generated_by IS 'User who generated the report.';
COMMENT ON COLUMN reports.generated_at IS 'Timestamp the report was generated.';
COMMENT ON COLUMN reports.approved_by IS 'User who approved the report.';
COMMENT ON COLUMN reports.approved_at IS 'Timestamp the report was approved; must be >= created_at when set.';

-- ############################################################################  [27_audit]
CREATE TABLE IF NOT EXISTS audit_logs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organization_id UUID,
    user_id UUID,
    project_id UUID,
    table_name TEXT NOT NULL,
    record_id UUID,
    operation TEXT NOT NULL CHECK (operation IN ('INSERT', 'UPDATE', 'DELETE')),
    old_data JSONB,
    new_data JSONB,
    ip_address TEXT,
    user_agent TEXT,
    request_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE audit_logs IS 'Append-only historical audit trail of INSERT/UPDATE/DELETE operations across business tables; written by the write_audit_log SECURITY DEFINER trigger. Intentionally has NO foreign keys so it can retain references to deleted rows.';
COMMENT ON COLUMN audit_logs.organization_id IS 'Owning organization of the audited row at the time of the operation; no FK so the log survives organization deletion.';
COMMENT ON COLUMN audit_logs.user_id IS 'Application user who performed the operation (from current_app_user_id()); no FK so the log survives user deletion.';
COMMENT ON COLUMN audit_logs.project_id IS 'Owning project of the audited row at the time of the operation; no FK so the log survives project deletion.';
COMMENT ON COLUMN audit_logs.table_name IS 'Name of the table on which the operation occurred.';
COMMENT ON COLUMN audit_logs.record_id IS 'Primary key (UUID) of the affected row in table_name; no FK because the referenced row may have been deleted.';
COMMENT ON COLUMN audit_logs.operation IS 'Type of DML operation: one of INSERT, UPDATE, DELETE.';
COMMENT ON COLUMN audit_logs.old_data IS 'Row image (as JSONB) before the operation; NULL for INSERT.';
COMMENT ON COLUMN audit_logs.new_data IS 'Row image (as JSONB) after the operation; NULL for DELETE.';
COMMENT ON COLUMN audit_logs.ip_address IS 'Client IP address associated with the request, when available.';
COMMENT ON COLUMN audit_logs.user_agent IS 'Client user-agent string associated with the request, when available.';
COMMENT ON COLUMN audit_logs.request_id IS 'Correlation/request identifier for tracing the originating request.';
COMMENT ON COLUMN audit_logs.created_at IS 'Timestamp when the audit entry was recorded (append-only; no updated_at).';

-- ############################################################################  [30_circular_fk]
-- ============================================================================
-- 30  Deferred (circular) foreign keys — added after both tables exist.
-- ============================================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'project_module_instances_current_revision_id_fkey'
  ) THEN
    ALTER TABLE project_module_instances
      ADD CONSTRAINT project_module_instances_current_revision_id_fkey
      FOREIGN KEY (current_revision_id)
      REFERENCES module_instance_revisions(id) ON DELETE SET NULL;
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'scbd_models_default_geometry_variant_id_fkey'
  ) THEN
    ALTER TABLE scbd_models
      ADD CONSTRAINT scbd_models_default_geometry_variant_id_fkey
      FOREIGN KEY (default_geometry_variant_id)
      REFERENCES scbd_geometry_variants(id) ON DELETE SET NULL;
  END IF;
END
$$;

-- ############################################################################  [31_triggers]
-- updated_at maintenance triggers (set_updated_at) on every table with an updated_at column
DROP TRIGGER IF EXISTS trg_set_updated_at ON users;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON organizations;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON organizations FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON organization_members;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON organization_members FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON unit_definitions;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON unit_definitions FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON engineering_standards;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON engineering_standards FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON material_categories;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON material_categories FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON materials;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON materials FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON section_categories;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON section_categories FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON section_profiles;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON section_profiles FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON module_categories;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON module_categories FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON engineering_modules;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON engineering_modules FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON module_capabilities;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON module_capabilities FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON engineering_module_capabilities;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON engineering_module_capabilities FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON module_versions;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON module_versions FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON module_parameter_definitions;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON module_parameter_definitions FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON projects;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON projects FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON project_members;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON project_members FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON project_module_instances;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON project_module_instances FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON module_instance_revisions;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON module_instance_revisions FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON module_instance_parameters;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON module_instance_parameters FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON structural_models;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON structural_models FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON structural_nodes;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON structural_nodes FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON structural_elements;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON structural_elements FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON structural_element_nodes;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON structural_element_nodes FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON supports;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON supports FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON element_releases;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON element_releases FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON load_cases;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON load_cases FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON load_combinations;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON load_combinations FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON load_combination_items;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON load_combination_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON nodal_loads;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON nodal_loads FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON element_loads;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON element_loads FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON analysis_runs;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON analysis_runs FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON analysis_run_cases;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON analysis_run_cases FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON calculation_steps;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON calculation_steps FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON analysis_matrices;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON analysis_matrices FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON internal_force_diagram_points;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON internal_force_diagram_points FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON analysis_messages;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON analysis_messages FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON frame_2d_models;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON frame_2d_models FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON frame_2d_member_properties;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON frame_2d_member_properties FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON frame_2d_member_end_forces;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON frame_2d_member_end_forces FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON truss_model_settings;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON truss_model_settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON truss_member_results;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON truss_member_results FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON flexibility_models;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON flexibility_models FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON flexibility_redundants;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON flexibility_redundants FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON flexibility_coefficients;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON flexibility_coefficients FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON compatibility_equations;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON compatibility_equations FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON bridge_models;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON bridge_models FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON bridge_spans;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON bridge_spans FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON bridge_decks;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON bridge_decks FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON bridge_substructures;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON bridge_substructures FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON bridge_bearings;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON bridge_bearings FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON bridge_load_lanes;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON bridge_load_lanes FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON bridge_vehicle_definitions;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON bridge_vehicle_definitions FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON steel_box_girders;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON steel_box_girders FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON steel_box_section_stations;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON steel_box_section_stations FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON steel_box_plate_components;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON steel_box_plate_components FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON steel_box_stiffeners;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON steel_box_stiffeners FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON steel_box_diaphragms;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON steel_box_diaphragms FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON steel_box_shear_studs;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON steel_box_shear_studs FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON bridge_construction_stages;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON bridge_construction_stages FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON steel_box_design_results;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON steel_box_design_results FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON scbd_models;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON scbd_models FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON scbd_geometry_variants;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON scbd_geometry_variants FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON scbd_simulation_runs;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON scbd_simulation_runs FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON pcu_girders;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON pcu_girders FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON prestressing_tendons;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON prestressing_tendons FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON tendon_profile_points;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON tendon_profile_points FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON prestress_stages;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON prestress_stages FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON prestress_loss_results;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON prestress_loss_results FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON pcu_design_results;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON pcu_design_results FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON rc_biaxial_column_designs;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON rc_biaxial_column_designs FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON rc_column_rebars;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON rc_column_rebars FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON rc_biaxial_load_cases;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON rc_biaxial_load_cases FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON rc_interaction_surfaces;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON rc_interaction_surfaces FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON rc_interaction_surface_points;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON rc_interaction_surface_points FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON rc_biaxial_design_results;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON rc_biaxial_design_results FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON steel_compression_designs;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON steel_compression_designs FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON steel_buckling_checks;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON steel_buckling_checks FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON steel_compression_design_results;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON steel_compression_design_results FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON warehouse_models;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON warehouse_models FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON warehouse_grid_lines;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON warehouse_grid_lines FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON warehouse_levels;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON warehouse_levels FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON warehouse_member_groups;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON warehouse_member_groups FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON warehouse_frames;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON warehouse_frames FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON warehouse_bracing_systems;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON warehouse_bracing_systems FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON warehouse_secondary_members;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON warehouse_secondary_members FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON warehouse_load_zones;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON warehouse_load_zones FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON warehouse_design_results;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON warehouse_design_results FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON bim_models;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON bim_models FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON bim_elements;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON bim_elements FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON visualization_states;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON visualization_states FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON design_check_sets;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON design_check_sets FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON design_check_items;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON design_check_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON files;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON files FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON exports;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON exports FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP TRIGGER IF EXISTS trg_set_updated_at ON reports;
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON reports FOR EACH ROW EXECUTE FUNCTION set_updated_at();
-- audit logging triggers (write_audit_log) on selected business tables only
DROP TRIGGER IF EXISTS trg_audit ON organizations;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON organizations FOR EACH ROW EXECUTE FUNCTION write_audit_log();
DROP TRIGGER IF EXISTS trg_audit ON organization_members;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON organization_members FOR EACH ROW EXECUTE FUNCTION write_audit_log();
DROP TRIGGER IF EXISTS trg_audit ON projects;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON projects FOR EACH ROW EXECUTE FUNCTION write_audit_log();
DROP TRIGGER IF EXISTS trg_audit ON project_members;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON project_members FOR EACH ROW EXECUTE FUNCTION write_audit_log();
DROP TRIGGER IF EXISTS trg_audit ON project_module_instances;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON project_module_instances FOR EACH ROW EXECUTE FUNCTION write_audit_log();
DROP TRIGGER IF EXISTS trg_audit ON module_instance_revisions;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON module_instance_revisions FOR EACH ROW EXECUTE FUNCTION write_audit_log();
DROP TRIGGER IF EXISTS trg_audit ON structural_models;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON structural_models FOR EACH ROW EXECUTE FUNCTION write_audit_log();
DROP TRIGGER IF EXISTS trg_audit ON load_cases;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON load_cases FOR EACH ROW EXECUTE FUNCTION write_audit_log();
DROP TRIGGER IF EXISTS trg_audit ON load_combinations;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON load_combinations FOR EACH ROW EXECUTE FUNCTION write_audit_log();
DROP TRIGGER IF EXISTS trg_audit ON bridge_models;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON bridge_models FOR EACH ROW EXECUTE FUNCTION write_audit_log();
DROP TRIGGER IF EXISTS trg_audit ON steel_box_girders;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON steel_box_girders FOR EACH ROW EXECUTE FUNCTION write_audit_log();
DROP TRIGGER IF EXISTS trg_audit ON pcu_girders;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON pcu_girders FOR EACH ROW EXECUTE FUNCTION write_audit_log();
DROP TRIGGER IF EXISTS trg_audit ON rc_biaxial_column_designs;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON rc_biaxial_column_designs FOR EACH ROW EXECUTE FUNCTION write_audit_log();
DROP TRIGGER IF EXISTS trg_audit ON steel_compression_designs;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON steel_compression_designs FOR EACH ROW EXECUTE FUNCTION write_audit_log();
DROP TRIGGER IF EXISTS trg_audit ON warehouse_models;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON warehouse_models FOR EACH ROW EXECUTE FUNCTION write_audit_log();
DROP TRIGGER IF EXISTS trg_audit ON design_check_sets;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON design_check_sets FOR EACH ROW EXECUTE FUNCTION write_audit_log();
DROP TRIGGER IF EXISTS trg_audit ON reports;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON reports FOR EACH ROW EXECUTE FUNCTION write_audit_log();
-- model-revision maintenance trigger (set_current_model_revision)
DROP TRIGGER IF EXISTS trg_set_current_revision ON module_instance_revisions;
CREATE TRIGGER trg_set_current_revision AFTER INSERT OR UPDATE ON module_instance_revisions FOR EACH ROW EXECUTE FUNCTION set_current_model_revision();

-- ############################################################################  [32_indexes]
-- ============================================================================
-- 32_indexes.sql
-- All btree indexes on foreign-key columns, additional search indexes, and
-- GIN indexes. Naming convention: idx_<table>_<column(s)>.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) Foreign-key column indexes (single column, btree)
-- ----------------------------------------------------------------------------

-- 10_identity
CREATE INDEX IF NOT EXISTS idx_organizations_created_by ON organizations (created_by);
CREATE INDEX IF NOT EXISTS idx_organizations_updated_by ON organizations (updated_by);
CREATE INDEX IF NOT EXISTS idx_organization_members_organization_id ON organization_members (organization_id);
CREATE INDEX IF NOT EXISTS idx_organization_members_user_id ON organization_members (user_id);
CREATE INDEX IF NOT EXISTS idx_organization_members_invited_by ON organization_members (invited_by);

-- 12_materials_sections
CREATE INDEX IF NOT EXISTS idx_materials_organization_id ON materials (organization_id);
CREATE INDEX IF NOT EXISTS idx_materials_category_id ON materials (category_id);
CREATE INDEX IF NOT EXISTS idx_section_profiles_organization_id ON section_profiles (organization_id);
CREATE INDEX IF NOT EXISTS idx_section_profiles_category_id ON section_profiles (category_id);
CREATE INDEX IF NOT EXISTS idx_section_profiles_material_id ON section_profiles (material_id);

-- 13_module_catalog
CREATE INDEX IF NOT EXISTS idx_engineering_modules_category_id ON engineering_modules (category_id);
CREATE INDEX IF NOT EXISTS idx_engineering_module_capabilities_engineering_module_id ON engineering_module_capabilities (engineering_module_id);
CREATE INDEX IF NOT EXISTS idx_engineering_module_capabilities_capability_id ON engineering_module_capabilities (capability_id);
CREATE INDEX IF NOT EXISTS idx_module_versions_engineering_module_id ON module_versions (engineering_module_id);
CREATE INDEX IF NOT EXISTS idx_module_parameter_definitions_module_version_id ON module_parameter_definitions (module_version_id);
CREATE INDEX IF NOT EXISTS idx_module_parameter_definitions_unit_id ON module_parameter_definitions (unit_id);

-- 14_projects
CREATE INDEX IF NOT EXISTS idx_projects_organization_id ON projects (organization_id);
CREATE INDEX IF NOT EXISTS idx_projects_project_manager_id ON projects (project_manager_id);
CREATE INDEX IF NOT EXISTS idx_projects_default_standard_id ON projects (default_standard_id);
CREATE INDEX IF NOT EXISTS idx_projects_default_length_unit_id ON projects (default_length_unit_id);
CREATE INDEX IF NOT EXISTS idx_projects_default_force_unit_id ON projects (default_force_unit_id);
CREATE INDEX IF NOT EXISTS idx_projects_created_by ON projects (created_by);
CREATE INDEX IF NOT EXISTS idx_projects_updated_by ON projects (updated_by);
CREATE INDEX IF NOT EXISTS idx_project_members_project_id ON project_members (project_id);
CREATE INDEX IF NOT EXISTS idx_project_members_user_id ON project_members (user_id);

-- 15_module_instances
CREATE INDEX IF NOT EXISTS idx_project_module_instances_project_id ON project_module_instances (project_id);
CREATE INDEX IF NOT EXISTS idx_project_module_instances_engineering_module_id ON project_module_instances (engineering_module_id);
CREATE INDEX IF NOT EXISTS idx_project_module_instances_module_version_id ON project_module_instances (module_version_id);
CREATE INDEX IF NOT EXISTS idx_project_module_instances_created_by ON project_module_instances (created_by);
CREATE INDEX IF NOT EXISTS idx_project_module_instances_updated_by ON project_module_instances (updated_by);
CREATE INDEX IF NOT EXISTS idx_module_instance_revisions_module_instance_id ON module_instance_revisions (module_instance_id);
CREATE INDEX IF NOT EXISTS idx_module_instance_revisions_parent_revision_id ON module_instance_revisions (parent_revision_id);
CREATE INDEX IF NOT EXISTS idx_module_instance_revisions_created_by ON module_instance_revisions (created_by);
CREATE INDEX IF NOT EXISTS idx_module_instance_revisions_reviewed_by ON module_instance_revisions (reviewed_by);
CREATE INDEX IF NOT EXISTS idx_module_instance_revisions_approved_by ON module_instance_revisions (approved_by);
CREATE INDEX IF NOT EXISTS idx_module_instance_revisions_updated_by ON module_instance_revisions (updated_by);
CREATE INDEX IF NOT EXISTS idx_module_instance_parameters_module_instance_revision_id ON module_instance_parameters (module_instance_revision_id);
CREATE INDEX IF NOT EXISTS idx_module_instance_parameters_parameter_definition_id ON module_instance_parameters (parameter_definition_id);
CREATE INDEX IF NOT EXISTS idx_module_instance_parameters_unit_id ON module_instance_parameters (unit_id);

-- 16_structural_model
CREATE INDEX IF NOT EXISTS idx_structural_models_project_id ON structural_models (project_id);
CREATE INDEX IF NOT EXISTS idx_structural_models_module_instance_revision_id ON structural_models (module_instance_revision_id);
CREATE INDEX IF NOT EXISTS idx_structural_models_created_by ON structural_models (created_by);
CREATE INDEX IF NOT EXISTS idx_structural_models_updated_by ON structural_models (updated_by);
CREATE INDEX IF NOT EXISTS idx_structural_nodes_structural_model_id ON structural_nodes (structural_model_id);
CREATE INDEX IF NOT EXISTS idx_structural_elements_structural_model_id ON structural_elements (structural_model_id);
CREATE INDEX IF NOT EXISTS idx_structural_elements_start_node_id ON structural_elements (start_node_id);
CREATE INDEX IF NOT EXISTS idx_structural_elements_end_node_id ON structural_elements (end_node_id);
CREATE INDEX IF NOT EXISTS idx_structural_elements_material_id ON structural_elements (material_id);
CREATE INDEX IF NOT EXISTS idx_structural_elements_section_profile_id ON structural_elements (section_profile_id);
CREATE INDEX IF NOT EXISTS idx_structural_element_nodes_structural_element_id ON structural_element_nodes (structural_element_id);
CREATE INDEX IF NOT EXISTS idx_structural_element_nodes_structural_node_id ON structural_element_nodes (structural_node_id);
CREATE INDEX IF NOT EXISTS idx_supports_structural_model_id ON supports (structural_model_id);
CREATE INDEX IF NOT EXISTS idx_supports_structural_node_id ON supports (structural_node_id);
CREATE INDEX IF NOT EXISTS idx_element_releases_structural_element_id ON element_releases (structural_element_id);

-- 17_loads
CREATE INDEX IF NOT EXISTS idx_load_cases_structural_model_id ON load_cases (structural_model_id);
CREATE INDEX IF NOT EXISTS idx_load_combinations_structural_model_id ON load_combinations (structural_model_id);
CREATE INDEX IF NOT EXISTS idx_load_combinations_engineering_standard_id ON load_combinations (engineering_standard_id);
CREATE INDEX IF NOT EXISTS idx_load_combination_items_load_combination_id ON load_combination_items (load_combination_id);
CREATE INDEX IF NOT EXISTS idx_load_combination_items_load_case_id ON load_combination_items (load_case_id);
CREATE INDEX IF NOT EXISTS idx_nodal_loads_load_case_id ON nodal_loads (load_case_id);
CREATE INDEX IF NOT EXISTS idx_nodal_loads_structural_node_id ON nodal_loads (structural_node_id);
CREATE INDEX IF NOT EXISTS idx_element_loads_load_case_id ON element_loads (load_case_id);
CREATE INDEX IF NOT EXISTS idx_element_loads_structural_element_id ON element_loads (structural_element_id);

-- 18_analysis
CREATE INDEX IF NOT EXISTS idx_analysis_runs_structural_model_id ON analysis_runs (structural_model_id);
CREATE INDEX IF NOT EXISTS idx_analysis_runs_module_instance_revision_id ON analysis_runs (module_instance_revision_id);
CREATE INDEX IF NOT EXISTS idx_analysis_runs_requested_by ON analysis_runs (requested_by);
CREATE INDEX IF NOT EXISTS idx_analysis_run_cases_analysis_run_id ON analysis_run_cases (analysis_run_id);
CREATE INDEX IF NOT EXISTS idx_analysis_run_cases_load_case_id ON analysis_run_cases (load_case_id);
CREATE INDEX IF NOT EXISTS idx_analysis_run_cases_load_combination_id ON analysis_run_cases (load_combination_id);
CREATE INDEX IF NOT EXISTS idx_calculation_steps_analysis_run_id ON calculation_steps (analysis_run_id);
CREATE INDEX IF NOT EXISTS idx_calculation_steps_analysis_run_case_id ON calculation_steps (analysis_run_case_id);
CREATE INDEX IF NOT EXISTS idx_calculation_steps_parent_step_id ON calculation_steps (parent_step_id);
CREATE INDEX IF NOT EXISTS idx_analysis_matrices_analysis_run_id ON analysis_matrices (analysis_run_id);
CREATE INDEX IF NOT EXISTS idx_analysis_matrices_analysis_run_case_id ON analysis_matrices (analysis_run_case_id);
CREATE INDEX IF NOT EXISTS idx_analysis_matrices_calculation_step_id ON analysis_matrices (calculation_step_id);
CREATE INDEX IF NOT EXISTS idx_analysis_matrices_structural_element_id ON analysis_matrices (structural_element_id);
CREATE INDEX IF NOT EXISTS idx_analysis_matrices_unit_id ON analysis_matrices (unit_id);

-- 19_results_common
CREATE INDEX IF NOT EXISTS idx_node_displacement_results_analysis_run_case_id ON node_displacement_results (analysis_run_case_id);
CREATE INDEX IF NOT EXISTS idx_node_displacement_results_structural_node_id ON node_displacement_results (structural_node_id);
CREATE INDEX IF NOT EXISTS idx_node_reaction_results_analysis_run_case_id ON node_reaction_results (analysis_run_case_id);
CREATE INDEX IF NOT EXISTS idx_node_reaction_results_structural_node_id ON node_reaction_results (structural_node_id);
CREATE INDEX IF NOT EXISTS idx_element_force_results_analysis_run_case_id ON element_force_results (analysis_run_case_id);
CREATE INDEX IF NOT EXISTS idx_element_force_results_structural_element_id ON element_force_results (structural_element_id);
CREATE INDEX IF NOT EXISTS idx_element_stress_results_analysis_run_case_id ON element_stress_results (analysis_run_case_id);
CREATE INDEX IF NOT EXISTS idx_element_stress_results_structural_element_id ON element_stress_results (structural_element_id);
CREATE INDEX IF NOT EXISTS idx_internal_force_diagram_points_analysis_run_case_id ON internal_force_diagram_points (analysis_run_case_id);
CREATE INDEX IF NOT EXISTS idx_internal_force_diagram_points_structural_element_id ON internal_force_diagram_points (structural_element_id);
CREATE INDEX IF NOT EXISTS idx_analysis_messages_analysis_run_id ON analysis_messages (analysis_run_id);

-- 20_frame_truss_flex
CREATE INDEX IF NOT EXISTS idx_frame_2d_models_structural_model_id ON frame_2d_models (structural_model_id);
CREATE INDEX IF NOT EXISTS idx_frame_2d_member_properties_structural_element_id ON frame_2d_member_properties (structural_element_id);
CREATE INDEX IF NOT EXISTS idx_frame_2d_member_end_forces_analysis_run_case_id ON frame_2d_member_end_forces (analysis_run_case_id);
CREATE INDEX IF NOT EXISTS idx_frame_2d_member_end_forces_structural_element_id ON frame_2d_member_end_forces (structural_element_id);
CREATE INDEX IF NOT EXISTS idx_truss_model_settings_structural_model_id ON truss_model_settings (structural_model_id);
CREATE INDEX IF NOT EXISTS idx_truss_member_results_analysis_run_case_id ON truss_member_results (analysis_run_case_id);
CREATE INDEX IF NOT EXISTS idx_truss_member_results_structural_element_id ON truss_member_results (structural_element_id);
CREATE INDEX IF NOT EXISTS idx_flexibility_models_structural_model_id ON flexibility_models (structural_model_id);
CREATE INDEX IF NOT EXISTS idx_flexibility_redundants_flexibility_model_id ON flexibility_redundants (flexibility_model_id);
CREATE INDEX IF NOT EXISTS idx_flexibility_redundants_structural_node_id ON flexibility_redundants (structural_node_id);
CREATE INDEX IF NOT EXISTS idx_flexibility_redundants_structural_element_id ON flexibility_redundants (structural_element_id);
CREATE INDEX IF NOT EXISTS idx_flexibility_redundants_unit_id ON flexibility_redundants (unit_id);
CREATE INDEX IF NOT EXISTS idx_flexibility_coefficients_analysis_run_id ON flexibility_coefficients (analysis_run_id);
CREATE INDEX IF NOT EXISTS idx_flexibility_coefficients_row_redundant_id ON flexibility_coefficients (row_redundant_id);
CREATE INDEX IF NOT EXISTS idx_flexibility_coefficients_column_redundant_id ON flexibility_coefficients (column_redundant_id);
CREATE INDEX IF NOT EXISTS idx_compatibility_equations_analysis_run_id ON compatibility_equations (analysis_run_id);

-- 21_bridge_common
CREATE INDEX IF NOT EXISTS idx_bridge_models_project_id ON bridge_models (project_id);
CREATE INDEX IF NOT EXISTS idx_bridge_models_module_instance_revision_id ON bridge_models (module_instance_revision_id);
CREATE INDEX IF NOT EXISTS idx_bridge_models_structural_model_id ON bridge_models (structural_model_id);
CREATE INDEX IF NOT EXISTS idx_bridge_models_design_standard_id ON bridge_models (design_standard_id);
CREATE INDEX IF NOT EXISTS idx_bridge_models_created_by ON bridge_models (created_by);
CREATE INDEX IF NOT EXISTS idx_bridge_models_updated_by ON bridge_models (updated_by);
CREATE INDEX IF NOT EXISTS idx_bridge_spans_bridge_model_id ON bridge_spans (bridge_model_id);
CREATE INDEX IF NOT EXISTS idx_bridge_decks_bridge_model_id ON bridge_decks (bridge_model_id);
CREATE INDEX IF NOT EXISTS idx_bridge_decks_material_id ON bridge_decks (material_id);
CREATE INDEX IF NOT EXISTS idx_bridge_substructures_bridge_model_id ON bridge_substructures (bridge_model_id);
CREATE INDEX IF NOT EXISTS idx_bridge_substructures_material_id ON bridge_substructures (material_id);
CREATE INDEX IF NOT EXISTS idx_bridge_bearings_bridge_model_id ON bridge_bearings (bridge_model_id);
CREATE INDEX IF NOT EXISTS idx_bridge_bearings_bridge_span_id ON bridge_bearings (bridge_span_id);
CREATE INDEX IF NOT EXISTS idx_bridge_load_lanes_bridge_model_id ON bridge_load_lanes (bridge_model_id);
CREATE INDEX IF NOT EXISTS idx_bridge_vehicle_definitions_bridge_model_id ON bridge_vehicle_definitions (bridge_model_id);
CREATE INDEX IF NOT EXISTS idx_bridge_vehicle_definitions_standard_id ON bridge_vehicle_definitions (standard_id);

-- 22_steel_box
CREATE INDEX IF NOT EXISTS idx_steel_box_girders_bridge_model_id ON steel_box_girders (bridge_model_id);
CREATE INDEX IF NOT EXISTS idx_steel_box_girders_bridge_span_id ON steel_box_girders (bridge_span_id);
CREATE INDEX IF NOT EXISTS idx_steel_box_girders_material_id ON steel_box_girders (material_id);
CREATE INDEX IF NOT EXISTS idx_steel_box_girders_created_by ON steel_box_girders (created_by);
CREATE INDEX IF NOT EXISTS idx_steel_box_girders_updated_by ON steel_box_girders (updated_by);
CREATE INDEX IF NOT EXISTS idx_steel_box_section_stations_steel_box_girder_id ON steel_box_section_stations (steel_box_girder_id);
CREATE INDEX IF NOT EXISTS idx_steel_box_plate_components_steel_box_girder_id ON steel_box_plate_components (steel_box_girder_id);
CREATE INDEX IF NOT EXISTS idx_steel_box_plate_components_material_id ON steel_box_plate_components (material_id);
CREATE INDEX IF NOT EXISTS idx_steel_box_stiffeners_steel_box_girder_id ON steel_box_stiffeners (steel_box_girder_id);
CREATE INDEX IF NOT EXISTS idx_steel_box_stiffeners_section_profile_id ON steel_box_stiffeners (section_profile_id);
CREATE INDEX IF NOT EXISTS idx_steel_box_diaphragms_steel_box_girder_id ON steel_box_diaphragms (steel_box_girder_id);
CREATE INDEX IF NOT EXISTS idx_steel_box_diaphragms_section_profile_id ON steel_box_diaphragms (section_profile_id);
CREATE INDEX IF NOT EXISTS idx_steel_box_shear_studs_steel_box_girder_id ON steel_box_shear_studs (steel_box_girder_id);
CREATE INDEX IF NOT EXISTS idx_steel_box_shear_studs_material_id ON steel_box_shear_studs (material_id);
CREATE INDEX IF NOT EXISTS idx_bridge_construction_stages_bridge_model_id ON bridge_construction_stages (bridge_model_id);
CREATE INDEX IF NOT EXISTS idx_bridge_construction_stages_load_case_id ON bridge_construction_stages (load_case_id);
CREATE INDEX IF NOT EXISTS idx_steel_box_design_results_analysis_run_id ON steel_box_design_results (analysis_run_id);
CREATE INDEX IF NOT EXISTS idx_steel_box_design_results_steel_box_girder_id ON steel_box_design_results (steel_box_girder_id);

-- 23_scbd_pcu
CREATE INDEX IF NOT EXISTS idx_scbd_models_bridge_model_id ON scbd_models (bridge_model_id);
CREATE INDEX IF NOT EXISTS idx_scbd_models_created_by ON scbd_models (created_by);
CREATE INDEX IF NOT EXISTS idx_scbd_models_updated_by ON scbd_models (updated_by);
CREATE INDEX IF NOT EXISTS idx_scbd_geometry_variants_scbd_model_id ON scbd_geometry_variants (scbd_model_id);
CREATE INDEX IF NOT EXISTS idx_scbd_geometry_variants_created_by ON scbd_geometry_variants (created_by);
CREATE INDEX IF NOT EXISTS idx_scbd_geometry_variants_updated_by ON scbd_geometry_variants (updated_by);
CREATE INDEX IF NOT EXISTS idx_scbd_simulation_runs_scbd_geometry_variant_id ON scbd_simulation_runs (scbd_geometry_variant_id);
CREATE INDEX IF NOT EXISTS idx_scbd_simulation_runs_analysis_run_id ON scbd_simulation_runs (analysis_run_id);
CREATE INDEX IF NOT EXISTS idx_pcu_girders_bridge_model_id ON pcu_girders (bridge_model_id);
CREATE INDEX IF NOT EXISTS idx_pcu_girders_bridge_span_id ON pcu_girders (bridge_span_id);
CREATE INDEX IF NOT EXISTS idx_pcu_girders_concrete_material_id ON pcu_girders (concrete_material_id);
CREATE INDEX IF NOT EXISTS idx_pcu_girders_prestressing_material_id ON pcu_girders (prestressing_material_id);
CREATE INDEX IF NOT EXISTS idx_pcu_girders_created_by ON pcu_girders (created_by);
CREATE INDEX IF NOT EXISTS idx_pcu_girders_updated_by ON pcu_girders (updated_by);
CREATE INDEX IF NOT EXISTS idx_prestressing_tendons_pcu_girder_id ON prestressing_tendons (pcu_girder_id);
CREATE INDEX IF NOT EXISTS idx_tendon_profile_points_prestressing_tendon_id ON tendon_profile_points (prestressing_tendon_id);
CREATE INDEX IF NOT EXISTS idx_prestress_stages_pcu_girder_id ON prestress_stages (pcu_girder_id);
CREATE INDEX IF NOT EXISTS idx_prestress_loss_results_prestressing_tendon_id ON prestress_loss_results (prestressing_tendon_id);
CREATE INDEX IF NOT EXISTS idx_prestress_loss_results_prestress_stage_id ON prestress_loss_results (prestress_stage_id);
CREATE INDEX IF NOT EXISTS idx_pcu_design_results_analysis_run_id ON pcu_design_results (analysis_run_id);
CREATE INDEX IF NOT EXISTS idx_pcu_design_results_pcu_girder_id ON pcu_design_results (pcu_girder_id);

-- 24_components
CREATE INDEX IF NOT EXISTS idx_rc_biaxial_column_designs_project_id ON rc_biaxial_column_designs (project_id);
CREATE INDEX IF NOT EXISTS idx_rc_biaxial_column_designs_module_instance_revision_id ON rc_biaxial_column_designs (module_instance_revision_id);
CREATE INDEX IF NOT EXISTS idx_rc_biaxial_column_designs_design_standard_id ON rc_biaxial_column_designs (design_standard_id);
CREATE INDEX IF NOT EXISTS idx_rc_biaxial_column_designs_concrete_material_id ON rc_biaxial_column_designs (concrete_material_id);
CREATE INDEX IF NOT EXISTS idx_rc_biaxial_column_designs_reinforcement_material_id ON rc_biaxial_column_designs (reinforcement_material_id);
CREATE INDEX IF NOT EXISTS idx_rc_biaxial_column_designs_created_by ON rc_biaxial_column_designs (created_by);
CREATE INDEX IF NOT EXISTS idx_rc_biaxial_column_designs_updated_by ON rc_biaxial_column_designs (updated_by);
CREATE INDEX IF NOT EXISTS idx_rc_column_rebars_rc_biaxial_column_design_id ON rc_column_rebars (rc_biaxial_column_design_id);
CREATE INDEX IF NOT EXISTS idx_rc_biaxial_load_cases_rc_biaxial_column_design_id ON rc_biaxial_load_cases (rc_biaxial_column_design_id);
CREATE INDEX IF NOT EXISTS idx_rc_interaction_surfaces_rc_biaxial_column_design_id ON rc_interaction_surfaces (rc_biaxial_column_design_id);
CREATE INDEX IF NOT EXISTS idx_rc_interaction_surfaces_analysis_run_id ON rc_interaction_surfaces (analysis_run_id);
CREATE INDEX IF NOT EXISTS idx_rc_interaction_surface_points_interaction_surface_id ON rc_interaction_surface_points (interaction_surface_id);
CREATE INDEX IF NOT EXISTS idx_rc_biaxial_design_results_rc_biaxial_column_design_id ON rc_biaxial_design_results (rc_biaxial_column_design_id);
CREATE INDEX IF NOT EXISTS idx_rc_biaxial_design_results_rc_biaxial_load_case_id ON rc_biaxial_design_results (rc_biaxial_load_case_id);
CREATE INDEX IF NOT EXISTS idx_rc_biaxial_design_results_interaction_surface_id ON rc_biaxial_design_results (interaction_surface_id);
CREATE INDEX IF NOT EXISTS idx_steel_compression_designs_project_id ON steel_compression_designs (project_id);
CREATE INDEX IF NOT EXISTS idx_steel_compression_designs_module_instance_revision_id ON steel_compression_designs (module_instance_revision_id);
CREATE INDEX IF NOT EXISTS idx_steel_compression_designs_design_standard_id ON steel_compression_designs (design_standard_id);
CREATE INDEX IF NOT EXISTS idx_steel_compression_designs_section_profile_id ON steel_compression_designs (section_profile_id);
CREATE INDEX IF NOT EXISTS idx_steel_compression_designs_material_id ON steel_compression_designs (material_id);
CREATE INDEX IF NOT EXISTS idx_steel_compression_designs_created_by ON steel_compression_designs (created_by);
CREATE INDEX IF NOT EXISTS idx_steel_compression_designs_updated_by ON steel_compression_designs (updated_by);
CREATE INDEX IF NOT EXISTS idx_steel_buckling_checks_steel_compression_design_id ON steel_buckling_checks (steel_compression_design_id);
CREATE INDEX IF NOT EXISTS idx_steel_compression_design_results_steel_compression_design_id ON steel_compression_design_results (steel_compression_design_id);

-- 25_warehouse
CREATE INDEX IF NOT EXISTS idx_warehouse_models_project_id ON warehouse_models (project_id);
CREATE INDEX IF NOT EXISTS idx_warehouse_models_module_instance_revision_id ON warehouse_models (module_instance_revision_id);
CREATE INDEX IF NOT EXISTS idx_warehouse_models_structural_model_id ON warehouse_models (structural_model_id);
CREATE INDEX IF NOT EXISTS idx_warehouse_models_created_by ON warehouse_models (created_by);
CREATE INDEX IF NOT EXISTS idx_warehouse_models_updated_by ON warehouse_models (updated_by);
CREATE INDEX IF NOT EXISTS idx_warehouse_grid_lines_warehouse_model_id ON warehouse_grid_lines (warehouse_model_id);
CREATE INDEX IF NOT EXISTS idx_warehouse_levels_warehouse_model_id ON warehouse_levels (warehouse_model_id);
CREATE INDEX IF NOT EXISTS idx_warehouse_member_groups_warehouse_model_id ON warehouse_member_groups (warehouse_model_id);
CREATE INDEX IF NOT EXISTS idx_warehouse_member_groups_section_profile_id ON warehouse_member_groups (section_profile_id);
CREATE INDEX IF NOT EXISTS idx_warehouse_member_groups_material_id ON warehouse_member_groups (material_id);
CREATE INDEX IF NOT EXISTS idx_warehouse_frames_warehouse_model_id ON warehouse_frames (warehouse_model_id);
CREATE INDEX IF NOT EXISTS idx_warehouse_bracing_systems_warehouse_model_id ON warehouse_bracing_systems (warehouse_model_id);
CREATE INDEX IF NOT EXISTS idx_warehouse_bracing_systems_section_profile_id ON warehouse_bracing_systems (section_profile_id);
CREATE INDEX IF NOT EXISTS idx_warehouse_secondary_members_warehouse_model_id ON warehouse_secondary_members (warehouse_model_id);
CREATE INDEX IF NOT EXISTS idx_warehouse_secondary_members_section_profile_id ON warehouse_secondary_members (section_profile_id);
CREATE INDEX IF NOT EXISTS idx_warehouse_load_zones_warehouse_model_id ON warehouse_load_zones (warehouse_model_id);
CREATE INDEX IF NOT EXISTS idx_warehouse_load_zones_load_case_id ON warehouse_load_zones (load_case_id);
CREATE INDEX IF NOT EXISTS idx_warehouse_design_results_analysis_run_id ON warehouse_design_results (analysis_run_id);
CREATE INDEX IF NOT EXISTS idx_warehouse_design_results_warehouse_model_id ON warehouse_design_results (warehouse_model_id);
CREATE INDEX IF NOT EXISTS idx_warehouse_design_results_structural_element_id ON warehouse_design_results (structural_element_id);

-- 26_bim_design_files
CREATE INDEX IF NOT EXISTS idx_bim_models_project_id ON bim_models (project_id);
CREATE INDEX IF NOT EXISTS idx_bim_models_module_instance_revision_id ON bim_models (module_instance_revision_id);
CREATE INDEX IF NOT EXISTS idx_bim_models_created_by ON bim_models (created_by);
CREATE INDEX IF NOT EXISTS idx_bim_models_updated_by ON bim_models (updated_by);
CREATE INDEX IF NOT EXISTS idx_bim_elements_bim_model_id ON bim_elements (bim_model_id);
CREATE INDEX IF NOT EXISTS idx_bim_elements_parent_element_id ON bim_elements (parent_element_id);
CREATE INDEX IF NOT EXISTS idx_bim_elements_material_id ON bim_elements (material_id);
CREATE INDEX IF NOT EXISTS idx_bim_elements_section_profile_id ON bim_elements (section_profile_id);
CREATE INDEX IF NOT EXISTS idx_visualization_states_project_id ON visualization_states (project_id);
CREATE INDEX IF NOT EXISTS idx_visualization_states_module_instance_revision_id ON visualization_states (module_instance_revision_id);
CREATE INDEX IF NOT EXISTS idx_visualization_states_analysis_run_id ON visualization_states (analysis_run_id);
CREATE INDEX IF NOT EXISTS idx_visualization_states_created_by ON visualization_states (created_by);
CREATE INDEX IF NOT EXISTS idx_visualization_states_updated_by ON visualization_states (updated_by);
CREATE INDEX IF NOT EXISTS idx_design_check_sets_project_id ON design_check_sets (project_id);
CREATE INDEX IF NOT EXISTS idx_design_check_sets_module_instance_revision_id ON design_check_sets (module_instance_revision_id);
CREATE INDEX IF NOT EXISTS idx_design_check_sets_analysis_run_id ON design_check_sets (analysis_run_id);
CREATE INDEX IF NOT EXISTS idx_design_check_sets_design_standard_id ON design_check_sets (design_standard_id);
CREATE INDEX IF NOT EXISTS idx_design_check_sets_requested_by ON design_check_sets (requested_by);
CREATE INDEX IF NOT EXISTS idx_design_check_sets_reviewed_by ON design_check_sets (reviewed_by);
CREATE INDEX IF NOT EXISTS idx_design_check_sets_approved_by ON design_check_sets (approved_by);
CREATE INDEX IF NOT EXISTS idx_design_check_sets_created_by ON design_check_sets (created_by);
CREATE INDEX IF NOT EXISTS idx_design_check_sets_updated_by ON design_check_sets (updated_by);
CREATE INDEX IF NOT EXISTS idx_design_check_items_design_check_set_id ON design_check_items (design_check_set_id);
CREATE INDEX IF NOT EXISTS idx_design_check_items_structural_element_id ON design_check_items (structural_element_id);
CREATE INDEX IF NOT EXISTS idx_design_check_items_unit_id ON design_check_items (unit_id);
CREATE INDEX IF NOT EXISTS idx_files_organization_id ON files (organization_id);
CREATE INDEX IF NOT EXISTS idx_files_project_id ON files (project_id);
CREATE INDEX IF NOT EXISTS idx_files_uploaded_by ON files (uploaded_by);
CREATE INDEX IF NOT EXISTS idx_files_created_by ON files (created_by);
CREATE INDEX IF NOT EXISTS idx_files_updated_by ON files (updated_by);
CREATE INDEX IF NOT EXISTS idx_exports_project_id ON exports (project_id);
CREATE INDEX IF NOT EXISTS idx_exports_module_instance_revision_id ON exports (module_instance_revision_id);
CREATE INDEX IF NOT EXISTS idx_exports_analysis_run_id ON exports (analysis_run_id);
CREATE INDEX IF NOT EXISTS idx_exports_requested_by ON exports (requested_by);
CREATE INDEX IF NOT EXISTS idx_exports_file_id ON exports (file_id);
CREATE INDEX IF NOT EXISTS idx_exports_created_by ON exports (created_by);
CREATE INDEX IF NOT EXISTS idx_exports_updated_by ON exports (updated_by);
CREATE INDEX IF NOT EXISTS idx_reports_project_id ON reports (project_id);
CREATE INDEX IF NOT EXISTS idx_reports_module_instance_revision_id ON reports (module_instance_revision_id);
CREATE INDEX IF NOT EXISTS idx_reports_analysis_run_id ON reports (analysis_run_id);
CREATE INDEX IF NOT EXISTS idx_reports_design_check_set_id ON reports (design_check_set_id);
CREATE INDEX IF NOT EXISTS idx_reports_file_id ON reports (file_id);
CREATE INDEX IF NOT EXISTS idx_reports_generated_by ON reports (generated_by);
CREATE INDEX IF NOT EXISTS idx_reports_approved_by ON reports (approved_by);
CREATE INDEX IF NOT EXISTS idx_reports_created_by ON reports (created_by);
CREATE INDEX IF NOT EXISTS idx_reports_updated_by ON reports (updated_by);

-- ----------------------------------------------------------------------------
-- 2) Additional search indexes
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_projects_project_code ON projects (project_code);
CREATE INDEX IF NOT EXISTS idx_projects_project_status ON projects (project_status);
CREATE INDEX IF NOT EXISTS idx_analysis_runs_status ON analysis_runs (status);
CREATE INDEX IF NOT EXISTS idx_design_check_items_dc_ratio ON design_check_items (dc_ratio);
CREATE INDEX IF NOT EXISTS idx_audit_logs_organization_id ON audit_logs (organization_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at);

-- ----------------------------------------------------------------------------
-- 3) GIN indexes
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_analysis_matrices_matrix_values_gin ON analysis_matrices USING gin (matrix_values);
CREATE INDEX IF NOT EXISTS idx_bim_elements_property_data_gin ON bim_elements USING gin (property_data);
CREATE INDEX IF NOT EXISTS idx_bim_elements_geometry_data_gin ON bim_elements USING gin (geometry_data);
CREATE INDEX IF NOT EXISTS idx_module_versions_parameter_schema_gin ON module_versions USING gin (parameter_schema);
CREATE INDEX IF NOT EXISTS idx_visualization_states_visibility_settings_gin ON visualization_states USING gin (visibility_settings);

-- ############################################################################  [33_rls]
-- ============================================================================
-- 33_rls.sql — Row-Level Security: access-helper functions, enable RLS, policies
-- ============================================================================

-- ----------------------------------------------------------------------------
-- A) ACCESS-HELPER FUNCTIONS (SECURITY DEFINER; read membership regardless of RLS)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_is_org_member(p_org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$
  SELECT p_org IS NOT NULL AND EXISTS (SELECT 1 FROM organization_members m WHERE m.organization_id=p_org AND m.user_id=current_app_user_id() AND m.membership_status='active'); $fn$;
CREATE OR REPLACE FUNCTION app_is_org_admin(p_org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$
  SELECT p_org IS NOT NULL AND EXISTS (SELECT 1 FROM organization_members m WHERE m.organization_id=p_org AND m.user_id=current_app_user_id() AND m.membership_status='active' AND m.role IN ('owner','admin')); $fn$;
CREATE OR REPLACE FUNCTION app_org_of_project(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$ SELECT organization_id FROM projects WHERE id=p; $fn$;
CREATE OR REPLACE FUNCTION app_is_project_member(p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$
  SELECT p IS NOT NULL AND EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id=p AND pm.user_id=current_app_user_id()); $fn$;
CREATE OR REPLACE FUNCTION app_can_access_project(p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$
  SELECT p IS NOT NULL AND (app_is_org_member(app_org_of_project(p)) OR app_is_project_member(p)); $fn$;
CREATE OR REPLACE FUNCTION app_can_edit_project(p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$
  SELECT p IS NOT NULL AND (app_is_org_admin(app_org_of_project(p))
    OR EXISTS (SELECT 1 FROM organization_members m WHERE m.organization_id=app_org_of_project(p) AND m.user_id=current_app_user_id() AND m.membership_status='active' AND m.role IN ('owner','admin','project_manager','structural_engineer','bridge_engineer','steel_engineer','concrete_engineer','drafter'))
    OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id=p AND pm.user_id=current_app_user_id() AND pm.can_edit)); $fn$;
CREATE OR REPLACE FUNCTION app_project_of_instance(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$ SELECT project_id FROM project_module_instances WHERE id=p; $fn$;
CREATE OR REPLACE FUNCTION app_project_of_revision(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$ SELECT i.project_id FROM module_instance_revisions r JOIN project_module_instances i ON i.id=r.module_instance_id WHERE r.id=p; $fn$;
CREATE OR REPLACE FUNCTION app_project_of_model(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$ SELECT project_id FROM structural_models WHERE id=p; $fn$;
CREATE OR REPLACE FUNCTION app_project_of_element(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$ SELECT m.project_id FROM structural_elements e JOIN structural_models m ON m.id=e.structural_model_id WHERE e.id=p; $fn$;
CREATE OR REPLACE FUNCTION app_project_of_loadcase(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$ SELECT m.project_id FROM load_cases l JOIN structural_models m ON m.id=l.structural_model_id WHERE l.id=p; $fn$;
CREATE OR REPLACE FUNCTION app_project_of_combination(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$ SELECT m.project_id FROM load_combinations c JOIN structural_models m ON m.id=c.structural_model_id WHERE c.id=p; $fn$;
CREATE OR REPLACE FUNCTION app_project_of_run(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$ SELECT m.project_id FROM analysis_runs a JOIN structural_models m ON m.id=a.structural_model_id WHERE a.id=p; $fn$;
CREATE OR REPLACE FUNCTION app_project_of_runcase(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$ SELECT m.project_id FROM analysis_run_cases rc JOIN analysis_runs a ON a.id=rc.analysis_run_id JOIN structural_models m ON m.id=a.structural_model_id WHERE rc.id=p; $fn$;
CREATE OR REPLACE FUNCTION app_project_of_flexmodel(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$ SELECT m.project_id FROM flexibility_models f JOIN structural_models m ON m.id=f.structural_model_id WHERE f.id=p; $fn$;
CREATE OR REPLACE FUNCTION app_project_of_bridge(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$ SELECT project_id FROM bridge_models WHERE id=p; $fn$;
CREATE OR REPLACE FUNCTION app_project_of_steelbox(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$ SELECT b.project_id FROM steel_box_girders g JOIN bridge_models b ON b.id=g.bridge_model_id WHERE g.id=p; $fn$;
CREATE OR REPLACE FUNCTION app_project_of_scbdmodel(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$ SELECT b.project_id FROM scbd_models s JOIN bridge_models b ON b.id=s.bridge_model_id WHERE s.id=p; $fn$;
CREATE OR REPLACE FUNCTION app_project_of_scbdvariant(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$ SELECT b.project_id FROM scbd_geometry_variants v JOIN scbd_models s ON s.id=v.scbd_model_id JOIN bridge_models b ON b.id=s.bridge_model_id WHERE v.id=p; $fn$;
CREATE OR REPLACE FUNCTION app_project_of_pcu(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$ SELECT b.project_id FROM pcu_girders g JOIN bridge_models b ON b.id=g.bridge_model_id WHERE g.id=p; $fn$;
CREATE OR REPLACE FUNCTION app_project_of_tendon(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$ SELECT b.project_id FROM prestressing_tendons t JOIN pcu_girders g ON g.id=t.pcu_girder_id JOIN bridge_models b ON b.id=g.bridge_model_id WHERE t.id=p; $fn$;
CREATE OR REPLACE FUNCTION app_project_of_rcdesign(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$ SELECT project_id FROM rc_biaxial_column_designs WHERE id=p; $fn$;
CREATE OR REPLACE FUNCTION app_project_of_rcsurface(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$ SELECT d.project_id FROM rc_interaction_surfaces s JOIN rc_biaxial_column_designs d ON d.id=s.rc_biaxial_column_design_id WHERE s.id=p; $fn$;
CREATE OR REPLACE FUNCTION app_project_of_steelcomp(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$ SELECT project_id FROM steel_compression_designs WHERE id=p; $fn$;
CREATE OR REPLACE FUNCTION app_project_of_warehouse(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$ SELECT project_id FROM warehouse_models WHERE id=p; $fn$;
CREATE OR REPLACE FUNCTION app_project_of_bimmodel(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$ SELECT project_id FROM bim_models WHERE id=p; $fn$;
CREATE OR REPLACE FUNCTION app_project_of_checkset(p uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$ SELECT project_id FROM design_check_sets WHERE id=p; $fn$;

-- ----------------------------------------------------------------------------
-- B) ENABLE ROW LEVEL SECURITY (every table except schema_versions)
--    service_role has BYPASSRLS so it is unaffected.
-- ----------------------------------------------------------------------------
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE unit_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE engineering_standards ENABLE ROW LEVEL SECURITY;
ALTER TABLE material_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE section_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE section_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE module_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE engineering_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE module_capabilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE engineering_module_capabilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE module_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE module_parameter_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_module_instances ENABLE ROW LEVEL SECURITY;
ALTER TABLE module_instance_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE module_instance_parameters ENABLE ROW LEVEL SECURITY;
ALTER TABLE structural_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE structural_nodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE structural_elements ENABLE ROW LEVEL SECURITY;
ALTER TABLE structural_element_nodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE supports ENABLE ROW LEVEL SECURITY;
ALTER TABLE element_releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE load_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE load_combinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE load_combination_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE nodal_loads ENABLE ROW LEVEL SECURITY;
ALTER TABLE element_loads ENABLE ROW LEVEL SECURITY;
ALTER TABLE analysis_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE analysis_run_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE calculation_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE analysis_matrices ENABLE ROW LEVEL SECURITY;
ALTER TABLE node_displacement_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE node_reaction_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE element_force_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE element_stress_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE internal_force_diagram_points ENABLE ROW LEVEL SECURITY;
ALTER TABLE analysis_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE frame_2d_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE frame_2d_member_properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE frame_2d_member_end_forces ENABLE ROW LEVEL SECURITY;
ALTER TABLE truss_model_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE truss_member_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE flexibility_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE flexibility_redundants ENABLE ROW LEVEL SECURITY;
ALTER TABLE flexibility_coefficients ENABLE ROW LEVEL SECURITY;
ALTER TABLE compatibility_equations ENABLE ROW LEVEL SECURITY;
ALTER TABLE bridge_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE bridge_spans ENABLE ROW LEVEL SECURITY;
ALTER TABLE bridge_decks ENABLE ROW LEVEL SECURITY;
ALTER TABLE bridge_substructures ENABLE ROW LEVEL SECURITY;
ALTER TABLE bridge_bearings ENABLE ROW LEVEL SECURITY;
ALTER TABLE bridge_load_lanes ENABLE ROW LEVEL SECURITY;
ALTER TABLE bridge_vehicle_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE steel_box_girders ENABLE ROW LEVEL SECURITY;
ALTER TABLE steel_box_section_stations ENABLE ROW LEVEL SECURITY;
ALTER TABLE steel_box_plate_components ENABLE ROW LEVEL SECURITY;
ALTER TABLE steel_box_stiffeners ENABLE ROW LEVEL SECURITY;
ALTER TABLE steel_box_diaphragms ENABLE ROW LEVEL SECURITY;
ALTER TABLE steel_box_shear_studs ENABLE ROW LEVEL SECURITY;
ALTER TABLE bridge_construction_stages ENABLE ROW LEVEL SECURITY;
ALTER TABLE steel_box_design_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE scbd_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE scbd_geometry_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE scbd_simulation_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE pcu_girders ENABLE ROW LEVEL SECURITY;
ALTER TABLE prestressing_tendons ENABLE ROW LEVEL SECURITY;
ALTER TABLE tendon_profile_points ENABLE ROW LEVEL SECURITY;
ALTER TABLE prestress_stages ENABLE ROW LEVEL SECURITY;
ALTER TABLE prestress_loss_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE pcu_design_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE rc_biaxial_column_designs ENABLE ROW LEVEL SECURITY;
ALTER TABLE rc_column_rebars ENABLE ROW LEVEL SECURITY;
ALTER TABLE rc_biaxial_load_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE rc_interaction_surfaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE rc_interaction_surface_points ENABLE ROW LEVEL SECURITY;
ALTER TABLE rc_biaxial_design_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE steel_compression_designs ENABLE ROW LEVEL SECURITY;
ALTER TABLE steel_buckling_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE steel_compression_design_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE warehouse_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE warehouse_grid_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE warehouse_levels ENABLE ROW LEVEL SECURITY;
ALTER TABLE warehouse_member_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE warehouse_frames ENABLE ROW LEVEL SECURITY;
ALTER TABLE warehouse_bracing_systems ENABLE ROW LEVEL SECURITY;
ALTER TABLE warehouse_secondary_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE warehouse_load_zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE warehouse_design_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE bim_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE bim_elements ENABLE ROW LEVEL SECURITY;
ALTER TABLE visualization_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE design_check_sets ENABLE ROW LEVEL SECURITY;
ALTER TABLE design_check_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE files ENABLE ROW LEVEL SECURITY;
ALTER TABLE exports ENABLE ROW LEVEL SECURITY;
ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- C) POLICIES
-- ----------------------------------------------------------------------------

-- === PUBLIC REFERENCE tables (public catalog; SELECT to web_anon+authenticated) ===
DROP POLICY IF EXISTS unit_definitions_sel ON unit_definitions;
CREATE POLICY unit_definitions_sel ON unit_definitions FOR SELECT TO web_anon, authenticated USING (true);
DROP POLICY IF EXISTS engineering_standards_sel ON engineering_standards;
CREATE POLICY engineering_standards_sel ON engineering_standards FOR SELECT TO web_anon, authenticated USING (true);
DROP POLICY IF EXISTS material_categories_sel ON material_categories;
CREATE POLICY material_categories_sel ON material_categories FOR SELECT TO web_anon, authenticated USING (true);
DROP POLICY IF EXISTS section_categories_sel ON section_categories;
CREATE POLICY section_categories_sel ON section_categories FOR SELECT TO web_anon, authenticated USING (true);
DROP POLICY IF EXISTS module_categories_sel ON module_categories;
CREATE POLICY module_categories_sel ON module_categories FOR SELECT TO web_anon, authenticated USING (true);
DROP POLICY IF EXISTS module_capabilities_sel ON module_capabilities;
CREATE POLICY module_capabilities_sel ON module_capabilities FOR SELECT TO web_anon, authenticated USING (true);
DROP POLICY IF EXISTS engineering_module_capabilities_sel ON engineering_module_capabilities;
CREATE POLICY engineering_module_capabilities_sel ON engineering_module_capabilities FOR SELECT TO web_anon, authenticated USING (true);
DROP POLICY IF EXISTS module_versions_sel ON module_versions;
CREATE POLICY module_versions_sel ON module_versions FOR SELECT TO web_anon, authenticated USING (true);
DROP POLICY IF EXISTS module_parameter_definitions_sel ON module_parameter_definitions;
CREATE POLICY module_parameter_definitions_sel ON module_parameter_definitions FOR SELECT TO web_anon, authenticated USING (true);

-- === engineering_modules (public catalog; web_anon restricted to active+public) ===
DROP POLICY IF EXISTS engineering_modules_sel_anon ON engineering_modules;
CREATE POLICY engineering_modules_sel_anon ON engineering_modules FOR SELECT TO web_anon USING (is_active AND is_public);
DROP POLICY IF EXISTS engineering_modules_sel ON engineering_modules;
CREATE POLICY engineering_modules_sel ON engineering_modules FOR SELECT TO authenticated USING (true);

-- === materials (system catalog rows + org-owned rows) ===
DROP POLICY IF EXISTS materials_sel_anon ON materials;
CREATE POLICY materials_sel_anon ON materials FOR SELECT TO web_anon USING (is_system);
DROP POLICY IF EXISTS materials_sel ON materials;
CREATE POLICY materials_sel ON materials FOR SELECT TO authenticated USING (is_system OR app_is_org_member(organization_id));
DROP POLICY IF EXISTS materials_ins ON materials;
CREATE POLICY materials_ins ON materials FOR INSERT TO authenticated WITH CHECK (app_is_org_member(organization_id) AND is_system = false);
DROP POLICY IF EXISTS materials_upd ON materials;
CREATE POLICY materials_upd ON materials FOR UPDATE TO authenticated USING (app_is_org_member(organization_id) AND is_system = false) WITH CHECK (app_is_org_member(organization_id) AND is_system = false);
DROP POLICY IF EXISTS materials_del ON materials;
CREATE POLICY materials_del ON materials FOR DELETE TO authenticated USING (app_is_org_member(organization_id) AND is_system = false);

-- === section_profiles (system catalog rows + org-owned rows) ===
DROP POLICY IF EXISTS section_profiles_sel_anon ON section_profiles;
CREATE POLICY section_profiles_sel_anon ON section_profiles FOR SELECT TO web_anon USING (is_system);
DROP POLICY IF EXISTS section_profiles_sel ON section_profiles;
CREATE POLICY section_profiles_sel ON section_profiles FOR SELECT TO authenticated USING (is_system OR app_is_org_member(organization_id));
DROP POLICY IF EXISTS section_profiles_ins ON section_profiles;
CREATE POLICY section_profiles_ins ON section_profiles FOR INSERT TO authenticated WITH CHECK (app_is_org_member(organization_id) AND is_system = false);
DROP POLICY IF EXISTS section_profiles_upd ON section_profiles;
CREATE POLICY section_profiles_upd ON section_profiles FOR UPDATE TO authenticated USING (app_is_org_member(organization_id) AND is_system = false) WITH CHECK (app_is_org_member(organization_id) AND is_system = false);
DROP POLICY IF EXISTS section_profiles_del ON section_profiles;
CREATE POLICY section_profiles_del ON section_profiles FOR DELETE TO authenticated USING (app_is_org_member(organization_id) AND is_system = false);

-- === users (self + org co-members read; self update) ===
DROP POLICY IF EXISTS users_sel ON users;
CREATE POLICY users_sel ON users FOR SELECT TO authenticated USING (id = current_app_user_id() OR EXISTS (SELECT 1 FROM organization_members me JOIN organization_members them ON me.organization_id = them.organization_id WHERE me.user_id = current_app_user_id() AND me.membership_status = 'active' AND them.user_id = users.id));
DROP POLICY IF EXISTS users_upd ON users;
CREATE POLICY users_upd ON users FOR UPDATE TO authenticated USING (id = current_app_user_id()) WITH CHECK (id = current_app_user_id());

-- === organizations ===
DROP POLICY IF EXISTS organizations_sel ON organizations;
CREATE POLICY organizations_sel ON organizations FOR SELECT TO authenticated USING (app_is_org_member(id));
DROP POLICY IF EXISTS organizations_mod ON organizations;
CREATE POLICY organizations_mod ON organizations FOR ALL TO authenticated USING (app_is_org_admin(id)) WITH CHECK (app_is_org_admin(id));

-- === organization_members ===
DROP POLICY IF EXISTS organization_members_sel ON organization_members;
CREATE POLICY organization_members_sel ON organization_members FOR SELECT TO authenticated USING (app_is_org_member(organization_id));
DROP POLICY IF EXISTS organization_members_mod ON organization_members;
CREATE POLICY organization_members_mod ON organization_members FOR ALL TO authenticated USING (app_is_org_admin(organization_id)) WITH CHECK (app_is_org_admin(organization_id));

-- === projects ===
DROP POLICY IF EXISTS projects_sel ON projects;
CREATE POLICY projects_sel ON projects FOR SELECT TO authenticated USING (app_can_access_project(id));
DROP POLICY IF EXISTS projects_mod ON projects;
CREATE POLICY projects_mod ON projects FOR ALL TO authenticated USING (app_can_edit_project(id)) WITH CHECK (app_can_edit_project(id));

-- === project_members ===
DROP POLICY IF EXISTS project_members_sel ON project_members;
CREATE POLICY project_members_sel ON project_members FOR SELECT TO authenticated USING (app_can_access_project(project_id));
DROP POLICY IF EXISTS project_members_mod ON project_members;
CREATE POLICY project_members_mod ON project_members FOR ALL TO authenticated USING (app_can_edit_project(project_id)) WITH CHECK (app_can_edit_project(project_id));

-- === DIRECT project_id tables ===
DROP POLICY IF EXISTS project_module_instances_sel ON project_module_instances;
CREATE POLICY project_module_instances_sel ON project_module_instances FOR SELECT TO authenticated USING (app_can_access_project(project_id));
DROP POLICY IF EXISTS project_module_instances_mod ON project_module_instances;
CREATE POLICY project_module_instances_mod ON project_module_instances FOR ALL TO authenticated USING (app_can_edit_project(project_id)) WITH CHECK (app_can_edit_project(project_id));

DROP POLICY IF EXISTS bridge_models_sel ON bridge_models;
CREATE POLICY bridge_models_sel ON bridge_models FOR SELECT TO authenticated USING (app_can_access_project(project_id));
DROP POLICY IF EXISTS bridge_models_mod ON bridge_models;
CREATE POLICY bridge_models_mod ON bridge_models FOR ALL TO authenticated USING (app_can_edit_project(project_id)) WITH CHECK (app_can_edit_project(project_id));

DROP POLICY IF EXISTS warehouse_models_sel ON warehouse_models;
CREATE POLICY warehouse_models_sel ON warehouse_models FOR SELECT TO authenticated USING (app_can_access_project(project_id));
DROP POLICY IF EXISTS warehouse_models_mod ON warehouse_models;
CREATE POLICY warehouse_models_mod ON warehouse_models FOR ALL TO authenticated USING (app_can_edit_project(project_id)) WITH CHECK (app_can_edit_project(project_id));

DROP POLICY IF EXISTS rc_biaxial_column_designs_sel ON rc_biaxial_column_designs;
CREATE POLICY rc_biaxial_column_designs_sel ON rc_biaxial_column_designs FOR SELECT TO authenticated USING (app_can_access_project(project_id));
DROP POLICY IF EXISTS rc_biaxial_column_designs_mod ON rc_biaxial_column_designs;
CREATE POLICY rc_biaxial_column_designs_mod ON rc_biaxial_column_designs FOR ALL TO authenticated USING (app_can_edit_project(project_id)) WITH CHECK (app_can_edit_project(project_id));

DROP POLICY IF EXISTS steel_compression_designs_sel ON steel_compression_designs;
CREATE POLICY steel_compression_designs_sel ON steel_compression_designs FOR SELECT TO authenticated USING (app_can_access_project(project_id));
DROP POLICY IF EXISTS steel_compression_designs_mod ON steel_compression_designs;
CREATE POLICY steel_compression_designs_mod ON steel_compression_designs FOR ALL TO authenticated USING (app_can_edit_project(project_id)) WITH CHECK (app_can_edit_project(project_id));

DROP POLICY IF EXISTS design_check_sets_sel ON design_check_sets;
CREATE POLICY design_check_sets_sel ON design_check_sets FOR SELECT TO authenticated USING (app_can_access_project(project_id));
DROP POLICY IF EXISTS design_check_sets_mod ON design_check_sets;
CREATE POLICY design_check_sets_mod ON design_check_sets FOR ALL TO authenticated USING (app_can_edit_project(project_id)) WITH CHECK (app_can_edit_project(project_id));

DROP POLICY IF EXISTS bim_models_sel ON bim_models;
CREATE POLICY bim_models_sel ON bim_models FOR SELECT TO authenticated USING (app_can_access_project(project_id));
DROP POLICY IF EXISTS bim_models_mod ON bim_models;
CREATE POLICY bim_models_mod ON bim_models FOR ALL TO authenticated USING (app_can_edit_project(project_id)) WITH CHECK (app_can_edit_project(project_id));

DROP POLICY IF EXISTS visualization_states_sel ON visualization_states;
CREATE POLICY visualization_states_sel ON visualization_states FOR SELECT TO authenticated USING (app_can_access_project(project_id));
DROP POLICY IF EXISTS visualization_states_mod ON visualization_states;
CREATE POLICY visualization_states_mod ON visualization_states FOR ALL TO authenticated USING (app_can_edit_project(project_id)) WITH CHECK (app_can_edit_project(project_id));

DROP POLICY IF EXISTS exports_sel ON exports;
CREATE POLICY exports_sel ON exports FOR SELECT TO authenticated USING (app_can_access_project(project_id));
DROP POLICY IF EXISTS exports_mod ON exports;
CREATE POLICY exports_mod ON exports FOR ALL TO authenticated USING (app_can_edit_project(project_id)) WITH CHECK (app_can_edit_project(project_id));

DROP POLICY IF EXISTS reports_sel ON reports;
CREATE POLICY reports_sel ON reports FOR SELECT TO authenticated USING (app_can_access_project(project_id));
DROP POLICY IF EXISTS reports_mod ON reports;
CREATE POLICY reports_mod ON reports FOR ALL TO authenticated USING (app_can_edit_project(project_id)) WITH CHECK (app_can_edit_project(project_id));

-- === files (organization_id direct) ===
DROP POLICY IF EXISTS files_sel ON files;
CREATE POLICY files_sel ON files FOR SELECT TO authenticated USING (app_is_org_member(organization_id));
DROP POLICY IF EXISTS files_mod ON files;
CREATE POLICY files_mod ON files FOR ALL TO authenticated USING (app_is_org_member(organization_id)) WITH CHECK (app_is_org_member(organization_id));

-- === structural_models (direct project_id) ===
DROP POLICY IF EXISTS structural_models_sel ON structural_models;
CREATE POLICY structural_models_sel ON structural_models FOR SELECT TO authenticated USING (app_can_access_project(project_id));
DROP POLICY IF EXISTS structural_models_mod ON structural_models;
CREATE POLICY structural_models_mod ON structural_models FOR ALL TO authenticated USING (app_can_edit_project(project_id)) WITH CHECK (app_can_edit_project(project_id));

-- === PARENT-RESOLVED EDITABLE tables ===
DROP POLICY IF EXISTS module_instance_revisions_sel ON module_instance_revisions;
CREATE POLICY module_instance_revisions_sel ON module_instance_revisions FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_instance(module_instance_id)));
DROP POLICY IF EXISTS module_instance_revisions_mod ON module_instance_revisions;
CREATE POLICY module_instance_revisions_mod ON module_instance_revisions FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_instance(module_instance_id))) WITH CHECK (app_can_edit_project(app_project_of_instance(module_instance_id)));

DROP POLICY IF EXISTS module_instance_parameters_sel ON module_instance_parameters;
CREATE POLICY module_instance_parameters_sel ON module_instance_parameters FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_revision(module_instance_revision_id)));
DROP POLICY IF EXISTS module_instance_parameters_mod ON module_instance_parameters;
CREATE POLICY module_instance_parameters_mod ON module_instance_parameters FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_revision(module_instance_revision_id))) WITH CHECK (app_can_edit_project(app_project_of_revision(module_instance_revision_id)));

DROP POLICY IF EXISTS structural_nodes_sel ON structural_nodes;
CREATE POLICY structural_nodes_sel ON structural_nodes FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_model(structural_model_id)));
DROP POLICY IF EXISTS structural_nodes_mod ON structural_nodes;
CREATE POLICY structural_nodes_mod ON structural_nodes FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_model(structural_model_id))) WITH CHECK (app_can_edit_project(app_project_of_model(structural_model_id)));

DROP POLICY IF EXISTS structural_elements_sel ON structural_elements;
CREATE POLICY structural_elements_sel ON structural_elements FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_model(structural_model_id)));
DROP POLICY IF EXISTS structural_elements_mod ON structural_elements;
CREATE POLICY structural_elements_mod ON structural_elements FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_model(structural_model_id))) WITH CHECK (app_can_edit_project(app_project_of_model(structural_model_id)));

DROP POLICY IF EXISTS structural_element_nodes_sel ON structural_element_nodes;
CREATE POLICY structural_element_nodes_sel ON structural_element_nodes FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_element(structural_element_id)));
DROP POLICY IF EXISTS structural_element_nodes_mod ON structural_element_nodes;
CREATE POLICY structural_element_nodes_mod ON structural_element_nodes FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_element(structural_element_id))) WITH CHECK (app_can_edit_project(app_project_of_element(structural_element_id)));

DROP POLICY IF EXISTS supports_sel ON supports;
CREATE POLICY supports_sel ON supports FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_model(structural_model_id)));
DROP POLICY IF EXISTS supports_mod ON supports;
CREATE POLICY supports_mod ON supports FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_model(structural_model_id))) WITH CHECK (app_can_edit_project(app_project_of_model(structural_model_id)));

DROP POLICY IF EXISTS element_releases_sel ON element_releases;
CREATE POLICY element_releases_sel ON element_releases FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_element(structural_element_id)));
DROP POLICY IF EXISTS element_releases_mod ON element_releases;
CREATE POLICY element_releases_mod ON element_releases FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_element(structural_element_id))) WITH CHECK (app_can_edit_project(app_project_of_element(structural_element_id)));

DROP POLICY IF EXISTS load_cases_sel ON load_cases;
CREATE POLICY load_cases_sel ON load_cases FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_model(structural_model_id)));
DROP POLICY IF EXISTS load_cases_mod ON load_cases;
CREATE POLICY load_cases_mod ON load_cases FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_model(structural_model_id))) WITH CHECK (app_can_edit_project(app_project_of_model(structural_model_id)));

DROP POLICY IF EXISTS load_combinations_sel ON load_combinations;
CREATE POLICY load_combinations_sel ON load_combinations FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_model(structural_model_id)));
DROP POLICY IF EXISTS load_combinations_mod ON load_combinations;
CREATE POLICY load_combinations_mod ON load_combinations FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_model(structural_model_id))) WITH CHECK (app_can_edit_project(app_project_of_model(structural_model_id)));

DROP POLICY IF EXISTS load_combination_items_sel ON load_combination_items;
CREATE POLICY load_combination_items_sel ON load_combination_items FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_combination(load_combination_id)));
DROP POLICY IF EXISTS load_combination_items_mod ON load_combination_items;
CREATE POLICY load_combination_items_mod ON load_combination_items FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_combination(load_combination_id))) WITH CHECK (app_can_edit_project(app_project_of_combination(load_combination_id)));

DROP POLICY IF EXISTS nodal_loads_sel ON nodal_loads;
CREATE POLICY nodal_loads_sel ON nodal_loads FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_loadcase(load_case_id)));
DROP POLICY IF EXISTS nodal_loads_mod ON nodal_loads;
CREATE POLICY nodal_loads_mod ON nodal_loads FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_loadcase(load_case_id))) WITH CHECK (app_can_edit_project(app_project_of_loadcase(load_case_id)));

DROP POLICY IF EXISTS element_loads_sel ON element_loads;
CREATE POLICY element_loads_sel ON element_loads FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_loadcase(load_case_id)));
DROP POLICY IF EXISTS element_loads_mod ON element_loads;
CREATE POLICY element_loads_mod ON element_loads FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_loadcase(load_case_id))) WITH CHECK (app_can_edit_project(app_project_of_loadcase(load_case_id)));

DROP POLICY IF EXISTS analysis_runs_sel ON analysis_runs;
CREATE POLICY analysis_runs_sel ON analysis_runs FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_model(structural_model_id)));
DROP POLICY IF EXISTS analysis_runs_mod ON analysis_runs;
CREATE POLICY analysis_runs_mod ON analysis_runs FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_model(structural_model_id))) WITH CHECK (app_can_edit_project(app_project_of_model(structural_model_id)));

DROP POLICY IF EXISTS analysis_run_cases_sel ON analysis_run_cases;
CREATE POLICY analysis_run_cases_sel ON analysis_run_cases FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_run(analysis_run_id)));
DROP POLICY IF EXISTS analysis_run_cases_mod ON analysis_run_cases;
CREATE POLICY analysis_run_cases_mod ON analysis_run_cases FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_run(analysis_run_id))) WITH CHECK (app_can_edit_project(app_project_of_run(analysis_run_id)));

DROP POLICY IF EXISTS calculation_steps_sel ON calculation_steps;
CREATE POLICY calculation_steps_sel ON calculation_steps FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_run(analysis_run_id)));
DROP POLICY IF EXISTS calculation_steps_mod ON calculation_steps;
CREATE POLICY calculation_steps_mod ON calculation_steps FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_run(analysis_run_id))) WITH CHECK (app_can_edit_project(app_project_of_run(analysis_run_id)));

DROP POLICY IF EXISTS analysis_matrices_sel ON analysis_matrices;
CREATE POLICY analysis_matrices_sel ON analysis_matrices FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_run(analysis_run_id)));
DROP POLICY IF EXISTS analysis_matrices_mod ON analysis_matrices;
CREATE POLICY analysis_matrices_mod ON analysis_matrices FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_run(analysis_run_id))) WITH CHECK (app_can_edit_project(app_project_of_run(analysis_run_id)));

DROP POLICY IF EXISTS analysis_messages_sel ON analysis_messages;
CREATE POLICY analysis_messages_sel ON analysis_messages FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_run(analysis_run_id)));
DROP POLICY IF EXISTS analysis_messages_mod ON analysis_messages;
CREATE POLICY analysis_messages_mod ON analysis_messages FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_run(analysis_run_id))) WITH CHECK (app_can_edit_project(app_project_of_run(analysis_run_id)));

DROP POLICY IF EXISTS frame_2d_models_sel ON frame_2d_models;
CREATE POLICY frame_2d_models_sel ON frame_2d_models FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_model(structural_model_id)));
DROP POLICY IF EXISTS frame_2d_models_mod ON frame_2d_models;
CREATE POLICY frame_2d_models_mod ON frame_2d_models FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_model(structural_model_id))) WITH CHECK (app_can_edit_project(app_project_of_model(structural_model_id)));

DROP POLICY IF EXISTS frame_2d_member_properties_sel ON frame_2d_member_properties;
CREATE POLICY frame_2d_member_properties_sel ON frame_2d_member_properties FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_element(structural_element_id)));
DROP POLICY IF EXISTS frame_2d_member_properties_mod ON frame_2d_member_properties;
CREATE POLICY frame_2d_member_properties_mod ON frame_2d_member_properties FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_element(structural_element_id))) WITH CHECK (app_can_edit_project(app_project_of_element(structural_element_id)));

DROP POLICY IF EXISTS truss_model_settings_sel ON truss_model_settings;
CREATE POLICY truss_model_settings_sel ON truss_model_settings FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_model(structural_model_id)));
DROP POLICY IF EXISTS truss_model_settings_mod ON truss_model_settings;
CREATE POLICY truss_model_settings_mod ON truss_model_settings FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_model(structural_model_id))) WITH CHECK (app_can_edit_project(app_project_of_model(structural_model_id)));

DROP POLICY IF EXISTS flexibility_models_sel ON flexibility_models;
CREATE POLICY flexibility_models_sel ON flexibility_models FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_model(structural_model_id)));
DROP POLICY IF EXISTS flexibility_models_mod ON flexibility_models;
CREATE POLICY flexibility_models_mod ON flexibility_models FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_model(structural_model_id))) WITH CHECK (app_can_edit_project(app_project_of_model(structural_model_id)));

DROP POLICY IF EXISTS flexibility_redundants_sel ON flexibility_redundants;
CREATE POLICY flexibility_redundants_sel ON flexibility_redundants FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_flexmodel(flexibility_model_id)));
DROP POLICY IF EXISTS flexibility_redundants_mod ON flexibility_redundants;
CREATE POLICY flexibility_redundants_mod ON flexibility_redundants FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_flexmodel(flexibility_model_id))) WITH CHECK (app_can_edit_project(app_project_of_flexmodel(flexibility_model_id)));

DROP POLICY IF EXISTS flexibility_coefficients_sel ON flexibility_coefficients;
CREATE POLICY flexibility_coefficients_sel ON flexibility_coefficients FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_run(analysis_run_id)));
DROP POLICY IF EXISTS flexibility_coefficients_mod ON flexibility_coefficients;
CREATE POLICY flexibility_coefficients_mod ON flexibility_coefficients FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_run(analysis_run_id))) WITH CHECK (app_can_edit_project(app_project_of_run(analysis_run_id)));

DROP POLICY IF EXISTS compatibility_equations_sel ON compatibility_equations;
CREATE POLICY compatibility_equations_sel ON compatibility_equations FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_run(analysis_run_id)));
DROP POLICY IF EXISTS compatibility_equations_mod ON compatibility_equations;
CREATE POLICY compatibility_equations_mod ON compatibility_equations FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_run(analysis_run_id))) WITH CHECK (app_can_edit_project(app_project_of_run(analysis_run_id)));

DROP POLICY IF EXISTS bridge_spans_sel ON bridge_spans;
CREATE POLICY bridge_spans_sel ON bridge_spans FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_bridge(bridge_model_id)));
DROP POLICY IF EXISTS bridge_spans_mod ON bridge_spans;
CREATE POLICY bridge_spans_mod ON bridge_spans FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_bridge(bridge_model_id))) WITH CHECK (app_can_edit_project(app_project_of_bridge(bridge_model_id)));

DROP POLICY IF EXISTS bridge_decks_sel ON bridge_decks;
CREATE POLICY bridge_decks_sel ON bridge_decks FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_bridge(bridge_model_id)));
DROP POLICY IF EXISTS bridge_decks_mod ON bridge_decks;
CREATE POLICY bridge_decks_mod ON bridge_decks FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_bridge(bridge_model_id))) WITH CHECK (app_can_edit_project(app_project_of_bridge(bridge_model_id)));

DROP POLICY IF EXISTS bridge_substructures_sel ON bridge_substructures;
CREATE POLICY bridge_substructures_sel ON bridge_substructures FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_bridge(bridge_model_id)));
DROP POLICY IF EXISTS bridge_substructures_mod ON bridge_substructures;
CREATE POLICY bridge_substructures_mod ON bridge_substructures FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_bridge(bridge_model_id))) WITH CHECK (app_can_edit_project(app_project_of_bridge(bridge_model_id)));

DROP POLICY IF EXISTS bridge_bearings_sel ON bridge_bearings;
CREATE POLICY bridge_bearings_sel ON bridge_bearings FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_bridge(bridge_model_id)));
DROP POLICY IF EXISTS bridge_bearings_mod ON bridge_bearings;
CREATE POLICY bridge_bearings_mod ON bridge_bearings FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_bridge(bridge_model_id))) WITH CHECK (app_can_edit_project(app_project_of_bridge(bridge_model_id)));

DROP POLICY IF EXISTS bridge_load_lanes_sel ON bridge_load_lanes;
CREATE POLICY bridge_load_lanes_sel ON bridge_load_lanes FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_bridge(bridge_model_id)));
DROP POLICY IF EXISTS bridge_load_lanes_mod ON bridge_load_lanes;
CREATE POLICY bridge_load_lanes_mod ON bridge_load_lanes FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_bridge(bridge_model_id))) WITH CHECK (app_can_edit_project(app_project_of_bridge(bridge_model_id)));

DROP POLICY IF EXISTS bridge_vehicle_definitions_sel ON bridge_vehicle_definitions;
CREATE POLICY bridge_vehicle_definitions_sel ON bridge_vehicle_definitions FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_bridge(bridge_model_id)));
DROP POLICY IF EXISTS bridge_vehicle_definitions_mod ON bridge_vehicle_definitions;
CREATE POLICY bridge_vehicle_definitions_mod ON bridge_vehicle_definitions FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_bridge(bridge_model_id))) WITH CHECK (app_can_edit_project(app_project_of_bridge(bridge_model_id)));

DROP POLICY IF EXISTS steel_box_girders_sel ON steel_box_girders;
CREATE POLICY steel_box_girders_sel ON steel_box_girders FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_bridge(bridge_model_id)));
DROP POLICY IF EXISTS steel_box_girders_mod ON steel_box_girders;
CREATE POLICY steel_box_girders_mod ON steel_box_girders FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_bridge(bridge_model_id))) WITH CHECK (app_can_edit_project(app_project_of_bridge(bridge_model_id)));

DROP POLICY IF EXISTS steel_box_section_stations_sel ON steel_box_section_stations;
CREATE POLICY steel_box_section_stations_sel ON steel_box_section_stations FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_steelbox(steel_box_girder_id)));
DROP POLICY IF EXISTS steel_box_section_stations_mod ON steel_box_section_stations;
CREATE POLICY steel_box_section_stations_mod ON steel_box_section_stations FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_steelbox(steel_box_girder_id))) WITH CHECK (app_can_edit_project(app_project_of_steelbox(steel_box_girder_id)));

DROP POLICY IF EXISTS steel_box_plate_components_sel ON steel_box_plate_components;
CREATE POLICY steel_box_plate_components_sel ON steel_box_plate_components FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_steelbox(steel_box_girder_id)));
DROP POLICY IF EXISTS steel_box_plate_components_mod ON steel_box_plate_components;
CREATE POLICY steel_box_plate_components_mod ON steel_box_plate_components FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_steelbox(steel_box_girder_id))) WITH CHECK (app_can_edit_project(app_project_of_steelbox(steel_box_girder_id)));

DROP POLICY IF EXISTS steel_box_stiffeners_sel ON steel_box_stiffeners;
CREATE POLICY steel_box_stiffeners_sel ON steel_box_stiffeners FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_steelbox(steel_box_girder_id)));
DROP POLICY IF EXISTS steel_box_stiffeners_mod ON steel_box_stiffeners;
CREATE POLICY steel_box_stiffeners_mod ON steel_box_stiffeners FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_steelbox(steel_box_girder_id))) WITH CHECK (app_can_edit_project(app_project_of_steelbox(steel_box_girder_id)));

DROP POLICY IF EXISTS steel_box_diaphragms_sel ON steel_box_diaphragms;
CREATE POLICY steel_box_diaphragms_sel ON steel_box_diaphragms FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_steelbox(steel_box_girder_id)));
DROP POLICY IF EXISTS steel_box_diaphragms_mod ON steel_box_diaphragms;
CREATE POLICY steel_box_diaphragms_mod ON steel_box_diaphragms FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_steelbox(steel_box_girder_id))) WITH CHECK (app_can_edit_project(app_project_of_steelbox(steel_box_girder_id)));

DROP POLICY IF EXISTS steel_box_shear_studs_sel ON steel_box_shear_studs;
CREATE POLICY steel_box_shear_studs_sel ON steel_box_shear_studs FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_steelbox(steel_box_girder_id)));
DROP POLICY IF EXISTS steel_box_shear_studs_mod ON steel_box_shear_studs;
CREATE POLICY steel_box_shear_studs_mod ON steel_box_shear_studs FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_steelbox(steel_box_girder_id))) WITH CHECK (app_can_edit_project(app_project_of_steelbox(steel_box_girder_id)));

DROP POLICY IF EXISTS bridge_construction_stages_sel ON bridge_construction_stages;
CREATE POLICY bridge_construction_stages_sel ON bridge_construction_stages FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_bridge(bridge_model_id)));
DROP POLICY IF EXISTS bridge_construction_stages_mod ON bridge_construction_stages;
CREATE POLICY bridge_construction_stages_mod ON bridge_construction_stages FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_bridge(bridge_model_id))) WITH CHECK (app_can_edit_project(app_project_of_bridge(bridge_model_id)));

DROP POLICY IF EXISTS steel_box_design_results_sel ON steel_box_design_results;
CREATE POLICY steel_box_design_results_sel ON steel_box_design_results FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_run(analysis_run_id)));
DROP POLICY IF EXISTS steel_box_design_results_mod ON steel_box_design_results;
CREATE POLICY steel_box_design_results_mod ON steel_box_design_results FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_run(analysis_run_id))) WITH CHECK (app_can_edit_project(app_project_of_run(analysis_run_id)));

DROP POLICY IF EXISTS scbd_models_sel ON scbd_models;
CREATE POLICY scbd_models_sel ON scbd_models FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_bridge(bridge_model_id)));
DROP POLICY IF EXISTS scbd_models_mod ON scbd_models;
CREATE POLICY scbd_models_mod ON scbd_models FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_bridge(bridge_model_id))) WITH CHECK (app_can_edit_project(app_project_of_bridge(bridge_model_id)));

DROP POLICY IF EXISTS scbd_geometry_variants_sel ON scbd_geometry_variants;
CREATE POLICY scbd_geometry_variants_sel ON scbd_geometry_variants FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_scbdmodel(scbd_model_id)));
DROP POLICY IF EXISTS scbd_geometry_variants_mod ON scbd_geometry_variants;
CREATE POLICY scbd_geometry_variants_mod ON scbd_geometry_variants FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_scbdmodel(scbd_model_id))) WITH CHECK (app_can_edit_project(app_project_of_scbdmodel(scbd_model_id)));

DROP POLICY IF EXISTS scbd_simulation_runs_sel ON scbd_simulation_runs;
CREATE POLICY scbd_simulation_runs_sel ON scbd_simulation_runs FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_scbdvariant(scbd_geometry_variant_id)));
DROP POLICY IF EXISTS scbd_simulation_runs_mod ON scbd_simulation_runs;
CREATE POLICY scbd_simulation_runs_mod ON scbd_simulation_runs FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_scbdvariant(scbd_geometry_variant_id))) WITH CHECK (app_can_edit_project(app_project_of_scbdvariant(scbd_geometry_variant_id)));

DROP POLICY IF EXISTS pcu_girders_sel ON pcu_girders;
CREATE POLICY pcu_girders_sel ON pcu_girders FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_bridge(bridge_model_id)));
DROP POLICY IF EXISTS pcu_girders_mod ON pcu_girders;
CREATE POLICY pcu_girders_mod ON pcu_girders FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_bridge(bridge_model_id))) WITH CHECK (app_can_edit_project(app_project_of_bridge(bridge_model_id)));

DROP POLICY IF EXISTS prestressing_tendons_sel ON prestressing_tendons;
CREATE POLICY prestressing_tendons_sel ON prestressing_tendons FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_pcu(pcu_girder_id)));
DROP POLICY IF EXISTS prestressing_tendons_mod ON prestressing_tendons;
CREATE POLICY prestressing_tendons_mod ON prestressing_tendons FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_pcu(pcu_girder_id))) WITH CHECK (app_can_edit_project(app_project_of_pcu(pcu_girder_id)));

DROP POLICY IF EXISTS tendon_profile_points_sel ON tendon_profile_points;
CREATE POLICY tendon_profile_points_sel ON tendon_profile_points FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_tendon(prestressing_tendon_id)));
DROP POLICY IF EXISTS tendon_profile_points_mod ON tendon_profile_points;
CREATE POLICY tendon_profile_points_mod ON tendon_profile_points FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_tendon(prestressing_tendon_id))) WITH CHECK (app_can_edit_project(app_project_of_tendon(prestressing_tendon_id)));

DROP POLICY IF EXISTS prestress_stages_sel ON prestress_stages;
CREATE POLICY prestress_stages_sel ON prestress_stages FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_pcu(pcu_girder_id)));
DROP POLICY IF EXISTS prestress_stages_mod ON prestress_stages;
CREATE POLICY prestress_stages_mod ON prestress_stages FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_pcu(pcu_girder_id))) WITH CHECK (app_can_edit_project(app_project_of_pcu(pcu_girder_id)));

DROP POLICY IF EXISTS prestress_loss_results_sel ON prestress_loss_results;
CREATE POLICY prestress_loss_results_sel ON prestress_loss_results FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_tendon(prestressing_tendon_id)));
DROP POLICY IF EXISTS prestress_loss_results_mod ON prestress_loss_results;
CREATE POLICY prestress_loss_results_mod ON prestress_loss_results FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_tendon(prestressing_tendon_id))) WITH CHECK (app_can_edit_project(app_project_of_tendon(prestressing_tendon_id)));

DROP POLICY IF EXISTS pcu_design_results_sel ON pcu_design_results;
CREATE POLICY pcu_design_results_sel ON pcu_design_results FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_run(analysis_run_id)));
DROP POLICY IF EXISTS pcu_design_results_mod ON pcu_design_results;
CREATE POLICY pcu_design_results_mod ON pcu_design_results FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_run(analysis_run_id))) WITH CHECK (app_can_edit_project(app_project_of_run(analysis_run_id)));

DROP POLICY IF EXISTS rc_column_rebars_sel ON rc_column_rebars;
CREATE POLICY rc_column_rebars_sel ON rc_column_rebars FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_rcdesign(rc_biaxial_column_design_id)));
DROP POLICY IF EXISTS rc_column_rebars_mod ON rc_column_rebars;
CREATE POLICY rc_column_rebars_mod ON rc_column_rebars FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_rcdesign(rc_biaxial_column_design_id))) WITH CHECK (app_can_edit_project(app_project_of_rcdesign(rc_biaxial_column_design_id)));

DROP POLICY IF EXISTS rc_biaxial_load_cases_sel ON rc_biaxial_load_cases;
CREATE POLICY rc_biaxial_load_cases_sel ON rc_biaxial_load_cases FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_rcdesign(rc_biaxial_column_design_id)));
DROP POLICY IF EXISTS rc_biaxial_load_cases_mod ON rc_biaxial_load_cases;
CREATE POLICY rc_biaxial_load_cases_mod ON rc_biaxial_load_cases FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_rcdesign(rc_biaxial_column_design_id))) WITH CHECK (app_can_edit_project(app_project_of_rcdesign(rc_biaxial_column_design_id)));

DROP POLICY IF EXISTS rc_interaction_surfaces_sel ON rc_interaction_surfaces;
CREATE POLICY rc_interaction_surfaces_sel ON rc_interaction_surfaces FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_rcdesign(rc_biaxial_column_design_id)));
DROP POLICY IF EXISTS rc_interaction_surfaces_mod ON rc_interaction_surfaces;
CREATE POLICY rc_interaction_surfaces_mod ON rc_interaction_surfaces FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_rcdesign(rc_biaxial_column_design_id))) WITH CHECK (app_can_edit_project(app_project_of_rcdesign(rc_biaxial_column_design_id)));

DROP POLICY IF EXISTS rc_biaxial_design_results_sel ON rc_biaxial_design_results;
CREATE POLICY rc_biaxial_design_results_sel ON rc_biaxial_design_results FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_rcdesign(rc_biaxial_column_design_id)));
DROP POLICY IF EXISTS rc_biaxial_design_results_mod ON rc_biaxial_design_results;
CREATE POLICY rc_biaxial_design_results_mod ON rc_biaxial_design_results FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_rcdesign(rc_biaxial_column_design_id))) WITH CHECK (app_can_edit_project(app_project_of_rcdesign(rc_biaxial_column_design_id)));

DROP POLICY IF EXISTS steel_buckling_checks_sel ON steel_buckling_checks;
CREATE POLICY steel_buckling_checks_sel ON steel_buckling_checks FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_steelcomp(steel_compression_design_id)));
DROP POLICY IF EXISTS steel_buckling_checks_mod ON steel_buckling_checks;
CREATE POLICY steel_buckling_checks_mod ON steel_buckling_checks FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_steelcomp(steel_compression_design_id))) WITH CHECK (app_can_edit_project(app_project_of_steelcomp(steel_compression_design_id)));

DROP POLICY IF EXISTS steel_compression_design_results_sel ON steel_compression_design_results;
CREATE POLICY steel_compression_design_results_sel ON steel_compression_design_results FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_steelcomp(steel_compression_design_id)));
DROP POLICY IF EXISTS steel_compression_design_results_mod ON steel_compression_design_results;
CREATE POLICY steel_compression_design_results_mod ON steel_compression_design_results FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_steelcomp(steel_compression_design_id))) WITH CHECK (app_can_edit_project(app_project_of_steelcomp(steel_compression_design_id)));

DROP POLICY IF EXISTS warehouse_grid_lines_sel ON warehouse_grid_lines;
CREATE POLICY warehouse_grid_lines_sel ON warehouse_grid_lines FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_warehouse(warehouse_model_id)));
DROP POLICY IF EXISTS warehouse_grid_lines_mod ON warehouse_grid_lines;
CREATE POLICY warehouse_grid_lines_mod ON warehouse_grid_lines FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_warehouse(warehouse_model_id))) WITH CHECK (app_can_edit_project(app_project_of_warehouse(warehouse_model_id)));

DROP POLICY IF EXISTS warehouse_levels_sel ON warehouse_levels;
CREATE POLICY warehouse_levels_sel ON warehouse_levels FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_warehouse(warehouse_model_id)));
DROP POLICY IF EXISTS warehouse_levels_mod ON warehouse_levels;
CREATE POLICY warehouse_levels_mod ON warehouse_levels FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_warehouse(warehouse_model_id))) WITH CHECK (app_can_edit_project(app_project_of_warehouse(warehouse_model_id)));

DROP POLICY IF EXISTS warehouse_member_groups_sel ON warehouse_member_groups;
CREATE POLICY warehouse_member_groups_sel ON warehouse_member_groups FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_warehouse(warehouse_model_id)));
DROP POLICY IF EXISTS warehouse_member_groups_mod ON warehouse_member_groups;
CREATE POLICY warehouse_member_groups_mod ON warehouse_member_groups FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_warehouse(warehouse_model_id))) WITH CHECK (app_can_edit_project(app_project_of_warehouse(warehouse_model_id)));

DROP POLICY IF EXISTS warehouse_frames_sel ON warehouse_frames;
CREATE POLICY warehouse_frames_sel ON warehouse_frames FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_warehouse(warehouse_model_id)));
DROP POLICY IF EXISTS warehouse_frames_mod ON warehouse_frames;
CREATE POLICY warehouse_frames_mod ON warehouse_frames FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_warehouse(warehouse_model_id))) WITH CHECK (app_can_edit_project(app_project_of_warehouse(warehouse_model_id)));

DROP POLICY IF EXISTS warehouse_bracing_systems_sel ON warehouse_bracing_systems;
CREATE POLICY warehouse_bracing_systems_sel ON warehouse_bracing_systems FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_warehouse(warehouse_model_id)));
DROP POLICY IF EXISTS warehouse_bracing_systems_mod ON warehouse_bracing_systems;
CREATE POLICY warehouse_bracing_systems_mod ON warehouse_bracing_systems FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_warehouse(warehouse_model_id))) WITH CHECK (app_can_edit_project(app_project_of_warehouse(warehouse_model_id)));

DROP POLICY IF EXISTS warehouse_secondary_members_sel ON warehouse_secondary_members;
CREATE POLICY warehouse_secondary_members_sel ON warehouse_secondary_members FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_warehouse(warehouse_model_id)));
DROP POLICY IF EXISTS warehouse_secondary_members_mod ON warehouse_secondary_members;
CREATE POLICY warehouse_secondary_members_mod ON warehouse_secondary_members FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_warehouse(warehouse_model_id))) WITH CHECK (app_can_edit_project(app_project_of_warehouse(warehouse_model_id)));

DROP POLICY IF EXISTS warehouse_load_zones_sel ON warehouse_load_zones;
CREATE POLICY warehouse_load_zones_sel ON warehouse_load_zones FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_warehouse(warehouse_model_id)));
DROP POLICY IF EXISTS warehouse_load_zones_mod ON warehouse_load_zones;
CREATE POLICY warehouse_load_zones_mod ON warehouse_load_zones FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_warehouse(warehouse_model_id))) WITH CHECK (app_can_edit_project(app_project_of_warehouse(warehouse_model_id)));

DROP POLICY IF EXISTS warehouse_design_results_sel ON warehouse_design_results;
CREATE POLICY warehouse_design_results_sel ON warehouse_design_results FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_run(analysis_run_id)));
DROP POLICY IF EXISTS warehouse_design_results_mod ON warehouse_design_results;
CREATE POLICY warehouse_design_results_mod ON warehouse_design_results FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_run(analysis_run_id))) WITH CHECK (app_can_edit_project(app_project_of_run(analysis_run_id)));

DROP POLICY IF EXISTS bim_elements_sel ON bim_elements;
CREATE POLICY bim_elements_sel ON bim_elements FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_bimmodel(bim_model_id)));
DROP POLICY IF EXISTS bim_elements_mod ON bim_elements;
CREATE POLICY bim_elements_mod ON bim_elements FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_bimmodel(bim_model_id))) WITH CHECK (app_can_edit_project(app_project_of_bimmodel(bim_model_id)));

DROP POLICY IF EXISTS design_check_items_sel ON design_check_items;
CREATE POLICY design_check_items_sel ON design_check_items FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_checkset(design_check_set_id)));
DROP POLICY IF EXISTS design_check_items_mod ON design_check_items;
CREATE POLICY design_check_items_mod ON design_check_items FOR ALL TO authenticated USING (app_can_edit_project(app_project_of_checkset(design_check_set_id))) WITH CHECK (app_can_edit_project(app_project_of_checkset(design_check_set_id)));

-- === RESULT tables [SELECT only] (writes via service_role bypass) ===
DROP POLICY IF EXISTS node_displacement_results_sel ON node_displacement_results;
CREATE POLICY node_displacement_results_sel ON node_displacement_results FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_runcase(analysis_run_case_id)));

DROP POLICY IF EXISTS node_reaction_results_sel ON node_reaction_results;
CREATE POLICY node_reaction_results_sel ON node_reaction_results FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_runcase(analysis_run_case_id)));

DROP POLICY IF EXISTS element_force_results_sel ON element_force_results;
CREATE POLICY element_force_results_sel ON element_force_results FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_runcase(analysis_run_case_id)));

DROP POLICY IF EXISTS element_stress_results_sel ON element_stress_results;
CREATE POLICY element_stress_results_sel ON element_stress_results FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_runcase(analysis_run_case_id)));

DROP POLICY IF EXISTS internal_force_diagram_points_sel ON internal_force_diagram_points;
CREATE POLICY internal_force_diagram_points_sel ON internal_force_diagram_points FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_runcase(analysis_run_case_id)));

DROP POLICY IF EXISTS frame_2d_member_end_forces_sel ON frame_2d_member_end_forces;
CREATE POLICY frame_2d_member_end_forces_sel ON frame_2d_member_end_forces FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_runcase(analysis_run_case_id)));

DROP POLICY IF EXISTS truss_member_results_sel ON truss_member_results;
CREATE POLICY truss_member_results_sel ON truss_member_results FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_runcase(analysis_run_case_id)));

DROP POLICY IF EXISTS rc_interaction_surface_points_sel ON rc_interaction_surface_points;
CREATE POLICY rc_interaction_surface_points_sel ON rc_interaction_surface_points FOR SELECT TO authenticated USING (app_can_access_project(app_project_of_rcsurface(interaction_surface_id)));

-- === audit_logs (SELECT only; insert via SECURITY DEFINER trigger) ===
DROP POLICY IF EXISTS audit_logs_sel ON audit_logs;
CREATE POLICY audit_logs_sel ON audit_logs FOR SELECT TO authenticated USING (app_is_org_member(organization_id));

-- ############################################################################  [34_grants]
-- ============================================================================
-- 34  Privilege grants for the PostgREST API roles.
--     Row visibility/mutability is governed by RLS (fragment 33); these GRANTs
--     only open the table-level door. service_role bypasses RLS entirely.
-- ============================================================================

-- service_role: full internal access.
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;

-- authenticated: table-level read + write everywhere; RLS narrows it per tenant.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;

-- audit_logs is append-only for authenticated: read (RLS-scoped) but never mutate.
-- (Rows are written by the SECURITY DEFINER audit trigger, not by direct DML.)
REVOKE INSERT, UPDATE, DELETE ON audit_logs FROM authenticated;
GRANT SELECT ON audit_logs TO authenticated;

-- web_anon: read-only access to the public catalog ONLY.
GRANT SELECT ON
  module_categories,
  engineering_modules,
  module_capabilities,
  engineering_module_capabilities,
  module_versions,
  module_parameter_definitions,
  engineering_standards,
  unit_definitions,
  material_categories,
  section_categories,
  materials,
  section_profiles
TO web_anon;

-- ############################################################################  [35_views]
-- ============================================================================
-- 35_views.sql
-- Read-only reporting views. Every view is created WITH (security_invoker = true)
-- so that the RLS policies of the querying user are applied (the view does not
-- run with the privileges of its owner). All joins are LEFT joins and aggregate
-- subqueries so that missing child rows never raise an error.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) v_project_module_summary
--    One row per project module instance with its organization, project, module
--    catalog info, current revision number, instance (model) status, and the
--    latest analysis run status/date for the current revision.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_project_module_summary
WITH (security_invoker = true) AS
SELECT
    pmi.id                              AS project_module_instance_id,
    o.id                               AS organization_id,
    o.name                             AS organization_name,
    p.id                               AS project_id,
    p.name                             AS project_name,
    em.code                            AS module_code,
    em.name                            AS module_name,
    pmi.name                           AS instance_name,
    mir.revision_number                AS revision_number,
    pmi.status                         AS model_status,
    latest.status                      AS latest_analysis_status,
    latest.completed_at                AS latest_analysis_date
FROM project_module_instances pmi
LEFT JOIN projects p
       ON p.id = pmi.project_id
LEFT JOIN organizations o
       ON o.id = p.organization_id
LEFT JOIN engineering_modules em
       ON em.id = pmi.engineering_module_id
LEFT JOIN module_instance_revisions mir
       ON mir.id = pmi.current_revision_id
LEFT JOIN LATERAL (
    SELECT ar.status, ar.completed_at
    FROM structural_models sm
    JOIN analysis_runs ar
      ON ar.structural_model_id = sm.id
    WHERE sm.module_instance_revision_id = pmi.current_revision_id
    ORDER BY ar.started_at DESC NULLS LAST,
             ar.created_at DESC NULLS LAST,
             ar.run_number DESC
    LIMIT 1
) latest ON true;

COMMENT ON VIEW v_project_module_summary IS 'Per module-instance overview: organization, project, module catalog code/name, instance name, current revision number, instance status, and latest analysis run status/date for the current revision.';

-- ----------------------------------------------------------------------------
-- 2) v_analysis_run_summary
--    One row per analysis run with project, module code, run metadata, message
--    counts, timing, and computed duration.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_analysis_run_summary
WITH (security_invoker = true) AS
SELECT
    ar.id                              AS analysis_run_id,
    p.id                               AS project_id,
    p.name                             AS project_name,
    em.code                            AS module,
    ar.run_number                      AS run_number,
    ar.solver_name                     AS solver_name,
    ar.status                          AS status,
    ar.warning_count                   AS warning_count,
    ar.error_count                     AS error_count,
    ar.started_at                      AS started_at,
    ar.completed_at                    AS completed_at,
    (ar.completed_at - ar.started_at)  AS duration
FROM analysis_runs ar
LEFT JOIN structural_models sm
       ON sm.id = ar.structural_model_id
LEFT JOIN projects p
       ON p.id = sm.project_id
LEFT JOIN module_instance_revisions mir
       ON mir.id = sm.module_instance_revision_id
LEFT JOIN project_module_instances pmi
       ON pmi.id = mir.module_instance_id
LEFT JOIN engineering_modules em
       ON em.id = pmi.engineering_module_id;

COMMENT ON VIEW v_analysis_run_summary IS 'Per analysis-run summary: project name, module code, run number, solver, status, warning/error counts, start/complete timestamps and computed run duration.';

-- ----------------------------------------------------------------------------
-- 3) v_structural_model_summary
--    One row per structural model with counts of its nodes, elements, supports,
--    load cases and load combinations via correlated subqueries.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_structural_model_summary
WITH (security_invoker = true) AS
SELECT
    sm.id                              AS structural_model_id,
    sm.project_id                      AS project_id,
    sm.name                            AS model,
    sm.model_dimension                 AS dimension,
    sm.analysis_method                 AS analysis_method,
    (SELECT count(*) FROM structural_nodes sn
       WHERE sn.structural_model_id = sm.id)        AS node_count,
    (SELECT count(*) FROM structural_elements se
       WHERE se.structural_model_id = sm.id)        AS element_count,
    (SELECT count(*) FROM supports s
       WHERE s.structural_model_id = sm.id)         AS support_count,
    (SELECT count(*) FROM load_cases lc
       WHERE lc.structural_model_id = sm.id)        AS load_case_count,
    (SELECT count(*) FROM load_combinations lcomb
       WHERE lcomb.structural_model_id = sm.id)     AS load_combination_count
FROM structural_models sm;

COMMENT ON VIEW v_structural_model_summary IS 'Per structural-model summary: name, dimension, analysis method and correlated counts of nodes, elements, supports, load cases and load combinations.';

-- ----------------------------------------------------------------------------
-- 4) v_design_check_summary
--    One row per design check set with the module code (via the owning module
--    instance revision) and aggregated counts of its design check items by
--    status, plus the maximum D/C ratio and the set status.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_design_check_summary
WITH (security_invoker = true) AS
SELECT
    dcs.id                             AS design_check_set_id,
    dcs.project_id                     AS project_id,
    dcs.name                           AS design_check_set,
    em.code                            AS module,
    COALESCE(agg.total_checks, 0)      AS total_checks,
    COALESCE(agg.total_pass, 0)        AS total_pass,
    COALESCE(agg.total_fail, 0)        AS total_fail,
    COALESCE(agg.total_warning, 0)     AS total_warning,
    agg.max_dc_ratio                   AS max_dc_ratio,
    dcs.status                         AS status
FROM design_check_sets dcs
LEFT JOIN module_instance_revisions mir
       ON mir.id = dcs.module_instance_revision_id
LEFT JOIN project_module_instances pmi
       ON pmi.id = mir.module_instance_id
LEFT JOIN engineering_modules em
       ON em.id = pmi.engineering_module_id
LEFT JOIN (
    SELECT
        dci.design_check_set_id,
        count(*)                                                   AS total_checks,
        count(*) FILTER (WHERE dci.check_status = 'pass')          AS total_pass,
        count(*) FILTER (WHERE dci.check_status = 'fail')          AS total_fail,
        count(*) FILTER (WHERE dci.check_status = 'warning')       AS total_warning,
        max(dci.dc_ratio)                                          AS max_dc_ratio
    FROM design_check_items dci
    GROUP BY dci.design_check_set_id
) agg ON agg.design_check_set_id = dcs.id;

COMMENT ON VIEW v_design_check_summary IS 'Per design-check-set summary: set name, module code (via revision), total/pass/fail/warning item counts, maximum item D/C ratio and the set status.';

-- ----------------------------------------------------------------------------
-- 5) v_bridge_design_summary
--    One row per bridge model with geometry overview, the maximum displacement
--    and maximum moment/shear D/C ratios drawn from the steel-box and PCU design
--    result tables (greatest of the available values), and an overall status
--    aggregated from the per-result check statuses.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_bridge_design_summary
WITH (security_invoker = true) AS
SELECT
    bm.id                              AS bridge_model_id,
    bm.project_id                      AS project_id,
    bm.bridge_type                     AS bridge_type,
    bm.number_of_spans                 AS number_of_spans,
    bm.total_length                    AS total_length,
    GREATEST(
        COALESCE(sbx.max_deflection, pcu.max_deflection),
        COALESCE(pcu.max_deflection, sbx.max_deflection)
    )                                  AS max_displacement,
    GREATEST(
        COALESCE(sbx.max_moment_dc, pcu.max_dc),
        COALESCE(pcu.max_dc, sbx.max_moment_dc)
    )                                  AS max_moment_dc_ratio,
    GREATEST(
        COALESCE(sbx.max_shear_dc, pcu.max_dc),
        COALESCE(pcu.max_dc, sbx.max_shear_dc)
    )                                  AS max_shear_dc_ratio,
    CASE
        WHEN COALESCE(sbx.fail_count, 0) + COALESCE(pcu.fail_count, 0) > 0 THEN 'fail'
        WHEN COALESCE(sbx.warning_count, 0) + COALESCE(pcu.warning_count, 0) > 0 THEN 'warning'
        WHEN COALESCE(sbx.pass_count, 0) + COALESCE(pcu.pass_count, 0) > 0 THEN 'pass'
        ELSE 'not_checked'
    END                                AS overall_status
FROM bridge_models bm
LEFT JOIN (
    SELECT
        sbg.bridge_model_id,
        max(sbr.deflection)                                        AS max_deflection,
        max(sbr.moment_dc_ratio)                                   AS max_moment_dc,
        max(sbr.shear_dc_ratio)                                    AS max_shear_dc,
        count(*) FILTER (WHERE sbr.check_status = 'fail')          AS fail_count,
        count(*) FILTER (WHERE sbr.check_status = 'warning')       AS warning_count,
        count(*) FILTER (WHERE sbr.check_status = 'pass')          AS pass_count
    FROM steel_box_girders sbg
    JOIN steel_box_design_results sbr
      ON sbr.steel_box_girder_id = sbg.id
    GROUP BY sbg.bridge_model_id
) sbx ON sbx.bridge_model_id = bm.id
LEFT JOIN (
    SELECT
        pg.bridge_model_id,
        max(pdr.deflection)                                        AS max_deflection,
        max(pdr.dc_ratio)                                          AS max_dc,
        count(*) FILTER (WHERE pdr.check_status = 'fail')          AS fail_count,
        count(*) FILTER (WHERE pdr.check_status = 'warning')       AS warning_count,
        count(*) FILTER (WHERE pdr.check_status = 'pass')          AS pass_count
    FROM pcu_girders pg
    JOIN pcu_design_results pdr
      ON pdr.pcu_girder_id = pg.id
    GROUP BY pg.bridge_model_id
) pcu ON pcu.bridge_model_id = bm.id;

COMMENT ON VIEW v_bridge_design_summary IS 'Per bridge-model summary: bridge type, span count, total length, maximum displacement and moment/shear D/C ratios (greatest across steel-box and PCU design results) and an overall pass/warning/fail status aggregated from per-result check statuses.';

-- ----------------------------------------------------------------------------
-- 6) v_warehouse_analysis_summary
--    One row per warehouse model with plan dimensions, counts of frames and of
--    nodes/elements in the linked structural model, and maximum displacement,
--    drift ratio and D/C ratio from the warehouse design results, plus an
--    overall status aggregated from the result check statuses.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_warehouse_analysis_summary
WITH (security_invoker = true) AS
SELECT
    wm.id                              AS warehouse_model_id,
    wm.project_id                      AS project_id,
    wm.warehouse_code                  AS warehouse_code,
    wm.length                          AS length,
    wm.width                           AS width,
    (SELECT count(*) FROM warehouse_frames wf
       WHERE wf.warehouse_model_id = wm.id)                        AS frame_count,
    (SELECT count(*) FROM structural_nodes sn
       WHERE sn.structural_model_id = wm.structural_model_id)      AS node_count,
    (SELECT count(*) FROM structural_elements se
       WHERE se.structural_model_id = wm.structural_model_id)      AS element_count,
    wdr.max_displacement               AS max_displacement,
    wdr.max_drift_ratio                AS max_drift_ratio,
    wdr.max_dc_ratio                   AS max_dc_ratio,
    CASE
        WHEN COALESCE(wdr.fail_count, 0) > 0 THEN 'fail'
        WHEN COALESCE(wdr.warning_count, 0) > 0 THEN 'warning'
        WHEN COALESCE(wdr.pass_count, 0) > 0 THEN 'pass'
        ELSE 'not_checked'
    END                                AS overall_status
FROM warehouse_models wm
LEFT JOIN (
    SELECT
        w.warehouse_model_id,
        max(w.displacement)                                        AS max_displacement,
        max(w.drift_ratio)                                         AS max_drift_ratio,
        max(w.dc_ratio)                                            AS max_dc_ratio,
        count(*) FILTER (WHERE w.check_status = 'fail')            AS fail_count,
        count(*) FILTER (WHERE w.check_status = 'warning')         AS warning_count,
        count(*) FILTER (WHERE w.check_status = 'pass')            AS pass_count
    FROM warehouse_design_results w
    GROUP BY w.warehouse_model_id
) wdr ON wdr.warehouse_model_id = wm.id;

COMMENT ON VIEW v_warehouse_analysis_summary IS 'Per warehouse-model summary: plan length/width, frame count, structural-model node/element counts, and maximum displacement/drift/D-C ratios with an overall pass/warning/fail status from the warehouse design results.';

-- ----------------------------------------------------------------------------
-- 7) v_rc_biaxial_summary
--    One row per RC biaxial column design with section dimensions, the maximum
--    reinforcement ratio and utilization ratio from its design results, the
--    applied axial/moment demands, and the worst-case result check status.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_rc_biaxial_summary
WITH (security_invoker = true) AS
SELECT
    rcd.id                             AS rc_biaxial_column_design_id,
    rcd.project_id                     AS project_id,
    rcd.section_shape                  AS section_shape,
    rcd.section_width                  AS section_width,
    rcd.section_depth                  AS section_depth,
    rcd.section_diameter               AS section_diameter,
    res.max_reinforcement_ratio        AS reinforcement_ratio,
    res.max_utilization_ratio          AS utilization_ratio,
    rcd.axial_load                     AS axial_load,
    rcd.moment_x                       AS moment_x,
    rcd.moment_y                       AS moment_y,
    CASE
        WHEN COALESCE(res.fail_count, 0) > 0 THEN 'fail'
        WHEN COALESCE(res.warning_count, 0) > 0 THEN 'warning'
        WHEN COALESCE(res.pass_count, 0) > 0 THEN 'pass'
        ELSE 'not_checked'
    END                                AS status
FROM rc_biaxial_column_designs rcd
LEFT JOIN (
    SELECT
        r.rc_biaxial_column_design_id,
        max(r.reinforcement_ratio)                                 AS max_reinforcement_ratio,
        max(r.utilization_ratio)                                   AS max_utilization_ratio,
        count(*) FILTER (WHERE r.check_status = 'fail')            AS fail_count,
        count(*) FILTER (WHERE r.check_status = 'warning')         AS warning_count,
        count(*) FILTER (WHERE r.check_status = 'pass')            AS pass_count
    FROM rc_biaxial_design_results r
    GROUP BY r.rc_biaxial_column_design_id
) res ON res.rc_biaxial_column_design_id = rcd.id;

COMMENT ON VIEW v_rc_biaxial_summary IS 'Per RC biaxial column design summary: section shape/dimensions, maximum reinforcement and utilization ratios from design results, applied axial and biaxial moment demands, and worst-case result check status.';

-- ----------------------------------------------------------------------------
-- 8) v_steel_compression_summary
--    One row per steel compression member design with its section name, member
--    length, slenderness about X and Y (from per-axis buckling checks),
--    governing axis, required strength, design capacity, D/C ratio and overall
--    status from the design result.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_steel_compression_summary
WITH (security_invoker = true) AS
SELECT
    scd.id                             AS steel_compression_design_id,
    scd.project_id                     AS project_id,
    sp.name                            AS section,
    scd.member_length                  AS member_length,
    (SELECT max(sbc.slenderness_ratio) FROM steel_buckling_checks sbc
       WHERE sbc.steel_compression_design_id = scd.id
         AND sbc.buckling_axis = 'x')                              AS slenderness_x,
    (SELECT max(sbc.slenderness_ratio) FROM steel_buckling_checks sbc
       WHERE sbc.steel_compression_design_id = scd.id
         AND sbc.buckling_axis = 'y')                              AS slenderness_y,
    res.governing_axis                 AS governing_axis,
    res.required_strength              AS required_strength,
    res.design_capacity                AS design_capacity,
    res.dc_ratio                       AS dc_ratio,
    res.overall_status                 AS status
FROM steel_compression_designs scd
LEFT JOIN section_profiles sp
       ON sp.id = scd.section_profile_id
LEFT JOIN LATERAL (
    SELECT
        r.governing_axis,
        r.required_strength,
        r.design_capacity,
        r.dc_ratio,
        r.overall_status
    FROM steel_compression_design_results r
    WHERE r.steel_compression_design_id = scd.id
    ORDER BY r.dc_ratio DESC NULLS LAST, r.created_at DESC
    LIMIT 1
) res ON true;

COMMENT ON VIEW v_steel_compression_summary IS 'Per steel compression-member design summary: section name, member length, X/Y slenderness ratios from per-axis buckling checks, and governing axis, required strength, design capacity, D/C ratio and overall status from the governing design result.';

-- ----------------------------------------------------------------------------
-- Grants: expose all eight views to the PostgREST API roles. RLS on the
-- underlying tables (security_invoker) governs row visibility.
-- ----------------------------------------------------------------------------
GRANT SELECT ON v_project_module_summary TO authenticated, service_role;
GRANT SELECT ON v_analysis_run_summary TO authenticated, service_role;
GRANT SELECT ON v_structural_model_summary TO authenticated, service_role;
GRANT SELECT ON v_design_check_summary TO authenticated, service_role;
GRANT SELECT ON v_bridge_design_summary TO authenticated, service_role;
GRANT SELECT ON v_warehouse_analysis_summary TO authenticated, service_role;
GRANT SELECT ON v_rc_biaxial_summary TO authenticated, service_role;
GRANT SELECT ON v_steel_compression_summary TO authenticated, service_role;

-- ############################################################################  [40_seeds]
-- 40_seeds.sql
-- Idempotent seed data for global reference catalogs.
-- schema_versions is seeded in 02_schema_version.sql and is intentionally skipped here.
-- Users, organizations, projects, results and reports are intentionally NOT seeded.

-- ----------------------------------------------------------------------------
-- A) unit_definitions
-- ----------------------------------------------------------------------------
INSERT INTO unit_definitions (code, name, symbol, quantity_type, measurement_system, conversion_factor_to_si, is_active) VALUES
    ('mm',            'Millimeter',         'mm',  'length',        'SI', 0.001,        true),
    ('m',             'Meter',              'm',   'length',        'SI', 1,            true),
    ('mm2',           'Square Millimeter',  'mm2', 'area',          'SI', 1e-6,         true),
    ('m2',            'Square Meter',       'm2',  'area',          'SI', 1,            true),
    ('mm3',           'Cubic Millimeter',   'mm3', 'volume',        'SI', 1e-9,         true),
    ('m3',            'Cubic Meter',        'm3',  'volume',        'SI', 1,            true),
    ('N',             'Newton',             'N',   'force',         'SI', 1,            true),
    ('kN',            'Kilonewton',         'kN',  'force',         'SI', 1000,         true),
    ('Nmm',           'Newton Millimeter',  'Nmm', 'moment',        'SI', 0.001,        true),
    ('kNm',           'Kilonewton Meter',   'kNm', 'moment',        'SI', 1000,         true),
    ('Pa',            'Pascal',             'Pa',  'stress',        'SI', 1,            true),
    ('kPa',           'Kilopascal',         'kPa', 'stress',        'SI', 1000,         true),
    ('MPa',           'Megapascal',         'MPa', 'stress',        'SI', 1e6,          true),
    ('kg',            'Kilogram',           'kg',  'mass',          'SI', 1,            true),
    ('ton',           'Metric Ton',         'ton', 'mass',          'SI', 1000,         true),
    ('degree',        'Degree',             'deg', 'angle',         'SI', 0.0174532925, true),
    ('radian',        'Radian',             'rad', 'angle',         'SI', 1,            true),
    ('percent',       'Percent',            '%',   'ratio',         'SI', 0.01,         true),
    ('dimensionless', 'Dimensionless',      NULL,  'ratio',         'SI', 1,            true)
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- B) engineering_standards
-- ----------------------------------------------------------------------------
INSERT INTO engineering_standards (code, name, publisher, edition, year, discipline, country_code, is_active) VALUES
    ('SNI 1729:2020', 'Steel structures',         'BSN',              '2020', 2020, 'steel',    'ID', true),
    ('SNI 2847:2019', 'Concrete',                 'BSN',              '2019', 2019, 'concrete', 'ID', true),
    ('SNI 1725:2016', 'Bridge loading',           'BSN',              '2016', 2016, 'bridge',   'ID', true),
    ('SNI 1726',      'Seismic',                  'BSN',              NULL,   NULL, 'seismic',  'ID', true),
    ('SNI 1727',      'Minimum loads',            'BSN',              NULL,   NULL, 'loads',    'ID', true),
    ('AASHTO LRFD',   'Bridge Design',            'AASHTO',          NULL,   NULL, 'bridge',   'US', true),
    ('AISC 360',      'Steel buildings',          'AISC',            NULL,   NULL, 'steel',    'US', true),
    ('Bina Marga',    'Bridge design manual',     'Kementerian PUPR', NULL,   NULL, 'bridge',   'ID', true)
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- C) material_categories
-- ----------------------------------------------------------------------------
INSERT INTO material_categories (code, name) VALUES
    ('concrete',           'Concrete'),
    ('structural_steel',   'Structural Steel'),
    ('reinforcing_steel',  'Reinforcing Steel'),
    ('prestressing_steel', 'Prestressing Steel'),
    ('composite',          'Composite'),
    ('other',              'Other')
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- D) section_categories
-- ----------------------------------------------------------------------------
INSERT INTO section_categories (code, name) VALUES
    ('rectangular',        'Rectangular'),
    ('circular',           'Circular'),
    ('i_section',          'I-Section'),
    ('h_section',          'H-Section'),
    ('channel',            'Channel'),
    ('angle',              'Angle'),
    ('hollow_rectangular', 'Hollow Rectangular'),
    ('hollow_circular',    'Hollow Circular'),
    ('box_girder',         'Box Girder'),
    ('u_girder',           'U-Girder'),
    ('truss_bar',          'Truss Bar'),
    ('custom',             'Custom')
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- E) materials (system catalog: is_system=true, organization_id=NULL)
-- ----------------------------------------------------------------------------
-- concrete
INSERT INTO materials (organization_id, category_id, code, name, elastic_modulus, poisson_ratio, density, compressive_strength, is_system, is_active)
SELECT NULL, mc.id, 'C25', 'Concrete fc'' 25 MPa', 23500, 0.2, 2400, 25, true, true
FROM material_categories mc WHERE mc.code = 'concrete'
ON CONFLICT (organization_id, code) DO NOTHING;

INSERT INTO materials (organization_id, category_id, code, name, elastic_modulus, poisson_ratio, density, compressive_strength, is_system, is_active)
SELECT NULL, mc.id, 'C30', 'Concrete fc'' 30 MPa', 25743, 0.2, 2400, 30, true, true
FROM material_categories mc WHERE mc.code = 'concrete'
ON CONFLICT (organization_id, code) DO NOTHING;

INSERT INTO materials (organization_id, category_id, code, name, elastic_modulus, poisson_ratio, density, compressive_strength, is_system, is_active)
SELECT NULL, mc.id, 'C40', 'Concrete fc'' 40 MPa', 29725, 0.2, 2400, 40, true, true
FROM material_categories mc WHERE mc.code = 'concrete'
ON CONFLICT (organization_id, code) DO NOTHING;

-- structural_steel
INSERT INTO materials (organization_id, category_id, code, name, elastic_modulus, poisson_ratio, density, yield_strength, ultimate_strength, is_system, is_active)
SELECT NULL, mc.id, 'BJ37', 'Structural Steel Fy 240 MPa', 200000, 0.3, 7850, 240, 370, true, true
FROM material_categories mc WHERE mc.code = 'structural_steel'
ON CONFLICT (organization_id, code) DO NOTHING;

INSERT INTO materials (organization_id, category_id, code, name, elastic_modulus, poisson_ratio, density, yield_strength, ultimate_strength, is_system, is_active)
SELECT NULL, mc.id, 'S345', 'Structural Steel Fy 345 MPa', 200000, 0.3, 7850, 345, 450, true, true
FROM material_categories mc WHERE mc.code = 'structural_steel'
ON CONFLICT (organization_id, code) DO NOTHING;

INSERT INTO materials (organization_id, category_id, code, name, elastic_modulus, poisson_ratio, density, yield_strength, ultimate_strength, is_system, is_active)
SELECT NULL, mc.id, 'S360', 'Structural Steel Fy 360 MPa', 200000, 0.3, 7850, 360, 510, true, true
FROM material_categories mc WHERE mc.code = 'structural_steel'
ON CONFLICT (organization_id, code) DO NOTHING;

-- reinforcing_steel
INSERT INTO materials (organization_id, category_id, code, name, elastic_modulus, density, yield_strength, ultimate_strength, is_system, is_active)
SELECT NULL, mc.id, 'BJTD400', 'Reinforcing Steel Fy 400 MPa', 200000, 7850, 400, 600, true, true
FROM material_categories mc WHERE mc.code = 'reinforcing_steel'
ON CONFLICT (organization_id, code) DO NOTHING;

INSERT INTO materials (organization_id, category_id, code, name, elastic_modulus, density, yield_strength, ultimate_strength, is_system, is_active)
SELECT NULL, mc.id, 'BJTD420', 'Reinforcing Steel Fy 420 MPa', 200000, 7850, 420, 620, true, true
FROM material_categories mc WHERE mc.code = 'reinforcing_steel'
ON CONFLICT (organization_id, code) DO NOTHING;

-- prestressing_steel
INSERT INTO materials (organization_id, category_id, code, name, elastic_modulus, density, yield_strength, ultimate_strength, is_system, is_active)
SELECT NULL, mc.id, 'STRAND1860', 'Prestressing Strand 1860 MPa', 195000, 7850, 1674, 1860, true, true
FROM material_categories mc WHERE mc.code = 'prestressing_steel'
ON CONFLICT (organization_id, code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- F) module_categories
-- ----------------------------------------------------------------------------
INSERT INTO module_categories (code, name, display_order) VALUES
    ('structural_analysis',         'Structural Analysis',          1),
    ('bridge_design',               'Bridge Design',                2),
    ('reinforced_concrete_design',  'Reinforced Concrete Design',   3),
    ('steel_design',                'Steel Design',                 4),
    ('steel_building',              'Steel Building',               5)
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- G) engineering_modules
-- ----------------------------------------------------------------------------
INSERT INTO engineering_modules (category_id, code, name, short_name, method_name, dimension, route_slug, display_order, is_active, is_public)
SELECT cat.id, 'FRAME_2D', 'Frame 2D', 'Frame 2D', 'Matrix Method', '2D', 'frame-2d', 1, true, true
FROM module_categories cat WHERE cat.code = 'structural_analysis'
ON CONFLICT (code) DO NOTHING;

INSERT INTO engineering_modules (category_id, code, name, short_name, method_name, dimension, route_slug, display_order, is_active, is_public)
SELECT cat.id, 'TRUSS_2D', 'Truss 2D', 'Truss 2D', 'FEM Analysis', '2D', 'truss-2d', 2, true, true
FROM module_categories cat WHERE cat.code = 'structural_analysis'
ON CONFLICT (code) DO NOTHING;

INSERT INTO engineering_modules (category_id, code, name, short_name, method_name, dimension, route_slug, display_order, is_active, is_public)
SELECT cat.id, 'TRUSS_3D', 'Truss 3D', 'Truss 3D', 'FEM Analysis', '3D', 'truss-3d', 3, true, true
FROM module_categories cat WHERE cat.code = 'structural_analysis'
ON CONFLICT (code) DO NOTHING;

INSERT INTO engineering_modules (category_id, code, name, short_name, method_name, dimension, route_slug, display_order, is_active, is_public)
SELECT cat.id, 'FLEXIBILITY_METHOD', 'Metode Flexibility', 'Metode Flexibility', 'Flexibility Matrix Method', '2D', 'flexibility-method', 4, true, true
FROM module_categories cat WHERE cat.code = 'structural_analysis'
ON CONFLICT (code) DO NOTHING;

INSERT INTO engineering_modules (category_id, code, name, short_name, method_name, dimension, route_slug, display_order, is_active, is_public)
SELECT cat.id, 'STEEL_BOX_BRIDGE', 'Jembatan Steel Box', 'Jembatan Steel Box', 'Bridge Design', '3D', 'steel-box-bridge', 5, true, true
FROM module_categories cat WHERE cat.code = 'bridge_design'
ON CONFLICT (code) DO NOTHING;

INSERT INTO engineering_modules (category_id, code, name, short_name, method_name, dimension, route_slug, display_order, is_active, is_public)
SELECT cat.id, 'SCBD', 'SCBD', 'SCBD', 'Bridge Geometry and Design Simulation', '3D', 'scbd', 6, true, true
FROM module_categories cat WHERE cat.code = 'bridge_design'
ON CONFLICT (code) DO NOTHING;

INSERT INTO engineering_modules (category_id, code, name, short_name, method_name, dimension, route_slug, display_order, is_active, is_public)
SELECT cat.id, 'PCU_BRIDGE', 'Jembatan PCU', 'Jembatan PCU', 'Prestressed Concrete Bridge Design', '3D', 'pcu-bridge', 7, true, true
FROM module_categories cat WHERE cat.code = 'bridge_design'
ON CONFLICT (code) DO NOTHING;

INSERT INTO engineering_modules (category_id, code, name, short_name, method_name, dimension, route_slug, display_order, is_active, is_public)
SELECT cat.id, 'RC_BIAXIAL_COLUMN', 'Kolom Biaxial', 'Kolom Biaxial', 'Reinforced Concrete Design', 'section', 'rc-biaxial-column', 8, true, true
FROM module_categories cat WHERE cat.code = 'reinforced_concrete_design'
ON CONFLICT (code) DO NOTHING;

INSERT INTO engineering_modules (category_id, code, name, short_name, method_name, dimension, route_slug, display_order, is_active, is_public)
SELECT cat.id, 'STEEL_COMPRESSION_MEMBER', 'Batang Tekan', 'Batang Tekan', 'Steel Design', 'general', 'steel-compression-member', 9, true, true
FROM module_categories cat WHERE cat.code = 'steel_design'
ON CONFLICT (code) DO NOTHING;

INSERT INTO engineering_modules (category_id, code, name, short_name, method_name, dimension, route_slug, display_order, is_active, is_public)
SELECT cat.id, 'WAREHOUSE_3D', 'Warehouse', 'Warehouse', '3D Steel Building Analysis', '3D', 'warehouse-3d', 10, true, true
FROM module_categories cat WHERE cat.code = 'steel_building'
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- H) module_capabilities
-- ----------------------------------------------------------------------------
INSERT INTO module_capabilities (code, name) VALUES
    ('MATRIX_STEP_CALCULATION', 'Matrix Step Calculation'),
    ('FEM_ANALYSIS',            'FEM Analysis'),
    ('FLEXIBILITY_ANALYSIS',    'Flexibility Analysis'),
    ('TWO_DIMENSIONAL_MODEL',   'Two Dimensional Model'),
    ('THREE_DIMENSIONAL_MODEL', 'Three Dimensional Model'),
    ('INTERNAL_FORCE_DIAGRAM',  'Internal Force Diagram'),
    ('DEFORMED_SHAPE',          'Deformed Shape'),
    ('SUPPORT_REACTION',        'Support Reaction'),
    ('REAL_TIME_VISUALIZATION', 'Real Time Visualization'),
    ('BRIDGE_DESIGN',           'Bridge Design'),
    ('PRESTRESS_DESIGN',        'Prestress Design'),
    ('RC_DESIGN',               'Reinforced Concrete Design'),
    ('STEEL_DESIGN',            'Steel Design'),
    ('DESIGN_CODE_CHECK',       'Design Code Check'),
    ('REPORT_EXPORT',           'Report Export')
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- I) engineering_module_capabilities mapping
-- ----------------------------------------------------------------------------
INSERT INTO engineering_module_capabilities (engineering_module_id, capability_id)
SELECT em.id, mc.id
FROM engineering_modules em
JOIN module_capabilities mc ON (em.code, mc.code) IN (
    ('FRAME_2D', 'MATRIX_STEP_CALCULATION'),
    ('FRAME_2D', 'TWO_DIMENSIONAL_MODEL'),
    ('FRAME_2D', 'INTERNAL_FORCE_DIAGRAM'),
    ('FRAME_2D', 'DEFORMED_SHAPE'),
    ('FRAME_2D', 'SUPPORT_REACTION'),
    ('FRAME_2D', 'REPORT_EXPORT'),

    ('TRUSS_2D', 'FEM_ANALYSIS'),
    ('TRUSS_2D', 'TWO_DIMENSIONAL_MODEL'),
    ('TRUSS_2D', 'DEFORMED_SHAPE'),
    ('TRUSS_2D', 'SUPPORT_REACTION'),
    ('TRUSS_2D', 'REPORT_EXPORT'),

    ('TRUSS_3D', 'FEM_ANALYSIS'),
    ('TRUSS_3D', 'THREE_DIMENSIONAL_MODEL'),
    ('TRUSS_3D', 'DEFORMED_SHAPE'),
    ('TRUSS_3D', 'SUPPORT_REACTION'),
    ('TRUSS_3D', 'REAL_TIME_VISUALIZATION'),
    ('TRUSS_3D', 'REPORT_EXPORT'),

    ('FLEXIBILITY_METHOD', 'FLEXIBILITY_ANALYSIS'),
    ('FLEXIBILITY_METHOD', 'MATRIX_STEP_CALCULATION'),
    ('FLEXIBILITY_METHOD', 'TWO_DIMENSIONAL_MODEL'),
    ('FLEXIBILITY_METHOD', 'INTERNAL_FORCE_DIAGRAM'),
    ('FLEXIBILITY_METHOD', 'REPORT_EXPORT'),

    ('STEEL_BOX_BRIDGE', 'THREE_DIMENSIONAL_MODEL'),
    ('STEEL_BOX_BRIDGE', 'BRIDGE_DESIGN'),
    ('STEEL_BOX_BRIDGE', 'STEEL_DESIGN'),
    ('STEEL_BOX_BRIDGE', 'DESIGN_CODE_CHECK'),
    ('STEEL_BOX_BRIDGE', 'REAL_TIME_VISUALIZATION'),
    ('STEEL_BOX_BRIDGE', 'REPORT_EXPORT'),

    ('SCBD', 'THREE_DIMENSIONAL_MODEL'),
    ('SCBD', 'BRIDGE_DESIGN'),
    ('SCBD', 'REAL_TIME_VISUALIZATION'),
    ('SCBD', 'DESIGN_CODE_CHECK'),
    ('SCBD', 'REPORT_EXPORT'),

    ('PCU_BRIDGE', 'BRIDGE_DESIGN'),
    ('PCU_BRIDGE', 'PRESTRESS_DESIGN'),
    ('PCU_BRIDGE', 'DESIGN_CODE_CHECK'),
    ('PCU_BRIDGE', 'INTERNAL_FORCE_DIAGRAM'),
    ('PCU_BRIDGE', 'REPORT_EXPORT'),

    ('RC_BIAXIAL_COLUMN', 'RC_DESIGN'),
    ('RC_BIAXIAL_COLUMN', 'DESIGN_CODE_CHECK'),
    ('RC_BIAXIAL_COLUMN', 'REPORT_EXPORT'),

    ('STEEL_COMPRESSION_MEMBER', 'STEEL_DESIGN'),
    ('STEEL_COMPRESSION_MEMBER', 'DESIGN_CODE_CHECK'),
    ('STEEL_COMPRESSION_MEMBER', 'REPORT_EXPORT'),

    ('WAREHOUSE_3D', 'THREE_DIMENSIONAL_MODEL'),
    ('WAREHOUSE_3D', 'STEEL_DESIGN'),
    ('WAREHOUSE_3D', 'DESIGN_CODE_CHECK'),
    ('WAREHOUSE_3D', 'DEFORMED_SHAPE'),
    ('WAREHOUSE_3D', 'SUPPORT_REACTION'),
    ('WAREHOUSE_3D', 'REAL_TIME_VISUALIZATION'),
    ('WAREHOUSE_3D', 'REPORT_EXPORT')
)
ON CONFLICT (engineering_module_id, capability_id) DO NOTHING;

-- ############################################################################  [99_footer]
-- ============================================================================
-- 99  Commit
-- ============================================================================
COMMIT;
