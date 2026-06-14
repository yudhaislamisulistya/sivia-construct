import { useQuery } from "@tanstack/react-query";
import { createRepository, makeKeys } from "../../../lib/repository.js";
import { op } from "../../../lib/postgrest/filters.js";

export const organizationsRepository = createRepository("organizations", {
  defaultSelect: "*",
  searchColumns: ["name", "code", "legal_name"],
  defaultOrder: "name.asc",
  softDelete: true,
});
export const organizationMembersRepository = createRepository("organization_members", {
  defaultSelect: "*,user:users(id,full_name,email,avatar_url)",
});

const keys = makeKeys("organizations");

/** In anonymous mode RLS yields an empty list (handled gracefully by the UI). */
export function useOrganizations() {
  return useQuery({
    queryKey: keys.list(),
    queryFn: ({ signal }) => organizationsRepository.list({ pageSize: 100, signal }),
  });
}

export function useOrganization(id) {
  return useQuery({
    queryKey: keys.detail(id),
    queryFn: ({ signal }) => organizationsRepository.get(id, { signal }),
    enabled: Boolean(id),
  });
}

export function useOrganizationMembers(organizationId) {
  return useQuery({
    queryKey: keys.sub(organizationId, "members"),
    queryFn: ({ signal }) => organizationMembersRepository.list({ filters: { organization_id: op.eq(organizationId) }, signal }),
    enabled: Boolean(organizationId),
  });
}
