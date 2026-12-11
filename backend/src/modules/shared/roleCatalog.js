import { setCustomRoles, setRoleRules } from './permissions.js';
import { BUILTIN_ROLE_LABELS, ROLE_LABELS } from './admin.js';

// Reads the roles table into memory: the names of every role (so renamed
// roles show everywhere) and the rules of every role (levels, plan access,
// editing facilities, giving roles).
// Called when the server starts and after each change on the Roles screen.
// StrideQI runs as one server process, so this copy stays current.
export async function loadRoleCatalog(db) {
  const rows = (await db.query(
    `SELECT code, name, is_builtin, levels, can_view_plans, can_review, is_active,
            plan_access, can_edit_facilities, can_assign_roles, can_set_chain FROM roles`
  )).rows;
  for (const code of Object.keys(ROLE_LABELS)) {
    if (!(code in BUILTIN_ROLE_LABELS)) delete ROLE_LABELS[code];
  }
  for (const r of rows) ROLE_LABELS[r.code] = r.name;
  setCustomRoles(rows.filter((r) => !r.is_builtin));
  setRoleRules(rows);
  return rows;
}
