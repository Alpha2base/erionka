// How to use Erionka: the handbook at /guide (a 3D chapter wheel, contents with scroll-spy and search,
// role learning paths, illustrated chapters with links into the platform) and the same handbook as a PDF manual.

import { html } from './util.js';
import { page } from './layout.js';
import { exportResponse } from './export.js';
import { icon } from './dashboard.js';
import { DEMO_SLUG } from './demo.js';

// [task, how]. Keep each step to what the site really does.
export const GUIDE = {
  student: { label: 'Students', steps: [
    ['Sign in and join', 'Sign in with Google. Open Join, choose Student, type the join code from your department, your student ID (matric number) and your level (for example 400 or 700). A lecturer or the department approves you.'],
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
    ['Mark and release', 'Open Marks to enter or paste marks (student ID, mark per line) and feedback. Release results when ready: students then see them.'],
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

// ---------------------------------------------------------------- the handbook
// One chapter per part of the platform. Each chapter: who it is for, where it lives, the steps,
// tips and warnings, and a 3D figure. Keep every sentence true to what the site really does.

const ALL = ['student', 'lecturer', 'coordinator', 'admin'];
const STAFF = ['lecturer', 'coordinator', 'admin'];
export const ROLE_NAMES = { student: 'Student', lecturer: 'Teacher', coordinator: 'Coordinator / exam officer', admin: 'HOD / administrator' };

// where: [label, path] — a path starting with "a:" is inside a department account (the menu item named after it).
export const HANDBOOK = [
  { id: 'welcome', title: 'Welcome to Erionka', ic: 'book', roles: ALL, fig: 'orbit',
    intro: 'Erionka (from the Yorùbá ẹ̀rí òǹkà, “proof of figures”) keeps a university, college, faculty or department, in any country, in one place: semester dates, a calendar, courses, a timetable with clash checks, class check-in by QR code, course materials, assessments, results and reports. It runs in the browser on any phone or computer, and works on weak networks.',
    sections: [
      { h: 'How the platform is organised', p: 'Everything belongs to an account. An account is a university, a faculty or a department. People join an account with its join code and get a role in it. A role only ever applies inside that one account.' },
      { h: 'The roles', table: [['Role', 'What they do'],
        ['Student', 'Registers for courses, checks in to classes, takes assessments, sees released results and attendance.'],
        ['Lecturer (teacher)', 'Leads or teaches courses: takes attendance, shares materials, sets and marks assessments, approves students.'],
        ['Course coordinator / exam officer', 'Oversees every course’s assessments, registers and reports; sets semester dates.'],
        ['Level adviser', 'Staff member who looks after one level (for example 300 level).'],
        ['Head of Department (HOD)', 'Runs the department: courses, timetable, staff, approvals and reports.'],
        ['Account administrator', 'Sets up the account, people, join requests and semester dates. Only an administrator approves a new HOD or administrator.'],
        ['Dean', 'An administrator or dean of a faculty or university can look into the departments under it.']] },
      { h: 'What you need', p: 'A Google (Gmail) account to sign in, and your department’s join code. Nothing to install: the site can be added to your phone’s home screen like an app.' },
    ],
    where: [['Home page', '/'], ['Sign in', '/login']] },

  { id: 'sign-in', title: 'Signing in and installing the app', ic: 'user', roles: ALL, fig: 'phone',
    intro: 'You sign in with Google. There are no passwords to remember.',
    steps: [
      ['Press Sign in with Google', 'On the home page or at the top right of any page. Choose your Google (Gmail) account.'],
      ['Land on My page', 'My page lists every account you belong to, and requests still waiting for approval. Tap an account to open its dashboard.'],
      ['Add your phone number (optional)', 'On My page, save a phone number so staff can reach you. Only staff see contact details.'],
      ['Install it on your phone', 'In Chrome, open the menu and choose Add to Home screen (on iPhone: Share › Add to Home Screen). Erionka then opens full screen, straight to My page.'],
      ['Sign out', 'Use Sign out at the top right, especially on a shared computer.'],
    ],
    tips: ['The installed app keeps a copy of the check-in page, so it opens even with no data.'],
    where: [['Sign in', '/login'], ['My page', '/me']] },

  { id: 'open-account', title: 'Opening an account for your department', ic: 'flag', roles: ['admin'], fig: 'blocks',
    intro: 'Anyone can open an account for a department, faculty or university. The person who opens it becomes its administrator.',
    steps: [
      ['Choose what it is for', 'Open an account › “This account is for a” Department, Faculty or University.'],
      ['Name it', 'Type the name (for example “Department of Computer Science”), the university or college, and optionally the official email domain (for example unilag.edu.ng).'],
      ['Say if you are the HOD', 'Tick “I am the Head of this department” if that is you; you get both roles.'],
      ['Press Open account', 'You land on the new account’s dashboard. Its join code is on the People page.'],
    ],
    tips: ['A new account is free and unverified, with room for up to 50 students. The platform owner verifies real institutions and raises the limit.'],
    warn: ['When the student limit is reached, new students are held as join requests instead of being added.'],
    where: [['Open an account', '/new']] },

  { id: 'join', title: 'Joining a department and approvals', ic: 'people', roles: ALL, fig: 'stairs',
    intro: 'Everyone else joins with the department’s join code. Someone in the department approves every request.',
    steps: [
      ['Get the join code', 'Ask your department. Administrators find it at the top of People.'],
      ['Open Join', 'Sign in, open Join with a code and choose who you are: Student, Teacher (lecturer), Head of Department or Administrator.'],
      ['Type the code and your details', 'Students also give their student ID (matric number) and level. The level is the year of study in hundreds, from 100 to 1000: 100 is the first year, 400 the fourth, and 700 or above is usually postgraduate.'],
      ['Send request', 'It appears on My page as waiting. Once approved, the department shows under My accounts.'],
    ],
    table: [['Who asks', 'Who approves'], ['Student', 'A lecturer, the HOD or an administrator'], ['Lecturer', 'The HOD or an administrator'], ['HOD or administrator', 'An administrator only']],
    tips: ['Students can also join by scanning a class QR code: the first scan asks for a student ID and level and adds them straight away (unless the student limit is reached).', 'Administrators can skip the request and add staff directly by email on People.'],
    where: [['Join with a code', '/join'], ['Join requests', 'a:/people']], demo: ['admin', '/people'] },

  { id: 'dashboard', title: 'Your dashboard and getting around', ic: 'chart', roles: ALL, fig: 'tiles',
    intro: 'Each account opens on a dashboard of tiles made for your role, with live counts. Tap any tile to go there.',
    sections: [
      { h: 'Tiles everyone sees', list: ['How to use: this handbook, opened at your role.', 'Today: your classes today and the next one.', 'Calendar: events in the next 7 days.'] },
      { h: 'Student tiles', list: ['Attendance: your rate; it turns green when a check-in is open now, red below 75%.', 'Assessments: how many are due in 7 days.', 'My progress: results released to you.', 'My courses: how many you registered.'] },
      { h: 'Staff tiles', list: ['Courses (or My courses).', 'To mark: work handed in but not yet marked.', 'Analytics: grades, attendance, students at risk.', 'Take attendance (lecturers).', 'Student requests waiting for you (lecturers).'] },
      { h: 'The menu', p: 'The side menu (top on a phone) has Dashboard, Calendar, Timetable, Courses, Assessments, Attendance (students), Reports or My progress, Staff, Semester dates (for those who set them) and People or Join requests. Every page has Back and Home buttons, and the semester bar shows “Week 6 of 13”.' },
    ],
    where: [['Dashboard', 'a:'], ['My page', '/me']], demo: ['student', ''] },

  { id: 'semester', title: 'Semester dates and the calendar', ic: 'calendar', roles: ALL, fig: 'calendar',
    intro: 'Semester dates drive everything with a date: the calendar, the weekly classes, the semester progress bar and attendance.',
    steps: [
      ['Add a semester (HOD, administrator, exam officer, coordinator)', 'Semester dates › type the session (2026/2027) and semester (First semester), then lectures start and end, exams start and end, and results due. Save semester.'],
      ['Open the calendar', 'Calendar shows Month, Week and Day views. Weekly classes are filled in across the lecture period, with one-off classes, semester dates and events.'],
      ['Filter by level', 'Pick a level to see only that level’s classes.'],
      ['Add an event', 'Add an event › title, start and optional end date, and who sees it: everyone, staff only, one level, or one course. Lecturers can add events for their own course.'],
      ['Mark holidays and closures', 'HODs and administrators tick “Holiday or closure”: classes and attendance counting pause on those days.'],
    ],
    tips: ['The colour key: semester dates, events, course events, and holidays and closures each have their own colour.'],
    where: [['Calendar', 'a:/calendar'], ['Semester dates', 'a:/semester']], demo: ['hod', '/calendar'] },

  { id: 'courses', title: 'Courses and registration', ic: 'book', roles: ALL, fig: 'cards',
    intro: 'A course has a code, title, units, level and type, and a teaching team.',
    sections: [
      { h: 'Course types', table: [['Type', 'Meaning'], ['C', 'Compulsory: students are on it and cannot drop it.'], ['E', 'Elective: chosen from a list.'], ['O', 'Optional.']] },
      { h: 'Teaching team', p: 'Each course has a module leader, other lecturers, and moderators. Leaders and lecturers teach and mark; moderators see everything and comment.' },
    ],
    steps: [
      ['Add a course (HOD, administrator)', 'Courses › Add a course: code, title, units, level (typed, 100 to 1000), type C/E/O, module leader (or assign later), other lecturers and moderators.'],
      ['Change the team', 'Open the course and use Save team.'],
      ['Register as a student', 'Courses lists your level’s courses. Press Register on E and O courses, or Deregister to drop them.'],
      ['Open a course page', 'It holds the class list, materials, assessments, Take attendance and each student’s attendance.'],
    ],
    where: [['Courses', 'a:/courses']], demo: ['student', '/courses'] },

  { id: 'timetable', title: 'Building the timetable (with clash checks)', ic: 'clock', roles: ['admin', 'lecturer', 'student', 'coordinator'], fig: 'grid',
    intro: 'The timetable is built one class at a time, from one form. Erionka refuses a class that clashes.',
    steps: [
      ['Add venues', 'Add a venue: name (Lecture Theatre 1) and number of seats.'],
      ['Add a class', 'Course, lecturer (or the module leader), day every week or one date only, start and end time, venue (or type a new one), and seats needed.'],
      ['Read the clash message', 'A class is refused if the same venue, the same lecturer or the same level is already busy then, or if the room has too few seats.'],
      ['Save anyway if you must', 'Tick “Save anyway if it clashes”. The dashboard keeps counting clashes until they are fixed.'],
      ['Remove a class', 'Press Remove next to it.'],
    ],
    tips: ['Students and lecturers see their own classes on the Today tile and the calendar.'],
    where: [['Timetable', 'a:/timetable']], demo: ['hod', '/timetable'] },

  { id: 'attendance', title: 'Taking attendance: QR, typed code or by hand', ic: 'finger', roles: ['lecturer', 'admin', 'coordinator'], fig: 'qr',
    intro: 'On a course page, under Take attendance, choose how students check in and how long it stays open (5 to 60 minutes; 15 by default).',
    sections: [
      { h: 'The three ways', table: [['Way', 'How it works', 'Best for'],
        ['Scan the QR code', 'A round code on the projector slowly turns and changes every 10 seconds, with a countdown ring and a live count of arrivals. A typed code is shown too.', 'Big halls with phones'],
        ['Type a code', 'A 6-character code on screen; students type it at the check-in page.', 'Phones without a working camera'],
        ['Mark by hand', 'Tick names on a register, for a date and time you choose.', 'No phones or no internet in the hall']] },
    ],
    steps: [
      ['Start', 'Course › Take attendance › choose the way › Start. For QR, put the page on the projector.'],
      ['Approve new phones', 'A student on a new phone shows up under “Phones to approve”. Approving it replaces their old phone.'],
      ['Close check-in', 'Press Close check-in, or let the time run out.'],
      ['Correct the register', 'Open the class register: find a student, tick or untick, or Mark everyone present, then Save register. Every change records who made it.'],
    ],
    warn: ['Unticking a student removes their check-in, even a scanned one.', 'One phone cannot check in two students; a shared phone is refused.'],
    where: [['Courses', 'a:/courses?show=teach']], demo: ['lecturer', '/courses?show=teach'] },

  { id: 'checkin', title: 'Checking in to a class (students)', ic: 'check', roles: ['student'], fig: 'phone',
    intro: 'Point your phone camera at the moving QR code on the lecture screen. That is all, after the first time.',
    steps: [
      ['First scan', 'Sign in with your Gmail account. If you are new to the department, give your student ID (matric number) and level once. This phone is now remembered.'],
      ['Every scan after', 'Just scan. You see a green tick with the course name.'],
      ['New phone?', 'You see “See your lecturer”. Show the screen; once they approve it on the projector, scan again.'],
      ['No camera?', 'Open the check-in page and type the 6-character code from the screen.'],
      ['No data?', 'Press Check in anyway. The phone keeps it and sends it automatically when you are back online the same day.'],
    ],
    warn: ['You must be registered for the course. Below 75% attendance usually means you cannot sit the exam, and shows in red.'],
    where: [['Check in with a code', '/checkin'], ['My attendance', 'a:/attendance']], demo: ['student', '/attendance'] },

  { id: 'materials', title: 'Sharing course materials', ic: 'book', roles: ['lecturer', 'student'], fig: 'cards',
    intro: 'Materials live on the course page. Files stay in your own Google Drive; Erionka keeps the link.',
    steps: [
      ['Pick the kind', 'File (Google Drive link), Web link, or Embed (YouTube, Vimeo, Google Slides, Docs, Forms, Jotform).'],
      ['Paste the address', 'For Drive files, first share them as “Anyone with the link can view”. Add an optional note.'],
      ['Students open them', 'Embeds play inside the course page; links open in a new tab.'],
    ],
    tips: ['Embeds only show from YouTube, Vimeo, Google Docs/Drive and Jotform; other addresses show as plain links.'],
    where: [['Courses', 'a:/courses']], demo: ['lecturer', '/courses?show=teach'] },

  { id: 'assessments', title: 'Setting assessments', ic: 'pen', roles: ['lecturer', 'coordinator', 'admin'], fig: 'papers',
    intro: 'Assessments are quizzes, continuous assessments (CA), assignments and exams, each counting for a share of the course.',
    steps: [
      ['Create', 'Assessments › New assessment: pick the course and the kind, then Create.'],
      ['Choose how students do it', 'Answer online here, Hand in a link (Google Drive file), Embedded Google Form or Jotform, or On paper (marks entered here).'],
      ['Settings', 'Instructions, marked out of, counts for (% of the course), time limit in minutes, opens and due times.'],
      ['Add questions', 'Multiple choice, checkboxes, dropdown, short answer, paragraph, number, linear scale (1 to 5), date, or link. Give the correct answer for automatic marking, or leave it empty to mark by hand. Reorder with ↑ ↓.'],
      ['Publish', 'Students see it once it is published and open.'],
    ],
    tips: ['Timed assessments hand themselves in when the time runs out.'],
    warn: ['Marks from an embedded Google Form or Jotform do not come back by themselves: enter or paste them on the mark sheet.'],
    where: [['Assessments', 'a:/assessments']], demo: ['lecturer', '/assessments'] },

  { id: 'taking', title: 'Taking assessments (students)', ic: 'pen', roles: ['student'], fig: 'papers',
    intro: 'Assessments lists everything for your courses, with its due time and status: open, handed in, closed or marked.',
    steps: [
      ['Open one', 'Read the instructions, the marks and what share of the course it counts for.'],
      ['Online', 'Press Start, answer, then Submit. A timer counts down on timed ones and hands in for you at zero.'],
      ['Hand in a link', 'Share your Google Drive file as “Anyone with the link can view”, paste the link, add a note and press Hand in.'],
      ['Embedded form', 'Fill the form on the page, then press “I have submitted the form”.'],
      ['See your marks', 'They appear once the lecturer releases results.'],
    ],
    where: [['Assessments', 'a:/assessments']], demo: ['student', '/assessments'] },

  { id: 'marking', title: 'Marking and releasing results', ic: 'check', roles: ['lecturer', 'coordinator', 'admin', 'student'], fig: 'papers',
    intro: 'Automatically marked questions are scored the moment students submit. Everything else is marked on the mark sheet.',
    steps: [
      ['Open Marks', 'From the assessment, open its mark sheet: each student, their work and their mark.'],
      ['Enter marks and feedback', 'Type a mark and feedback for each student, then Save marks.'],
      ['Or paste from a spreadsheet', 'One student per line: student ID, mark. Save pasted marks.'],
      ['Release results', 'Students see their marks only after you release them.'],
    ],
    table: [['Grade', 'Total'], ['A', '70 and above'], ['B', '60–69'], ['C', '50–59'], ['D', '45–49'], ['E', '40–44'], ['F', 'below 40']],
    tips: ['Students’ totals, grades and GPA (out of 5.00) on My progress use released results only, so they can change until all results are out.'],
    where: [['Assessments', 'a:/assessments']], demo: ['lecturer', '/assessments'] },

  { id: 'progress', title: 'My progress and attendance (students)', ic: 'chart', roles: ['student'], fig: 'bars',
    intro: 'My progress brings your results together; Attendance shows every class.',
    steps: [
      ['My progress', 'Your total so far, grade and GPA from released results, each released mark with feedback, and your attendance.'],
      ['Attendance', 'Your rate by course and your recent classes. Below 75% is in red.'],
      ['Download', 'Press Excel, PDF or CSV to keep your own copy.'],
    ],
    where: [['My progress', 'a:/reports'], ['Attendance', 'a:/attendance']], demo: ['student', '/reports'] },

  { id: 'reports', title: 'Reports and analytics (staff)', ic: 'chart', roles: STAFF, fig: 'bars',
    intro: 'Reports covers your courses (lecturers) or the whole department (HOD, administrator, coordinators), in four tabs. Filters stay set as you move between tabs.',
    sections: [
      { h: 'The tabs', table: [['Tab', 'What it shows'],
        ['Overview', 'Key numbers, grade distribution, attendance against results (each dot a student in a course), pass rate by course, top students.'],
        ['Students', 'Every student with attendance and totals. Tick “At risk only”: below 75% attendance or under 40% total.'],
        ['Attendance', 'By week, by course, by day of the week, how students checked in, lowest attendance, recent classes.'],
        ['Assessments', 'Average mark by kind, and for each assessment what is handed in, waiting to be marked and released.']] },
      { h: 'Filters', p: 'Course, level, kind and more, plus a search box. Press Apply.' },
    ],
    where: [['Reports', 'a:/reports']], demo: ['hod', '/reports'] },

  { id: 'exports', title: 'Downloading: Excel, PDF and CSV', ic: 'check', roles: ALL, fig: 'files',
    intro: 'Every report tab, mark sheet, class register, class list and a student’s own records download in three formats.',
    table: [['Format', 'Use it for'], ['Excel (.xlsx)', 'Working with the numbers: one sheet per table.'], ['PDF', 'Printing, sending or exam-board papers.'], ['CSV', 'Other systems and spreadsheets.']],
    tips: ['Look for the Excel · PDF · CSV buttons above a table. This handbook downloads as a PDF manual too (top of this page).'],
    where: [['PDF manual (everyone)', '/guide?all=1&format=pdf']] },

  { id: 'people', title: 'Managing people and roles', ic: 'people', roles: ['admin', 'lecturer'], fig: 'stairs',
    intro: 'People (Join requests for lecturers) is where the department’s members are kept in order.',
    steps: [
      ['Approve or reject', 'Waiting for approval lists every request with the role asked for.'],
      ['Add staff directly', 'Add staff: their Google email, optional phone, and role: lecturer, level adviser (with a level), exam officer, course coordinator, HOD or account administrator.'],
      ['Remove roles', 'When someone leaves, press Remove next to their role.'],
      ['Students', 'The list of students with student ID and level.'],
      ['Staff directory', 'Staff lists every staff member; contact details are visible to staff only.'],
    ],
    tips: ['Approvals, role changes, register corrections and marks all record who made them.'],
    where: [['People', 'a:/people'], ['Staff', 'a:/staff']], demo: ['admin', '/people'] },

  { id: 'themes', title: 'Colours and personal settings', ic: 'user', roles: ALL, fig: 'swatches',
    intro: 'Make Erionka yours.',
    steps: [
      ['Pick a colour theme', 'Press the palette button at the top: Indigo, Ocean, Forest, Sunset, Royal, Crimson or Graphite. Dark mode follows your phone.'],
      ['Phone number', 'Add or change it on My page.'],
    ],
    tips: ['Moving backgrounds switch off on low-power phones, in data-saver mode, and when your phone asks for reduced motion.'],
    where: [['Colour theme', '/theme'], ['My page', '/me']] },

  { id: 'demo', title: 'Practising in the demo', ic: 'flag', roles: ALL, fig: 'orbit',
    intro: 'A made-up Computer Science department, with 40 students at 300 level, six courses, a timetable with one clash on purpose, attendance, quizzes and marks.',
    steps: [
      ['Open the demo', 'Choose who to be: HOD, administrator, course coordinator, lecturer, student, or a brand-new student with no department.'],
      ['Try it all', 'Every “Try it in the demo” button in this handbook signs you in as the right person and opens the right page.'],
    ],
    warn: ['Changes you make in the demo are visible to other visitors. Never type real student data there.'],
    where: [['Demo', '/demo']] },

  { id: 'faq', title: 'Troubleshooting', ic: 'alert', roles: ALL, fig: null,
    faq: [
      ['“No account has that join code.”', 'Check the code with your department; letters are not case sensitive, and there is no 0/O or 1/I/L confusion in codes.'],
      ['My request has not been approved', 'Students are approved by a lecturer or the department; lecturers by the HOD or an administrator. Ask them to open People or Join requests.'],
      ['“See your lecturer” after scanning', 'You are on a new phone. Your lecturer approves it on the projector; then scan again.'],
      ['“That code is not open.”', 'The check-in has closed or the code was mistyped. Ask your lecturer.'],
      ['“You are not registered for this course.”', 'Register on Courses first (or ask the department for compulsory courses).'],
      ['“Your phone clock is ahead.”', 'Set your phone’s time to automatic, then try again.'],
      ['My offline check-in was refused', 'Saved check-ins must be sent within a day of the class. Open the app when you are online.'],
      ['I cannot see my marks', 'Marks show once the lecturer releases results.'],
      ['The QR code will not scan', 'Move closer or hold steady for a moment: the code changes every 10 seconds. Or type the code shown under it at the check-in page.'],
      ['The timetable refused my class', 'It clashes with the venue, lecturer or level, or the room is too small. Change it, or tick “Save anyway if it clashes”.'],
    ] },

  { id: 'glossary', title: 'Glossary', ic: 'book', roles: ALL, fig: null,
    glossary: [
      ['Account', 'A university, faculty or department on Erionka, with its own records.'],
      ['Join code', 'The short code that lets people ask to join an account.'],
      ['Student ID', 'A student’s registration number, called the matric number in many universities.'],
      ['Level', 'Year of study in hundreds: 100 is the first year, up to 1000.'],
      ['C / E / O', 'Compulsory, elective and optional courses.'],
      ['Module leader', 'The lecturer in charge of a course.'],
      ['Moderator', 'Staff who see a course and comment, without teaching it.'],
      ['Check-in', 'A student’s attendance record for one class.'],
      ['Register', 'The list of who attended one class.'],
      ['CA', 'Continuous assessment.'],
      ['Released', 'Results that students can now see.'],
      ['At risk', 'Below 75% attendance or under 40% total.'],
      ['Clash', 'Two classes using one venue, lecturer or level at once.'],
      ['Verified', 'An account the platform owner has confirmed; it can have more than 50 students.'],
    ] },
];

// ---------------------------------------------------------------- 3D figures (pure CSS; guide.css animates them)

const FIGS = {
  orbit: () => html`<div class="f3 f-orbit"><div class="o-core">E</div>${['calendar', 'clock', 'finger', 'pen', 'chart', 'book'].map((k, i) => html`<span class="o-sat" style="--k:${i}">${icon(k)}</span>`)}<i class="o-ring"></i><i class="o-ring r2"></i></div>`,
  phone: () => html`<div class="f3 f-phone"><div class="screen-3d"><div class="qr-dots">${Array.from({ length: 49 }, (_, i) => html`<i class="${(i * 7 + (i >> 2)) % 3 ? 'on' : ''}"></i>`)}</div><span class="ring"></span></div><div class="ph"><div class="ph-scr"><b>✓</b><small>Checked in · CSC 301</small></div></div><i class="beam"></i></div>`,
  qr: () => html`<div class="f3 f-phone big"><div class="screen-3d"><div class="qr-dots">${Array.from({ length: 49 }, (_, i) => html`<i class="${(i * 5 + (i >> 1)) % 3 ? 'on' : ''}"></i>`)}</div><span class="ring"></span><em class="count">37 arrived</em></div><div class="ph"><div class="ph-scr"><b>✓</b><small>Checked in</small></div></div><i class="beam"></i></div>`,
  blocks: () => html`<div class="f3 f-blocks">${[['University', 0], ['Faculty', 1], ['Department', 2]].map(([t, i]) => html`<div class="blk" style="--k:${i}"><span>${t}</span></div>`)}</div>`,
  stairs: () => html`<div class="f3 f-stairs">${[['Student', 'approved by a lecturer'], ['Lecturer', 'approved by the HOD or admin'], ['HOD / admin', 'approved by an admin']].map(([t, s], i) => html`<div class="stair" style="--k:${i}"><b>${t}</b><small>${s}</small></div>`)}</div>`,
  tiles: () => html`<div class="f3 f-tiles">${[['Today', '3'], ['Attendance', '82%'], ['To mark', '12'], ['Calendar', '4'], ['Courses', '6'], ['Analytics', '→']].map(([t, v], i) => html`<div class="tl3" style="--k:${i}"><small>${t}</small><b>${v}</b></div>`)}</div>`,
  calendar: () => html`<div class="f3 f-cal">${[0, 1, 2].map((k) => html`<div class="pg" style="--k:${k}"><b>${['October', 'November', 'December'][k]}</b><div class="days">${Array.from({ length: 28 }, (_, i) => html`<i class="${i === 9 || i === 17 ? 'ev' : i === 23 ? 'hol' : ''}"></i>`)}</div></div>`)}</div>`,
  cards: () => html`<div class="f3 f-cards">${[['CSC 301', 'C'], ['CSC 305', 'E'], ['GST 311', 'O']].map(([c, t], i) => html`<div class="cc" style="--k:${i}"><b>${c}</b><span class="ty t-${t}">${t}</span></div>`)}</div>`,
  grid: () => html`<div class="f3 f-grid"><div class="plane">${Array.from({ length: 20 }, () => html`<i></i>`)}<span class="cls" style="--x:0;--y:0">CSC 301</span><span class="cls" style="--x:2;--y:1">CSC 305</span><span class="cls" style="--x:1;--y:3">MTH 301</span><span class="cls clash" style="--x:2;--y:1">Clash!</span></div></div>`,
  papers: () => html`<div class="f3 f-papers">${['Quiz', 'CA', 'Exam'].map((t, i) => html`<div class="pp" style="--k:${i}"><b>${t}</b><i></i><i></i><i></i>${i === 2 ? html`<span class="tick">✓</span>` : ''}</div>`)}</div>`,
  bars: () => html`<div class="f3 f-bars"><div class="floor">${[62, 88, 45, 74, 95].map((v, i) => html`<div class="bar" style="--v:${v};--k:${i}"><i class="f"></i><i class="s"></i><i class="t"></i></div>`)}</div></div>`,
  files: () => html`<div class="f3 f-files">${[['XLSX', 'x'], ['PDF', 'p'], ['CSV', 'c']].map(([t, c], i) => html`<div class="fl fl-${c}" style="--k:${i}"><b>${t}</b></div>`)}</div>`,
  swatches: () => html`<div class="f3 f-sw">${['#3b5bfd', '#0369a1', '#047857', '#c2410c', '#6d28d9', '#be123c', '#334155'].map((c, i) => html`<i style="--c:${c};--k:${i}"></i>`)}</div>`,
};

// ---------------------------------------------------------------- page

// A link into a department account: straight there if you have exactly one, otherwise via the demo or My page.
function whereLink(ctx, [label, path], slug) {
  if (!path.startsWith('a:')) return html`<a class="btn quiet small" href="${path}">${label} ↗</a>`;
  const p = path.slice(2);
  if (slug) return html`<a class="btn quiet small" href="/a/${slug}${p}">${label} ↗</a>`;
  return html`<span class="where-menu">Menu › ${label}</span>`;
}

function demoButton(ctx, demo, slug) {
  if (!demo || ctx.env.DEMO_MODE !== '1') return '';
  const [as, p] = demo;
  return html`<form class="inline try" method="post" action="/auth/demo"><input type="hidden" name="as" value="${as}"><input type="hidden" name="next" value="/a/${slug}${p}"><button class="small try-btn" title="Signs you in as the demo ${ROLE_LABEL[as] || as}">▶ Try it in the demo</button></form>`;
}
const ROLE_LABEL = { hod: 'HOD', admin: 'administrator', coordinator: 'coordinator', lecturer: 'lecturer', student: 'student' };

function chapterHtml(ctx, ch, i, mySlug, demoSlug) {
  const prev = HANDBOOK[i - 1], next = HANDBOOK[i + 1];
  const table = (rows) => html`<div class="tbl"><table><tr>${rows[0].map((c) => html`<th>${c}</th>`)}</tr>${rows.slice(1).map((r) => html`<tr>${r.map((c, j) => (j ? html`<td>${c}</td>` : html`<td><b>${c}</b></td>`))}</tr>`)}</table></div>`;
  return html`<section class="chapter reveal3d" id="${ch.id}" data-roles="${ch.roles.join(' ')}" data-title="${ch.title}">
    <div class="ch-head">
      <div class="ch-text"><span class="ch-num">Chapter ${i + 1}</span><h2><a href="#${ch.id}" class="anchor" aria-label="Link to this chapter">#</a>${ch.title}</h2>
        <div class="who">${ch.roles.length === 4 ? html`<span class="chip all">Everyone</span>` : ch.roles.map((r) => html`<span class="chip r-${r}">${ROLE_NAMES[r]}</span>`)}</div>
        <p class="lead">${ch.intro || ''}</p></div>
      ${ch.fig && FIGS[ch.fig] ? html`<div class="ch-fig" aria-hidden="true" data-tilt>${FIGS[ch.fig]()}</div>` : ''}
    </div>
    ${(ch.sections || []).map((s) => html`<div class="sub"><h3>${s.h}</h3>${s.p ? html`<p>${s.p}</p>` : ''}${s.list ? html`<ul>${s.list.map((l) => html`<li>${l}</li>`)}</ul>` : ''}${s.table ? table(s.table) : ''}</div>`)}
    ${ch.steps ? html`<ol class="steps3d">${ch.steps.map(([t, h], k) => html`<li class="s3" style="--i:${k}" data-tilt><span class="coin3d"><b>${k + 1}</b></span><div><h4>${t}</h4><p>${h}</p></div></li>`)}</ol>` : ''}
    ${ch.table ? table(ch.table) : ''}
    ${ch.faq ? html`<div class="faq">${ch.faq.map(([q, a]) => html`<details class="qa"><summary>${q}</summary><p>${a}</p></details>`)}</div>` : ''}
    ${ch.glossary ? html`<div class="gloss">${ch.glossary.map(([t, d]) => html`<button type="button" class="flip" aria-label="${t}: ${d}"><span class="fc front"><b>${t}</b><small>tap to turn</small></span><span class="fc back">${d}</span></button>`)}</div>` : ''}
    ${(ch.tips || []).map((t) => html`<div class="callout tip"><b>Tip</b> ${t}</div>`)}
    ${(ch.warn || []).map((t) => html`<div class="callout warnc"><b>Watch out</b> ${t}</div>`)}
    ${ch.where || ch.demo ? html`<div class="where"><span class="k">Go there</span>${(ch.where || []).map((w) => whereLink(ctx, w, mySlug))}${demoButton(ctx, ch.demo, demoSlug)}</div>` : ''}
    <div class="ch-foot"><button type="button" class="btn quiet small done-btn" data-done="${ch.id}">Mark as read</button>
      <span class="pn">${prev ? html`<a href="#${prev.id}">← ${prev.title}</a>` : ''}${next ? html`<a href="#${next.id}">${next.title} →</a>` : html`<a href="#top">Back to top ↑</a>`}</span></div>
  </section>`;
}

function manual(url, role) {
  const all = url.searchParams.get('all') === '1';
  const chapters = all ? HANDBOOK : HANDBOOK.filter((c) => c.roles.includes(role));
  const rowsOf = (c) => [
    ...(c.intro ? [['', 'About', c.intro]] : []),
    ...(c.sections || []).map((s) => ['', s.h, s.p || (s.list || []).join(' · ') || (s.table || []).slice(1).map((r) => r.join(': ')).join(' · ')]),
    ...(c.steps || []).map(([t, h], i) => [i + 1, t, h]),
    ...(c.table ? [['', 'At a glance', c.table.slice(1).map((r) => r.join(': ')).join(' · ')]] : []),
    ...(c.faq || []).map(([q, a]) => ['?', q, a]),
    ...(c.glossary || []).map(([t, d]) => ['', t, d]),
    ...(c.tips || []).map((t) => ['', 'Tip', t]),
    ...(c.warn || []).map((t) => ['!', 'Watch out', t]),
  ];
  // The PDF's built-in font has no arrows or "›": spell them plainly.
  const plain = (v) => (typeof v === 'string' ? v.replace(/ \(from the Yorùbá ẹ̀rí òǹkà, “proof of figures”\)/g, ' (from the Yorùbá for “proof of figures”)').replace(/ › /g, ' > ').replace(/↑ ↓/g, 'up and down').replace(/[→↗]/g, '->').replace(/←/g, '<-') : v);
  const clean = (rows) => rows.map((r) => r.map(plain));
  const quick = all ? Object.keys(GUIDE) : [role];
  return exportResponse(url.searchParams.get('format'), {
    filename: `erionka-guide${all ? '' : `-${role}`}`,
    title: `How to use Erionka${all ? '' : `: ${GUIDE[role].label}`}`,
    subtitle: 'The Erionka handbook. The live, interactive version is at /guide on the site.',
    sheets: [
      ...quick.map((k) => ({ name: `Quick start: ${GUIDE[k].label}`, columns: ['Step', 'Task', 'How'], rows: clean(GUIDE[k].steps.map(([t, h], i) => [i + 1, t, h])) })),
      ...chapters.map((c) => ({ name: `${HANDBOOK.indexOf(c) + 1}. ${c.title}`, columns: ['Step', 'Topic', 'Details'], rows: clean(rowsOf(c)) })),
    ],
  });
}

async function myOnlySlug(ctx) {
  if (!ctx.person) return null;
  try {
    const { results } = await ctx.env.DB.prepare('SELECT DISTINCT a.slug FROM roles r JOIN accounts a ON a.id = r.account_id WHERE r.person_id = ? LIMIT 2').bind(ctx.person.id).all();
    return results.length === 1 ? results[0].slug : null;
  } catch { return null; }
}

export async function guidePage(ctx) {
  const { url, person } = ctx;
  const role = GUIDE[url.searchParams.get('role')] ? url.searchParams.get('role') : 'student';
  if (['pdf', 'xlsx', 'csv'].includes(url.searchParams.get('format'))) return manual(url, role);
  const mySlug = await myOnlySlug(ctx);
  const demoSlug = DEMO_SLUG;
  const g = GUIDE[role];
  const mine = HANDBOOK.filter((c) => c.roles.includes(role));
  return page({ title: 'How to use Erionka', person, head: html`<link rel="stylesheet" href="/guide.css">`, scripts: html`<script src="/guide.js" defer></script>`, body: html`<div class="hb" id="top" data-role="${role}">
    <div class="hb-progress" aria-hidden="true"><i></i></div>
    <section class="hb-hero">
      <div class="hb-intro"><span class="pill">The Erionka handbook · ${HANDBOOK.length} chapters</span>
        <h1>How to use <em>Erionka</em></h1>
        <p class="lead">A complete, illustrated guide for students, lecturers, coordinators and department heads. Spin the wheel and tap a chapter, pick your role for a learning path, or read from the contents.</p>
        <div class="hb-actions"><a class="btn" href="#path">Start your path</a><a class="btn quiet" href="#contents">Contents</a><a class="btn quiet ex-pdf" href="?role=${role}&format=pdf">PDF: ${g.label}</a><a class="btn quiet ex-pdf" href="?all=1&format=pdf">PDF: everyone</a></div></div>
      <div class="wheel" id="wheel" tabindex="0" aria-label="Chapters wheel: drag or use the arrow keys to turn, Enter to open">
        <div class="wheel-ring" id="ring">${HANDBOOK.map((c, i) => html`<a class="wcard" href="#${c.id}" style="--i:${i};--n:${HANDBOOK.length}" data-roles="${c.roles.join(' ')}"><span class="wi">${icon(c.ic)}</span><small>Chapter ${i + 1}</small><b>${c.title}</b></a>`)}</div>
        <p class="wheel-hint">Drag to turn · tap a chapter</p>
      </div>
    </section>

    <section class="path card" id="path">
      <h2>I am a…</h2>
      <div class="seg tabs role-pick" role="tablist">${Object.entries(GUIDE).map(([k, v]) => html`<a role="tab" aria-selected="${String(k === role)}" class="${k === role ? 'on' : ''}" href="?role=${k}#path" data-role="${k}">${v.label}</a>`)}</div>
      <p class="muted small">Your quick start in ${g.steps.length} steps. Each links to the chapter that explains it in full.</p>
      <ol class="steps quick">${g.steps.map(([t, h], i) => html`<li class="step card" data-tilt style="--i:${i}"><span class="coin3d"><b>${i + 1}</b></span><div><h3>${t}</h3><p>${h}</p></div></li>`)}</ol>
      <p class="muted small">Chapters for you: ${mine.map((c, i) => html`${i ? ' · ' : ''}<a href="#${c.id}">${c.title}</a>`)}</p>
    </section>

    <div class="hb-body">
      <aside class="toc" id="contents" aria-label="Contents">
        <div class="toc-in">
          <b class="toc-h">Contents</b>
          <input type="search" id="toc-search" placeholder="Search the handbook…" aria-label="Search the handbook">
          <div class="toc-read"><span id="read-n">0</span> of ${HANDBOOK.length} read<span class="bar"><i id="read-bar"></i></span></div>
          <ol>${HANDBOOK.map((c, i) => html`<li data-roles="${c.roles.join(' ')}" class="${c.roles.includes(role) ? 'for-me' : ''}"><a href="#${c.id}" data-toc="${c.id}"><span class="n">${i + 1}</span>${c.title}<span class="ok" aria-hidden="true">✓</span></a></li>`)}</ol>
          <label class="check small"><input type="checkbox" id="only-mine"> Only chapters for ${g.label.toLowerCase()}</label>
        </div>
      </aside>
      <div class="hb-main">
        <p class="no-hits muted" hidden>No chapter matches that search.</p>
        ${HANDBOOK.map((c, i) => chapterHtml(ctx, c, i, mySlug, demoSlug))}
        <p class="muted small">Still stuck? Ask your department’s administrator, or try everything safely in the <a href="/demo">demo</a>. Erionka is open source: <a href="https://github.com/Alpha2base/erionka">github.com/Alpha2base/erionka</a>.</p>
      </div>
    </div>
    <a class="to-top btn" href="#top" aria-label="Back to top">↑</a>
  </div>` });
}
