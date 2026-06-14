import { createRepository } from "../../../lib/repository.js";

/** projects table (see database/init.sql §9). */
export const projectsRepository = createRepository("projects", {
  defaultSelect: "*,organization:organizations(id,name,code,slug)",
  searchColumns: ["name", "project_code", "client_name", "description"],
  defaultOrder: "updated_at.desc.nullslast",
  softDelete: true,
});

/** project_members table. */
export const projectMembersRepository = createRepository("project_members", {
  defaultSelect: "*,user:users(id,full_name,email,avatar_url)",
  defaultOrder: "created_at.asc",
});
