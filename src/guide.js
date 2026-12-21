// How to use Erionka: an interactive guide on the site, by role, and the same guide as a PDF manual.

import { html } from './util.js';
import { page } from './layout.js';
import { exportResponse } from './export.js';

// [task, how]. Keep each step to what the site really does.
export const GUIDE = {
  student: { label: 'Students', steps: [
    ['Sign in and join', 'Sign in with Google. Open Join, choose Student, type the join code from your department, your matric number and your level (for example 400 or 700). A lecturer or the department approves you.'],
    ['Find your dashboard', 'After approval, your department appears under My page. Its dashboard shows today’s classes, events, attendance, assessments due and released results as tiles.'],
    ['Register courses', 'Open Courses. Each course shows its type: C (compulsory), E (elective) or O (optional). Register or deregister E and O courses; compulsory courses cannot be dropped.'],
    ['Check in to a class', 'Scan the moving QR code on the lecture screen with your phone camera, or type the 6-character code at /checkin. With no data, press Check in anyway: the phone sends it when you are back online the same day.'],
    ['Take assessments', 'Open Assessments. Quizzes and CAs are answered online (some are timed and hand in automatically). Assignments take a link to your work, usually a Google Drive file.'],
    ['Track your progress', 'My progress shows your total so far, grade and GPA from released results, and your attendance. Below 75% attendance is marked in red.'],
    ['Download your records', 'On My progress, Attendance and Assessments, press Excel, PDF or CSV to download your own report.'],
    ['Change the colours', 'Press the palette button at the top to pick one of seven colour themes.'],
  ] },
  lecturer: { label: 'Teachers', steps: [
    ['Join as a teacher', 'Sign in with Google, open Join, choose Teacher (lecturer) and type the join code. The HOD or an administrator approves you.'],
    ['Approve students', 'Join requests (in the menu and on the dashboard) lists students asking to join. Approve or reject each one.'],
    ['Your courses', 'Courses shows the ones you lead, teach or moderate. Each course page has the class list, materials, assessments and attendance.'],
    ['Take attendance', 'On a course page, under Take attendance, choose QR code (shown on the projector), Typed code (students type it) or Register by hand. Set how many minutes it stays open.'],
    ['Correct a register', 'Open any class register to tick or untick students, or mark everyone present. Every change is recorded with your name.'],
    ['Share materials', 'Add links, Google Drive files and embedded videos, slides or forms to the course page.'],
    ['Set assessments', 'Assessments > New: choose quiz, CA, assignment or exam. Add questions (multiple choice, checkboxes, short answer, number, scale, paragraph) with answers for automatic marking, then publish.'],
    ['Mark and release', 'Open Marks to enter or paste marks (matric, mark per line) and feedback. Release results when ready: students then see them.'],
    ['Analyse and export', 'Reports has Overview, Students, Attendance and Assessments tabs with filters. Every tab, mark sheet, register and class list downloads as Excel, PDF or CSV.'],
  ] },
  coordinator: { label: 'Coordinators and exam officers', steps: [
    ['What you see', 'Course coordinators and exam officers see every course’s assessments, registers and reports, without managing people.'],
    ['Semester dates', 'Semester dates: set lecture, exam and results dates. They drive the calendar and the semester progress bar.'],
    ['Watch progress', 'The Assessments tab in Reports shows what is handed in, waiting to be marked and released, for every course.'],
    ['Find students at risk', 'Reports > Students, tick At risk only: below 75% attendance or under 40% total. Download the list for the exam board.'],
    ['Export for meetings', 'Every report downloads as Excel (one sheet per table), PDF (ready to print or send) or CSV.'],
  ] },
  admin: { label: 'HODs and administrators', steps: [
    ['Open the account', 'Open an account for your department (free up to 50 students). You become its administrator; tick the box if you are the HOD.'],
    ['Share the join code', 'People shows the join code. Staff and students enter it at /join and choose student, teacher, HOD or administrator.'],
    ['Approve people', 'You approve lecturers; only an administrator approves a new HOD or administrator. Lecturers approve students. You can also add staff directly by email.'],
    ['Set the semester', 'Semester dates first, then courses: code, title, units, level (typed, 100 to 1000), type C/E/O, module leader, lecturers and moderators.'],
    ['Build the timetable', 'Timetable: course, lecturer, day or date, time, venue and seats in one form. Clashes of venue, lecturer or level are refused unless you choose to save anyway.'],
    ['Run the department', 'The dashboard shows students, clashes, join requests and semester dates. Reports covers the whole department, with filters and exports.'],
    ['Keep it safe', 'Remove roles from People when staff leave. Approvals, role changes, register corrections and marks record who made them.'],
  ] },
};
const ROLE_OF = (access) => (!access ? 'student' : access.manage || access.owner ? 'admin' : access.oversight ? 'coordinator' : access.staff ? 'lecturer' : 'student');
export const guideRoleFor = ROLE_OF;

export function guidePage(ctx) {
  const { url, person } = ctx;
  const role = GUIDE[url.searchParams.get('role')] ? url.searchParams.get('role') : 'student';
  if (url.searchParams.get('format') === 'pdf' || url.searchParams.get('format') === 'xlsx' || url.searchParams.get('format') === 'csv') {
    const picked = url.searchParams.get('all') === '1' ? Object.keys(GUIDE) : [role];
    return exportResponse(url.searchParams.get('format'), { filename: `erionka-guide${picked.length > 1 ? '' : `-${role}`}`, title: `How to use Erionka${picked.length > 1 ? '' : `: ${GUIDE[role].label}`}`,
      subtitle: 'Step-by-step guide. The live, interactive version is at /guide on the site.',
      sheets: picked.map((k) => ({ name: GUIDE[k].label, columns: ['Step', 'Task', 'How'], rows: GUIDE[k].steps.map(([t, h], i) => [i + 1, t, h]) })) });
  }
  const g = GUIDE[role];
  return page({ title: 'How to use Erionka', person, body: html`<section class="guide">
    <h1>How to use Erionka</h1>
    <p class="lead">Pick who you are. Each step is a card: tap or hover to tilt it, and follow them in order.</p>
    <div class="seg tabs" role="tablist">${Object.entries(GUIDE).map(([k, v]) => html`<a role="tab" aria-selected="${String(k === role)}" class="${k === role ? 'on' : ''}" href="?role=${k}">${v.label}</a>`)}</div>
    <div class="export-bar"><span>Manual</span><a class="btn quiet small ex-pdf" href="?role=${role}&format=pdf">PDF: ${g.label}</a><a class="btn quiet small ex-pdf" href="?all=1&format=pdf">PDF: everyone</a></div>
    <ol class="steps">${g.steps.map(([t, h], i) => html`<li class="step card" data-tilt style="--i:${i}"><span class="coin3d"><b>${i + 1}</b></span><div><h3>${t}</h3><p>${h}</p></div></li>`)}</ol>
    <p class="muted small">Need more help? Ask your department’s administrator, or try everything safely in the <a href="/demo">demo</a>.</p></section>` });
}
