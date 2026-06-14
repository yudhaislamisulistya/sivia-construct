-- ============================================================================
-- Sivia Construct — Migration 002: RLS fix for `projects` (self-referential policy)
--
-- ADDITIVE. Does NOT modify init.sql. Apply after 001_auth.sql:
--     psql "postgres://.../<db>" -f database/migrations/002_rls_fixes.sql
--
-- Problem: init.sql's `projects` policies resolve the owning organization by
-- looking the project up *in the projects table by id* (app_can_edit_project(id),
-- app_can_access_project(id)). That breaks for:
--   * INSERT  — the row's id is not in the table yet, so WITH CHECK is false.
--   * INSERT ... RETURNING (what the frontend uses via Prefer: return=representation)
--             — the just-inserted row must also pass the SELECT policy.
-- Net effect: authenticated users cannot create projects.
--
-- Fix: `projects` already carries `organization_id`, so its policies can key off
-- that column directly (valid for both new and existing rows) instead of a
-- self-lookup. We drop and recreate the projects policies accordingly.
-- ============================================================================

BEGIN;
SET client_min_messages = warning;

DROP POLICY IF EXISTS projects_sel ON projects;
DROP POLICY IF EXISTS projects_mod ON projects;
DROP POLICY IF EXISTS projects_insert_by_org_member ON projects;  -- from an earlier 002 revision

-- Read: any active member of the owning organization, or an explicit project member.
CREATE POLICY projects_select ON projects
  FOR SELECT TO authenticated
  USING (app_is_org_member(organization_id) OR app_is_project_member(id));

-- Create: active members of the target organization.
CREATE POLICY projects_insert ON projects
  FOR INSERT TO authenticated
  WITH CHECK (app_is_org_member(organization_id));

-- Update / delete: active members of the owning organization.
CREATE POLICY projects_update ON projects
  FOR UPDATE TO authenticated
  USING (app_is_org_member(organization_id))
  WITH CHECK (app_is_org_member(organization_id));

CREATE POLICY projects_delete ON projects
  FOR DELETE TO authenticated
  USING (app_is_org_member(organization_id));

COMMIT;

NOTIFY pgrst, 'reload schema';
