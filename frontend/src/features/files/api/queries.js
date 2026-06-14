import { useQuery } from "@tanstack/react-query";
import { createRepository, makeKeys } from "../../../lib/repository.js";
import { op } from "../../../lib/postgrest/filters.js";

export const filesRepository = createRepository("files", {
  defaultSelect: "*,uploaded_by_user:users(full_name)",
  searchColumns: ["original_name", "file_extension"],
  defaultOrder: "created_at.desc.nullslast",
  softDelete: true,
});
export const exportsRepository = createRepository("exports", {
  defaultSelect: "*,file:files(id,public_url,original_name)",
  defaultOrder: "created_at.desc.nullslast",
});

export const fileKeys = makeKeys("files");

export function useFiles({ projectId, extension, search, page = 1, pageSize = 50 } = {}) {
  const filters = {};
  if (projectId) filters.project_id = op.eq(projectId);
  if (extension) filters.file_extension = op.eq(extension);
  return useQuery({
    queryKey: fileKeys.list({ projectId, extension, search, page, pageSize }),
    queryFn: ({ signal }) => filesRepository.list({ filters, search, page, pageSize, count: true, signal }),
    enabled: Boolean(projectId),
    placeholderData: (p) => p,
  });
}

export function useExports({ projectId } = {}) {
  return useQuery({
    queryKey: makeKeys("exports").list({ projectId }),
    queryFn: ({ signal }) => exportsRepository.list({ filters: { project_id: op.eq(projectId) }, pageSize: 100, signal }),
    enabled: Boolean(projectId),
  });
}
