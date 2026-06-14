-- ============================================================================
-- Sivia Construct — Migration 001: PostgREST JWT authentication
--
-- ADDITIVE migration. Does NOT modify init.sql. Apply against an EXISTING
-- database that was already initialised by init.sql:
--
--     psql "postgres://<user>:<pass>@<host>:<port>/<db>" -f database/migrations/001_auth.sql
--
-- After applying, set the SAME secret on PostgREST:
--     PGRST_JWT_SECRET=<the value of app.jwt_secret below>
-- and restart PostgREST (or NOTIFY pgrst, 'reload config').
--
-- Provides:
--   * user_credentials (bcrypt password hashes; never plain text)
--   * auth.sign() HS256 JWT signer (pgcrypto, pgjwt-compatible)
--   * public.signup(...)  -> creates user + personal org + owner membership, returns JWT
--   * public.login(...)   -> verifies password, returns JWT
--   * public.me()         -> current user from the JWT claims
-- ============================================================================

BEGIN;

SET client_min_messages = warning;

-- pgcrypto is already enabled by init.sql (crypt, gen_salt, hmac, digest).
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SCHEMA IF NOT EXISTS auth;

-- ----------------------------------------------------------------------------
-- JWT secret. Stored as a database-level GUC so SQL can sign tokens with the
-- same key PostgREST verifies them with. CHANGE THIS VALUE for production and
-- mirror it into PGRST_JWT_SECRET.
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  EXECUTE format(
    'ALTER DATABASE %I SET app.jwt_secret = %L',
    current_database(),
    'sivia_construct_dev_jwt_secret_change_me_0a1b2c3d4e5f6789'
  );
END
$$;

CREATE OR REPLACE FUNCTION auth.jwt_secret() RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT coalesce(
    current_setting('app.jwt_secret', true),
    'sivia_construct_dev_jwt_secret_change_me_0a1b2c3d4e5f6789'
  );
$$;

