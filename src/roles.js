// Who may do what. Every permission is scoped to one account; a role never reaches another account,
// except that an admin or dean of a parent account (faculty, university) may look into its children.

export const ROLE_LABELS = {
  admin: 'Account administrator',
  hod: 'Head of Department',
  exam_officer: 'Exam officer',
  course_coordinator: 'Course coordinator',
  level_adviser: 'Level adviser',
  lecturer: 'Lecturer',
  student: 'Student',
  dean: 'Dean',
};

const STAFF = new Set(['admin', 'hod', 'exam_officer', 'course_coordinator', 'level_adviser', 'lecturer', 'dean']);
const MANAGERS = new Set(['admin', 'hod']);

export async function rolesIn(env, personId, accountId) {
  const { results } = await env.DB.prepare('SELECT role, scope FROM roles WHERE person_id = ? AND account_id = ?')
    .bind(personId, accountId).all();
  return results;
}

// Accounts above this one (parent, grandparent), nearest first.
export async function ancestors(env, account) {
  const out = [];
  let parentId = account.parent_id;
  while (parentId && out.length < 3) {
    const p = await env.DB.prepare('SELECT * FROM accounts WHERE id = ?').bind(parentId).first();
    if (!p) break;
    out.push(p);
    parentId = p.parent_id;
  }
  return out;
}

// Everything the request handlers need to decide, worked out once per request.
export async function accessFor(env, person, account, { owner = false } = {}) {
  const roles = person ? await rolesIn(env, person.id, account.id) : [];
  const names = new Set(roles.map((r) => r.role));
  let overseer = false;
  if (person && !names.size) {
    for (const a of await ancestors(env, account)) {
      const up = await rolesIn(env, person.id, a.id);
      if (up.some((r) => r.role === 'admin' || r.role === 'dean')) { overseer = true; break; }
    }
  }
  const has = (r) => names.has(r);
  return {
    roles,
    owner,
    overseer,
    member: owner || overseer || names.size > 0,
    staff: owner || overseer || [...names].some((r) => STAFF.has(r)),
    manage: owner || [...names].some((r) => MANAGERS.has(r)),
    student: has('student'),
    lecturer: has('lecturer'),
    // Sees every course's assessments and reports, without managing people or courses.
    oversight: owner || overseer || [...names].some((r) => MANAGERS.has(r) || r === 'exam_officer' || r === 'course_coordinator'),
    // Sets semester dates.
    setsDates: owner || [...names].some((r) => MANAGERS.has(r) || r === 'exam_officer' || r === 'course_coordinator'),
    levels: roles.filter((r) => r.role === 'level_adviser').map((r) => Number(r.scope)),
    has,
  };
}
