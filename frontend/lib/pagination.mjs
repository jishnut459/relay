export function normalizePageLimit(limit, defaultLimit = 25, maxLimit = 100) {
  if (!Number.isInteger(limit) || limit <= 0) return defaultLimit;
  return Math.min(limit, maxLimit);
}