-- ----------------------------------------------------------------------------
-- Credentials table (bcrypt). RLS on, no policies => only SECURITY DEFINER
-- functions (owned by a superuser) and service_role (BYPASSRLS) can touch it.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_credentials (
  user_id       UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE user_credentials IS 'Bcrypt password hashes for email/password auth. Never readable by web_anon/authenticated.';
ALTER TABLE user_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON user_credentials FROM web_anon, authenticated;

-- ----------------------------------------------------------------------------
-- HS256 JWT signing (pgjwt-compatible, implemented with pgcrypto).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION auth.url_encode(data bytea) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT translate(encode(data, 'base64'), E'+/=\n', '-_');
$$;

CREATE OR REPLACE FUNCTION auth.algorithm_sign(signables text, secret text, algorithm text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
WITH alg AS (
  SELECT CASE algorithm
    WHEN 'HS256' THEN 'sha256'
    WHEN 'HS384' THEN 'sha384'
    WHEN 'HS512' THEN 'sha512'
    ELSE '' END AS id
)
SELECT auth.url_encode(hmac(signables, secret, alg.id)) FROM alg;
$$;

CREATE OR REPLACE FUNCTION auth.sign(payload json, secret text, algorithm text DEFAULT 'HS256') RETURNS text
LANGUAGE sql IMMUTABLE AS $$
WITH header AS (
  SELECT auth.url_encode(convert_to('{"alg":"' || algorithm || '","typ":"JWT"}', 'utf8')) AS data
),
payload AS (
  SELECT auth.url_encode(convert_to(payload::text, 'utf8')) AS data
),
signables AS (
  SELECT header.data || '.' || payload.data AS data FROM header, payload
)
SELECT signables.data || '.' || auth.algorithm_sign(signables.data, secret, algorithm) FROM signables;
$$;

-- ----------------------------------------------------------------------------
-- Token issuer. Claims match the RLS helpers in init.sql
-- (current_app_user_id -> sub, current_organization_id -> organization_id).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION auth.issue_token(p_user users, p_org uuid, p_ttl interval DEFAULT interval '12 hours')
RETURNS json LANGUAGE plpgsql AS $$
DECLARE
  v_exp  int := extract(epoch FROM now() + p_ttl)::int;
  v_token text;
BEGIN
  v_token := auth.sign(
    json_build_object(
      'role', 'authenticated',
      'sub', p_user.id,
      'email', p_user.email,
      'organization_id', p_org,
      'iat', extract(epoch FROM now())::int,
      'exp', v_exp
    ),
    auth.jwt_secret()
  );
  RETURN json_build_object(
    'access_token', v_token,
    'token_type', 'bearer',
    'expires_at', v_exp::bigint * 1000,
    'organization_id', p_org,
    'user', json_build_object('id', p_user.id, 'email', p_user.email, 'full_name', p_user.full_name)
  );
END
$$;

-- ----------------------------------------------------------------------------
-- signup: create user + personal organization + owner membership, return JWT.
-- Params are TEXT (not citext) so PostgREST RPC resolution is unambiguous; the
-- email is cast to citext internally. Drop any prior signatures to avoid
-- overload ambiguity when re-applying.
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.signup(citext, text, text, text);
DROP FUNCTION IF EXISTS public.login(citext, text);

CREATE OR REPLACE FUNCTION public.signup(
  email             text,
  password          text,
  full_name         text DEFAULT NULL,
  organization_name text DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_user users;
  v_org  organizations;
  v_suffix text;
BEGIN
  IF email IS NULL OR position('@' in email::text) = 0 THEN
    RAISE EXCEPTION 'A valid email is required' USING ERRCODE = '22023';
  END IF;
  IF length(coalesce(password, '')) < 8 THEN
    RAISE EXCEPTION 'Password must be at least 8 characters' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM users u WHERE u.email = signup.email::citext) THEN
    RAISE EXCEPTION 'Email is already registered' USING ERRCODE = '23505';
  END IF;

  INSERT INTO users (email, full_name, status)
  VALUES (signup.email::citext, coalesce(nullif(trim(full_name), ''), split_part(signup.email, '@', 1)), 'active')
  RETURNING * INTO v_user;

  INSERT INTO user_credentials (user_id, password_hash)
  VALUES (v_user.id, crypt(password, gen_salt('bf', 10)));

  v_suffix := substr(replace(v_user.id::text, '-', ''), 1, 10);
  INSERT INTO organizations (code, slug, name, organization_type, created_by, updated_by)
  VALUES (
    'ORG-' || upper(v_suffix),
    'org-' || v_suffix,
    coalesce(nullif(trim(organization_name), ''), coalesce(nullif(trim(full_name), ''), 'My') || ' Organization'),
    'individual', v_user.id, v_user.id
  )
  RETURNING * INTO v_org;

  INSERT INTO organization_members (organization_id, user_id, role, membership_status, joined_at)
  VALUES (v_org.id, v_user.id, 'owner', 'active', now());

  RETURN auth.issue_token(v_user, v_org.id);
END
$$;

-- ----------------------------------------------------------------------------
-- login: verify password (constant-ish time via crypt), return JWT.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.login(email text, password text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_user users;
  v_hash text;
  v_org  uuid;
BEGIN
  SELECT * INTO v_user FROM users u WHERE u.email = login.email::citext AND u.deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid email or password' USING ERRCODE = '28P01';
  END IF;

  SELECT password_hash INTO v_hash FROM user_credentials c WHERE c.user_id = v_user.id;
  IF v_hash IS NULL OR v_hash <> crypt(password, v_hash) THEN
    RAISE EXCEPTION 'Invalid email or password' USING ERRCODE = '28P01';
  END IF;
  IF v_user.status <> 'active' THEN
    RAISE EXCEPTION 'Account is not active' USING ERRCODE = '28000';
  END IF;

  SELECT m.organization_id INTO v_org
  FROM organization_members m
  WHERE m.user_id = v_user.id AND m.membership_status = 'active'
  ORDER BY m.created_at
  LIMIT 1;

  UPDATE users SET last_login_at = now() WHERE id = v_user.id;

  RETURN auth.issue_token(v_user, v_org);
END
$$;

-- ----------------------------------------------------------------------------
-- me: current user resolved from the JWT (for session bootstrap/refresh).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.me()
RETURNS json
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT json_build_object(
    'id', u.id, 'email', u.email, 'full_name', u.full_name,
    'status', u.status, 'organization_id', current_organization_id()
  )
  FROM users u
  WHERE u.id = current_app_user_id();
$$;

-- ----------------------------------------------------------------------------
-- Expose the RPCs to the API roles. SECURITY DEFINER runs as the function owner.
-- ----------------------------------------------------------------------------
GRANT EXECUTE ON FUNCTION public.signup(text, text, text, text) TO web_anon;
GRANT EXECUTE ON FUNCTION public.login(text, text) TO web_anon, authenticated;
GRANT EXECUTE ON FUNCTION public.me() TO authenticated;

COMMIT;

-- Tell PostgREST to reload its schema cache so the new RPCs are immediately
-- visible without restarting the container (PGRST202 fix).
NOTIFY pgrst, 'reload schema';
