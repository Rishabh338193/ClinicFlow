/**
 * Parses standard pagination and sorting query parameters safely.
 * @param {Record<string, unknown>} query
 * @param {{ defaultLimit?: number, maxLimit?: number, allowedSortFields?: string[], defaultSortBy?: string }} [options]
 */
export function parsePagination(
  query,
  {
    defaultLimit = 10,
    maxLimit = 100,
    allowedSortFields = ["createdAt"],
    defaultSortBy = "createdAt",
  } = {}
) {
  const rawPage = Number(query.page);
  const rawLimit = Number(query.limit);

  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const limit =
    Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, maxLimit) : defaultLimit;
  const skip = (page - 1) * limit;

  const sortBy =
    typeof query.sortBy === "string" && allowedSortFields.includes(query.sortBy)
      ? query.sortBy
      : defaultSortBy;

  const sortOrder = query.sortOrder === "asc" ? "asc" : "desc";

  return { page, limit, skip, sortBy, sortOrder };
}

/**
 * Builds pagination metadata for consistent list responses.
 * @param {{ page: number, limit: number, total: number }} params
 */
export function buildPaginationMeta({ page, limit, total }) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return {
    page,
    limit,
    total,
    totalPages,
    hasNextPage: page < totalPages,
    hasPrevPage: page > 1,
  };
}
