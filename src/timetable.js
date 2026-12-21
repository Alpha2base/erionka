// Timetable clash checks. A slot is { id, day, start_min, end_min, venue_id, lecturer_id, level, code, venue, on_date }.
// Two slots clash when they overlap in time on the same day and share a venue, a lecturer or a level.

// A class with on_date happens once; without, it repeats every week. Two one-off classes on different dates never meet.
export const overlaps = (a, b) => a.day === b.day && (!a.on_date || !b.on_date || a.on_date === b.on_date)
  && a.start_min < b.end_min && b.start_min < a.end_min;

export function findClashes(slots) {
  const out = [];
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const a = slots[i], b = slots[j];
      if (!overlaps(a, b)) continue;
      const reasons = [];
      if (a.venue_id === b.venue_id) reasons.push('venue');
      if (a.lecturer_id && a.lecturer_id === b.lecturer_id) reasons.push('lecturer');
      if (a.level === b.level) reasons.push('level');
      if (reasons.length) out.push({ a, b, reasons });
    }
  }
  return out;
}

// Clashes that a proposed new slot would cause against the existing ones.
export const clashesFor = (proposed, existing) => findClashes([proposed, ...existing]).filter((c) => c.a === proposed || c.b === proposed);

export function describeClash(c) {
  const what = c.reasons.map((r) => (r === 'venue' ? `${c.a.venue} is booked twice` : r === 'lecturer' ? 'the same lecturer is booked twice' : `${c.a.level} level has two classes at once`));
  return `${c.a.code} and ${c.b.code}: ${what.join('; ')}`;
}
