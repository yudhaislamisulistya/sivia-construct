-- ============================================================================
-- Sivia Construct — Migration 003: Loginable DEMO ACCOUNT + dummy data
--
-- ADDITIVE. Requires 001_auth.sql + 002_rls_fixes.sql first. Apply with:
--     psql "postgres://.../<db>" -f database/migrations/003_demo_seed.sql
--
-- Creates a real account you can sign in with on the /login page:
--     email:    demo@sivia.construct
--     password: demo12345
--
-- plus a personal organization, membership, and a coherent set of dummy data so
-- the end-to-end flow (login -> JWT -> RLS -> data) is clear:
--   * 3 projects (frame analysis, steel-box bridge, warehouse)
--   * Frame 2D module instance + approved revision
--   * a portal-frame structural model (6 nodes, 5 elements, supports, loads)
--   * a completed analysis run (run cases, matrices, calculation steps, results)
--   * a design-check set (pass / warning / fail items)
--   * a report and a couple of file records
--
-- Idempotent: if the demo user already exists, the whole block is skipped.
-- NOTE: this seeds a known password — apply only to demo/dev databases, not prod.
-- ============================================================================

DO $$
DECLARE
  v_email   citext := 'demo@sivia.construct';
  v_user    uuid;
  v_org     uuid;
  v_mat     uuid;
  v_mod_frame uuid; v_mod_box uuid; v_mod_wh uuid;
  v_std     uuid;
  v_p1 uuid; v_p2 uuid; v_p3 uuid;
  v_inst uuid; v_rev uuid; v_model uuid;
  v_n1 uuid; v_n2 uuid; v_n3 uuid; v_n4 uuid; v_n5 uuid; v_n6 uuid;
  v_e1 uuid; v_e2 uuid; v_e3 uuid; v_e4 uuid; v_e5 uuid;
  v_lc_dl uuid; v_lc_ll uuid; v_cmb uuid;
  v_run uuid; v_rc1 uuid; v_rc2 uuid;
  v_cs uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM users WHERE email = v_email) THEN
    RAISE NOTICE 'Demo account already seeded — skipping.';
    RETURN;
  END IF;

  -- catalog lookups (seeded by init.sql)
  v_mat       := (SELECT id FROM materials WHERE code = 'S345' AND is_system LIMIT 1);
  v_std       := (SELECT id FROM engineering_standards WHERE code = 'SNI 1729:2020' LIMIT 1);
  v_mod_frame := (SELECT id FROM engineering_modules WHERE code = 'FRAME_2D' LIMIT 1);
  v_mod_box   := (SELECT id FROM engineering_modules WHERE code = 'STEEL_BOX_BRIDGE' LIMIT 1);
  v_mod_wh    := (SELECT id FROM engineering_modules WHERE code = 'WAREHOUSE_3D' LIMIT 1);

  -- ---- account: user + credentials + org + owner membership --------------
  INSERT INTO users (email, full_name, job_title, professional_license, status, metadata)
  VALUES (v_email, 'Demo Engineer', 'Structural Engineer', 'SIPil-DEMO-001', 'active', '{"demo":true}'::jsonb)
  RETURNING id INTO v_user;

  INSERT INTO user_credentials (user_id, password_hash)
  VALUES (v_user, crypt('demo12345', gen_salt('bf', 10)));

  INSERT INTO organizations (code, slug, name, legal_name, organization_type, email, country_code,
                             default_currency, default_unit_system, subscription_plan, status, created_by, updated_by)
  VALUES ('SIVIA-DEMO', 'sivia-demo', 'Sivia Demo Co', 'PT Sivia Demo Konstruksi', 'consultant',
          'office@sivia.construct', 'ID', 'IDR', 'SI', 'professional', 'active', v_user, v_user)
  RETURNING id INTO v_org;

  INSERT INTO organization_members (organization_id, user_id, role, membership_status, joined_at)
  VALUES (v_org, v_user, 'owner', 'active', now());

  -- ---- projects ----------------------------------------------------------
  INSERT INTO projects (organization_id, project_code, name, description, project_type, project_status,
                        client_name, project_manager_id, default_standard_id, latitude, longitude, elevation, created_by, updated_by)
  VALUES (v_org, 'FRM-2026-001', 'Portal Frame — Office Block',
          'Two-bay single-storey plane frame analysed with the direct stiffness (matrix) method.',
          'structural_analysis', 'active', 'PT Wijaya Karya', v_user, v_std, -6.2000, 106.8160, 12, v_user, v_user)
  RETURNING id INTO v_p1;

  INSERT INTO projects (organization_id, project_code, name, description, project_type, project_status,
                        client_name, project_manager_id, default_standard_id, latitude, longitude, elevation, created_by, updated_by)
  VALUES (v_org, 'BRG-2026-014', 'Cisanggarung Steel Box Bridge',
          'Composite steel box-girder bridge, three spans, twin closed box.',
          'bridge', 'active', 'Directorate General of Highways', v_user, v_std, -6.7400, 108.5500, 35, v_user, v_user)
  RETURNING id INTO v_p2;

  INSERT INTO projects (organization_id, project_code, name, description, project_type, project_status,
                        client_name, project_manager_id, default_standard_id, latitude, longitude, elevation, created_by, updated_by)
  VALUES (v_org, 'WH-2026-007', 'Distribution Warehouse Bekasi',
          '3D steel portal-frame warehouse, eight bays.',
          'warehouse', 'planning', 'PT Logistik Nusantara', v_user, v_std, -6.2400, 107.0000, 19, v_user, v_user)
  RETURNING id INTO v_p3;

  INSERT INTO project_members (project_id, user_id, project_role, can_edit, can_run_analysis, can_review, can_approve, can_export)
  SELECT p, v_user, 'owner', true, true, true, true, true FROM (VALUES (v_p1), (v_p2), (v_p3)) AS t(p);

  -- ---- module instance + approved revision (Frame 2D on project 1) -------
  INSERT INTO project_module_instances (project_id, engineering_module_id, instance_code, name, description, status, created_by, updated_by)
  VALUES (v_p1, v_mod_frame, 'FRAME-01', 'Office Block Portal Frame', 'Two-bay, single-storey plane frame.', 'analyzed', v_user, v_user)
  RETURNING id INTO v_inst;

  INSERT INTO module_instance_revisions (module_instance_id, revision_number, revision_code, revision_status,
                                         change_summary, parameter_snapshot, created_by, submitted_at, reviewed_by, reviewed_at, approved_by, approved_at, is_locked, updated_by)
  VALUES (v_inst, 3, 'R3', 'approved', 'Final load combinations and section sizes.',
          '{"bays":2,"storeys":1,"bay_width_m":6,"storey_height_m":4}'::jsonb,
          v_user, now(), v_user, now(), v_user, now(), true, v_user)
  RETURNING id INTO v_rev;
  -- (the set_current_model_revision trigger now points the instance at this revision)

  -- light instances for the other two projects so their workspaces open
  INSERT INTO project_module_instances (project_id, engineering_module_id, instance_code, name, status, created_by, updated_by)
  VALUES (v_p2, v_mod_box, 'SBX-01', 'Main Span Steel Box', 'modeling', v_user, v_user);
  INSERT INTO project_module_instances (project_id, engineering_module_id, instance_code, name, status, created_by, updated_by)
  VALUES (v_p3, v_mod_wh, 'WH-01', 'Warehouse Frame', 'draft', v_user, v_user);

  -- ---- structural model: a two-bay portal frame (units: m) ---------------
  INSERT INTO structural_models (project_id, module_instance_revision_id, name, model_dimension, analysis_method,
                                 coordinate_system, solver_name, solver_version, tolerance, created_by, updated_by)
  VALUES (v_p1, v_rev, 'Portal Frame Model', '2D', 'matrix_method', 'global', 'Sivia Matrix Solver', '1.0-demo', 1e-6, v_user, v_user)
  RETURNING id INTO v_model;

  INSERT INTO structural_nodes (structural_model_id, node_number, x, y, z) VALUES (v_model, 1, 0, 0, 0) RETURNING id INTO v_n1;
  INSERT INTO structural_nodes (structural_model_id, node_number, x, y, z) VALUES (v_model, 2, 6, 0, 0) RETURNING id INTO v_n2;
  INSERT INTO structural_nodes (structural_model_id, node_number, x, y, z) VALUES (v_model, 3, 12, 0, 0) RETURNING id INTO v_n3;
  INSERT INTO structural_nodes (structural_model_id, node_number, x, y, z) VALUES (v_model, 4, 0, 4, 0) RETURNING id INTO v_n4;
  INSERT INTO structural_nodes (structural_model_id, node_number, x, y, z) VALUES (v_model, 5, 6, 4, 0) RETURNING id INTO v_n5;
  INSERT INTO structural_nodes (structural_model_id, node_number, x, y, z) VALUES (v_model, 6, 12, 4, 0) RETURNING id INTO v_n6;

  INSERT INTO structural_elements (structural_model_id, element_number, element_code, element_type, start_node_id, end_node_id, material_id, length)
  VALUES (v_model, 1, 'C1', 'column', v_n1, v_n4, v_mat, 4) RETURNING id INTO v_e1;
  INSERT INTO structural_elements (structural_model_id, element_number, element_code, element_type, start_node_id, end_node_id, material_id, length)
  VALUES (v_model, 2, 'C2', 'column', v_n2, v_n5, v_mat, 4) RETURNING id INTO v_e2;
  INSERT INTO structural_elements (structural_model_id, element_number, element_code, element_type, start_node_id, end_node_id, material_id, length)
  VALUES (v_model, 3, 'C3', 'column', v_n3, v_n6, v_mat, 4) RETURNING id INTO v_e3;
  INSERT INTO structural_elements (structural_model_id, element_number, element_code, element_type, start_node_id, end_node_id, material_id, length)
  VALUES (v_model, 4, 'B1', 'beam', v_n4, v_n5, v_mat, 6) RETURNING id INTO v_e4;
  INSERT INTO structural_elements (structural_model_id, element_number, element_code, element_type, start_node_id, end_node_id, material_id, length)
  VALUES (v_model, 5, 'B2', 'beam', v_n5, v_n6, v_mat, 6) RETURNING id INTO v_e5;

  INSERT INTO supports (structural_model_id, structural_node_id, support_type, restrain_ux, restrain_uy, restrain_rz)
  VALUES (v_model, v_n1, 'fixed', true, true, true), (v_model, v_n2, 'fixed', true, true, true), (v_model, v_n3, 'fixed', true, true, true);

  INSERT INTO load_cases (structural_model_id, code, name, load_category, analysis_type, self_weight_multiplier)
  VALUES (v_model, 'DL', 'Dead Load', 'dead', 'static', 1.0) RETURNING id INTO v_lc_dl;
  INSERT INTO load_cases (structural_model_id, code, name, load_category, analysis_type, self_weight_multiplier)
  VALUES (v_model, 'LL', 'Live Load', 'live', 'static', 0) RETURNING id INTO v_lc_ll;

  INSERT INTO load_combinations (structural_model_id, code, name, combination_type, limit_state, engineering_standard_id)
  VALUES (v_model, 'COMB1', '1.2 DL + 1.6 LL (Strength I)', 'linear_add', 'ultimate', v_std) RETURNING id INTO v_cmb;
  INSERT INTO load_combination_items (load_combination_id, load_case_id, factor, operator)
  VALUES (v_cmb, v_lc_dl, 1.2, 'add'), (v_cmb, v_lc_ll, 1.6, 'add');

  -- distributed gravity load on the beams, lateral load at the eaves
  INSERT INTO element_loads (load_case_id, structural_element_id, load_type, direction, start_position, end_position, start_value, end_value, coordinate_system)
  VALUES (v_lc_dl, v_e4, 'uniform', 'global_y', 0, 6, -24.0, -24.0, 'global'),
         (v_lc_dl, v_e5, 'uniform', 'global_y', 0, 6, -24.0, -24.0, 'global');
  INSERT INTO nodal_loads (load_case_id, structural_node_id, force_x) VALUES (v_lc_ll, v_n4, 15.0);

  -- ---- analysis run + cases ---------------------------------------------
  INSERT INTO analysis_runs (structural_model_id, module_instance_revision_id, run_number, run_name, analysis_method,
                             solver_name, solver_version, status, progress_percentage, requested_by, started_at, completed_at,
                             summary, warning_count, error_count)
  VALUES (v_model, v_rev, 7, 'Frame analysis #7', 'matrix_method', 'Sivia Matrix Solver', '1.0-demo', 'completed', 100,
          v_user, now() - interval '6 seconds', now(),
          '{"max_displacement_mm":4.12,"max_moment_kNm":60.3}'::jsonb, 0, 0)
  RETURNING id INTO v_run;

  INSERT INTO analysis_run_cases (analysis_run_id, load_case_id, case_name, case_type, status)
  VALUES (v_run, v_lc_dl, 'Dead Load', 'load_case', 'completed') RETURNING id INTO v_rc1;
  INSERT INTO analysis_run_cases (analysis_run_id, load_combination_id, case_name, case_type, status)
  VALUES (v_run, v_cmb, 'Strength I', 'load_combination', 'completed') RETURNING id INTO v_rc2;

  -- ---- matrices ----------------------------------------------------------
  INSERT INTO analysis_matrices (analysis_run_id, structural_element_id, matrix_type, matrix_name, row_count, column_count, row_labels, column_labels, matrix_values)
  VALUES (v_run, v_e4, 'local_stiffness', 'Local Stiffness — B1', 6, 6,
          '["u1","v1","r1","u2","v2","r2"]'::jsonb, '["u1","v1","r1","u2","v2","r2"]'::jsonb,
          '[[21000,0,-4200,-21000,0,-4200],[0,63000,12600,0,-63000,12600],[-4200,12600,33600,4200,-12600,16800],[-21000,0,4200,21000,0,4200],[0,-63000,-12600,0,63000,-12600],[-4200,12600,16800,4200,-12600,33600]]'::jsonb);
  INSERT INTO analysis_matrices (analysis_run_id, matrix_type, matrix_name, row_count, column_count, row_labels, column_labels, matrix_values)
  VALUES (v_run, 'global_stiffness', 'Assembled Global Stiffness', 6, 6,
          '["D1","D2","D3","D4","D5","D6"]'::jsonb, '["D1","D2","D3","D4","D5","D6"]'::jsonb,
          '[[36500,0,-6300,-31500,0,-6300],[0,99500,18900,0,-94500,18900],[-6300,18900,55400,6300,-18900,25200],[-31500,0,6300,36500,0,6300],[0,-94500,-18900,0,99500,-18900],[-6300,18900,25200,6300,-18900,55400]]'::jsonb);
  INSERT INTO analysis_matrices (analysis_run_id, matrix_type, matrix_name, row_count, column_count, row_labels, column_labels, matrix_values)
  VALUES (v_run, 'displacement_vector', 'Displacement Vector {D}', 6, 1,
          '["D1","D2","D3","D4","D5","D6"]'::jsonb, '["value"]'::jsonb,
          '[[0.00412],[-0.00018],[-0.00067],[0.00398],[-0.00021],[0.00059]]'::jsonb);

  -- ---- calculation steps -------------------------------------------------
  INSERT INTO calculation_steps (analysis_run_id, sequence_number, step_code, title, description, calculation_method, formula_latex, is_success)
  VALUES
   (v_run, 1, 'ELEM_K', 'Local stiffness matrices', 'Form each member local stiffness matrix from EA/L and EI/L^3 terms.', 'Direct stiffness', 'k = \frac{EI}{L^3}\begin{bmatrix}12 & 6L \\ 6L & 4L^2\end{bmatrix}', true),
   (v_run, 2, 'ASSEMBLE', 'Assemble global stiffness', 'Transform and sum member contributions into the global matrix.', 'Assembly', 'K = \sum_e T_e^{T} k_e T_e', true),
   (v_run, 3, 'SOLVE', 'Solve for displacements', 'Apply boundary conditions and solve the reduced system.', 'Gaussian elimination', '\{D\} = [K]^{-1}\{F\}', true);

  -- ---- results (BIGINT identity tables: omit id) -------------------------
  INSERT INTO node_displacement_results (analysis_run_case_id, structural_node_id, step_number, ux, uy, rz, resultant_translation)
  VALUES (v_rc1, v_n4, 1, 4.12, -0.18, -0.00067, 4.124),
         (v_rc1, v_n5, 1, 3.98, -0.21, 0.00059, 3.986),
         (v_rc1, v_n6, 1, 4.01, -0.19, 0.00061, 4.014);

  INSERT INTO node_reaction_results (analysis_run_case_id, structural_node_id, reaction_x, reaction_y, moment_z)
  VALUES (v_rc1, v_n1, -18.4, 96.2, 24.6), (v_rc1, v_n2, 2.1, 142.7, -3.2), (v_rc1, v_n3, 16.3, 91.1, -21.0);

  INSERT INTO element_force_results (analysis_run_case_id, structural_element_id, station, axial_force, shear_y, moment_z)
  VALUES (v_rc1, v_e1, 0, -96.2, 18.4, 24.6), (v_rc1, v_e1, 4, -96.2, 18.4, -48.0),
         (v_rc1, v_e4, 0, -2.1, 72.4, -48.0), (v_rc1, v_e4, 3, -2.1, 0.0, 60.3), (v_rc1, v_e4, 6, -2.1, -72.4, -45.2);

  INSERT INTO internal_force_diagram_points (analysis_run_case_id, structural_element_id, diagram_type, station, value, normalized_station)
  SELECT v_rc1, v_e4, 'moment_z', s.x, -48 + 36.2 * s.x - 6.03 * s.x * s.x, s.x / 6.0
  FROM generate_series(0, 6) AS s(x);

  -- ---- design checks -----------------------------------------------------
  INSERT INTO design_check_sets (project_id, module_instance_revision_id, analysis_run_id, name, design_standard_id, limit_state, status, requested_by, created_by, updated_by)
  VALUES (v_p1, v_rev, v_run, 'Strength I design checks', v_std, 'ultimate', 'completed', v_user, v_user, v_user)
  RETURNING id INTO v_cs;

  INSERT INTO design_check_items (design_check_set_id, structural_element_id, entity_type, check_code, check_name, check_category,
                                  demand_value, capacity_value, dc_ratio, allowable_ratio, check_status, equation_reference, governing_combination)
  VALUES
   (v_cs, v_e1, 'element', 'F2', 'Flexure — column C1', 'flexure', 48.0, 86.4, 0.556, 1.0, 'pass', 'SNI 1729:2020 F2', '1.2DL+1.6LL'),
   (v_cs, v_e4, 'element', 'F2', 'Flexure — beam B1', 'flexure', 60.3, 86.4, 0.698, 1.0, 'pass', 'SNI 1729:2020 F2', '1.2DL+1.6LL'),
   (v_cs, v_e2, 'element', 'H1', 'Axial + flexure interaction — C2', 'interaction', 0.94, 1.00, 0.940, 1.0, 'warning', 'SNI 1729:2020 H1', '1.2DL+1.6LL'),
   (v_cs, v_e4, 'element', 'L3', 'Deflection — beam B1', 'deflection', 22.4, 16.7, 1.341, 1.0, 'fail', 'L/360', '1.0DL+1.0LL');

  -- ---- report + files ----------------------------------------------------
  INSERT INTO reports (project_id, module_instance_revision_id, analysis_run_id, design_check_set_id, report_code, title, report_type, revision_number, status, generated_by, generated_at, approved_by, approved_at, report_data, created_by, updated_by)
  VALUES (v_p1, v_rev, v_run, v_cs, 'RPT-001', 'Frame Analysis Report', 'analysis_report', 2, 'approved', v_user, now(), v_user, now(),
          '{"sections":[{"title":"Summary","body":"Two-bay portal frame analysed with the direct stiffness method. All strength checks pass; one deflection check governs and requires a deeper beam section."}]}'::jsonb, v_user, v_user);

  INSERT INTO files (organization_id, project_id, uploaded_by, original_name, stored_name, file_extension, mime_type, file_size, storage_provider, storage_bucket, storage_key, created_by, updated_by)
  VALUES (v_org, v_p1, v_user, 'frame-model.json', 'frame-model-001.json', 'json', 'application/json', 18422, 'local', 'sivia-demo', 'projects/frm-2026-001/frame-model.json', v_user, v_user),
         (v_org, v_p1, v_user, 'analysis-report.pdf', 'analysis-report-001.pdf', 'pdf', 'application/pdf', 248301, 'local', 'sivia-demo', 'projects/frm-2026-001/analysis-report.pdf', v_user, v_user);

  RAISE NOTICE 'Demo account seeded: % / demo12345 (user %, org %)', v_email, v_user, v_org;
END
$$;

NOTIFY pgrst, 'reload schema';
