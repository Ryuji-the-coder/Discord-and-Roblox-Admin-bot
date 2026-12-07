'use strict';

/** Roles a member can hold, lowest first. Leaves out Guest (0) and Owner (255). */
function ladder(roles) {
  return roles
    .filter((r) => r.rank > 0 && r.rank < 255)
    .sort((a, b) => a.rank - b.rank || a.id - b.id);
}

/** The next role above the given rank number, or null. */
function nextRole(roles, rank) {
  return ladder(roles).find((r) => r.rank > rank) || null;
}

/** The next role below the given rank number, or null. */
function prevRole(roles, rank) {
  const lower = ladder(roles).filter((r) => r.rank < rank);
  return lower.length ? lower[lower.length - 1] : null;
}

/**
 * Finds a role from what the user typed or picked:
 *   "id:12345" (picked from the list), a rank number, or a role name.
 */
function findRole(roles, query) {
  const q = String(query || '').trim();
  const all = ladder(roles);
  if (!q) return null;

  const picked = /^id:(\d+)$/i.exec(q);
  if (picked) return all.find((r) => String(r.id) === picked[1]) || null;

  if (/^\d+$/.test(q)) {
    const n = Number(q);
    return all.find((r) => r.rank === n) || all.find((r) => String(r.id) === q) || null;
  }

  const lower = q.toLowerCase();
  const exact = all.filter((r) => r.name.toLowerCase() === lower);
  if (exact.length) return exact.length === 1 ? exact[0] : null;
  const starts = all.filter((r) => r.name.toLowerCase().startsWith(lower));
  return starts.length === 1 ? starts[0] : null;
}

module.exports = { ladder, nextRole, prevRole, findRole };
