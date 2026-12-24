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
    ['Register courses', 'Open Courses while registration is open. Each course shows its type for your programme: C (compulsory), E (elective) or O (optional). Register or drop E and O courses, staying between the fewest and most units for the semester. After registration closes, ask your level adviser.'],
    ['Check in to a class', 'Scan the moving QR code on the lecture screen with your phone camera, or type the 6-character code at /checkin. With no data, a phone you have secured keeps the check-in and sends it when you are back online the same day. Without a secured phone, it must arrive before check-in closes.'],
    ['Take assessments', 'Open Assessments. Quizzes and CAs are answered online (some are timed and hand in automatically). Assignments take a link to your work, usually a Google Drive file.'],
    ['Track your progress', 'My progress shows this semester’s totals, grades and GPA from released results, and your attendance. Below 75% attendance is marked in red.'],
    ['See your transcript and CGPA', 'Transcript lists every semester with its GPA, your CGPA, class of degree so far and any carry-over courses. Download it as Excel, PDF or CSV.'],
    ['Download your records', 'On My progress, Attendance and Assessments, press Excel, PDF or CSV to download your own report.'],
    ['Notifications', 'The bell tile and Notifications in the menu show news for you, such as results released.'],
    ['Change the colours', 'Press the palette button at the top to pick one of seven colour themes.'],
  ] },
  lecturer: { label: 'Teachers', steps: [
    ['Join as a teacher', 'Sign in with Google, open Join, choose Teacher (lecturer) and type the join code. The HOD or an administrator approves you.'],
    ['Approve students', 'Join requests (in the menu and on the dashboard) lists students asking to join. Approve or reject each one.'],
    ['Your courses', 'Courses shows the ones you lead, teach or moderate. Each course page has the class list, materials, assessments and attendance.'],
    ['Take attendance', 'On a course page, on the Attendance tab, choose QR code (shown on the projector), Typed code (students type it) or Register by hand. Set how many minutes it stays open.'],
    ['Correct a register', 'Open any class register to tick or untick students, or mark everyone present. Every change is recorded with your name.'],
    ['Share materials', 'Add links, Google Drive files and embedded videos, slides or forms to the course page.'],
    ['Set assessments', 'Assessments > New: choose quiz, CA, assignment or exam. Add questions (multiple choice, checkboxes, short answer, number, scale, paragraph) with answers for automatic marking, then publish.'],
    ['Mark, moderate and release', 'Open Marks to enter marks, paste them (student ID, mark per line) or upload an Excel or CSV file. Then Send for moderation: exams go to the HOD, other work to another tutor on the course. Once approved, release results.'],
    ['New in class', 'Students not on your course can still check in by scanning. They appear under New in class (and in Notifications): confirm them as students, keep them pending, or remove them.'],
    ['How you are reached', 'On My page choose In the app only, Email or WhatsApp. Notices always wait in the app; with email or WhatsApp, colleagues also get a one-tap button to reach you there, sent from their own phone or computer, so it costs nothing.'],
    ['Analyse and export', 'Reports has Overview, Students, Attendance and Assessments tabs with filters. Every tab, mark sheet, register and class list downloads as Excel, PDF or CSV.'],
  ] },
  coordinator: { label: 'Coordinators and exam officers', steps: [
    ['What you see', 'Course coordinators and exam officers see every course’s assessments, registers and reports, without managing people.'],
    ['Semester dates', 'Semester dates: set lecture, exam and results dates. They drive the calendar and the semester progress bar.'],
    ['Watch progress', 'The Assessments tab in Reports shows what is handed in, waiting to be marked, waiting for moderation and released, for every course.'],
    ['Transcripts and CGPA', 'Transcripts lists every student’s CGPA, class of degree and carry-overs, with filters by level. Open a student for the full transcript, or download the list.'],
    ['Find students at risk', 'Reports > Students, tick At risk only: below 75% attendance or under 40% total. Download the list for the exam board.'],
    ['Export for meetings', 'Every report downloads as Excel (one sheet per table), PDF (ready to print or send) or CSV.'],
  ] },
  admin: { label: 'HODs and administrators', steps: [
    ['Open the account', 'Open an account for your department (free up to 50 students). You become its administrator; tick the box if you are the HOD.'],
    ['Share the join code', 'People shows the join code. Staff and students enter it at /join and choose student, teacher, HOD or administrator.'],
    ['Approve people', 'You approve lecturers; only an administrator approves a new HOD or administrator. Lecturers approve students. You can also add staff directly by email.'],
    ['Settings', 'Settings: choose your country (it sets the time zone for every date and time) and write your department’s privacy notice.'],
    ['Set the semester', 'Semester dates first, with the course registration window and the fewest and most units (15 to 24 by default). Then courses: code, title, units, level (typed, 100 to 1000), type C/E/O (and a different type for some programmes if needed), module leader, lecturers and moderators.'],
    ['Import in bulk', 'Import: download the template, fill it in Excel, upload it and press Check only. Fix any rows listed, then Import. Works for students and courses; marks are uploaded on each mark sheet.'],
    ['Build the timetable', 'Timetable: course, lecturer, day or date, time, venue and seats in one form. Clashes of venue, lecturer or level are refused unless you choose to save anyway.'],
    ['Moderate exams', 'As HOD, exams are sent to you for moderation. Approve them, or ask for changes with a comment, before results can be released.'],
    ['Run the department', 'The dashboard shows students, clashes, join requests, work to moderate and semester dates. Reports covers the whole department; Transcripts shows CGPA for every student.'],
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
      { h: 'Tiles everyone sees', list: ['How to use: this handbook, opened at your role.', 'Today: your classes today and the next one.', 'Calendar: events in the next 7 days.', 'Notifications: how many are unread.'] },
      { h: 'Student tiles', list: ['Attendance: your rate; it turns green when a check-in is open now, red below 75%.', 'Assessments: how many are due in 7 days.', 'My progress: results released to you.', 'My courses: how many you registered.'] },
      { h: 'Staff tiles', list: ['Courses (or My courses).', 'To mark: work handed in but not yet marked.', 'Analytics: grades, attendance, students at risk.', 'Take attendance (lecturers).', 'Student requests waiting for you (lecturers).', 'To moderate: assessments waiting for you to moderate.', 'New in class: students who joined your course by scanning.', 'Settings (HOD and administrators).'] },
      { h: 'The menu', p: 'The side menu (top on a phone) has tabs that open when pressed. Staff: Teaching (Calendar, Timetable, Courses, Assessments), Students (People or Join requests, New in class, Phones, Import), Records (Reports, Transcripts) and Department (Staff, Semester dates, Settings). Students: Learning and My record (Attendance, My progress, Transcript). You see only what your role allows. Every page has Back and Home buttons, and the semester bar shows “Week 6 of 13”.' },
      { h: 'Times and dates', p: 'Every date and time is shown in your department’s time zone, set from its country in Settings. A class at 10:00 in Lagos shows as 10:00 to everyone in that department, wherever their phone is.' },
    ],
    where: [['Dashboard', 'a:'], ['My page', '/me']], demo: ['student', ''] },

  { id: 'semester', title: 'Semester dates and the calendar', ic: 'calendar', roles: ALL, fig: 'calendar',
    intro: 'Semester dates drive everything with a date: the calendar, the weekly classes, the semester progress bar and attendance.',
    steps: [
      ['Add a semester (HOD, administrator, exam officer, coordinator)', 'Semester dates › type the session (2026/2027) and semester (First semester), then lectures start and end, exams start and end, and results due. Save semester.'],
      ['Set course registration', 'In the same form, under Course registration: the date registration opens and closes (both optional), and the fewest and most units a student may register (15 and 24 unless you change them). Registration must close by the end of lectures.'],
      ['Open the calendar', 'Calendar opens on Month. The buttons at the top switch to Week, Day, Timetable (days down the side, hours from 6:00 a.m. to 8:00 p.m. across), Agenda (the next two weeks as a list), Rooms (what is in each room each day) and Semester (every week at a glance). Weekly classes are filled in across the lecture period, with one-off classes, semester dates and events.'],
      ['Filter by level', 'Pick a level to see only that level’s classes.'],
      ['Add an event', 'Add an event › title, start and optional end date, and who sees it: everyone, staff only, one level, or one course. Lecturers can add events for their own course.'],
      ['Mark holidays and closures', 'HODs and administrators tick “Holiday or closure”: classes and attendance counting pause on those days.'],
    ],
    tips: ['The colour key: semester dates, events, course events, and holidays and closures each have their own colour.', 'The Semester dates table shows each semester’s registration window and units, for example “15–24”.'],
    where: [['Calendar', 'a:/calendar'], ['Semester dates', 'a:/semester']], demo: ['hod', '/calendar'] },

  { id: 'courses', title: 'Courses and registration', ic: 'book', roles: ALL, fig: 'cards',
    intro: 'A course has a code, title, units, level and type, and a teaching team.',
    sections: [
      { h: 'Course types', table: [['Type', 'Meaning'], ['C', 'Compulsory: students are on it and cannot drop it.'], ['E', 'Elective: chosen from a list.'], ['O', 'Optional.']] },
      { h: 'Different types for different programmes', p: 'A course can be compulsory for one programme and elective for another. Give the course its usual type, then list the exceptions, one per line or separated by semicolons, such as “B.Sc. Mathematics: E; B.Sc. Physics: O”. Each student sees the type for their own programme, set on People or by import.' },
      { h: 'Registration rules', list: ['Students register and drop only while registration is open (the dates on Semester dates).', 'They cannot go above the most units for the semester; below the fewest they see a warning until they add more.', 'A course that is compulsory for their programme cannot be dropped.', 'After registration closes, the level adviser for that level, the course coordinator, the HOD or an administrator adds or removes a student by student ID on the course page. This is recorded with their name.'] },
      { h: 'Teaching team', p: 'Each course has a module leader, other lecturers, and moderators. Leaders and lecturers teach and mark; moderators see everything and comment.' },
    ],
    steps: [
      ['Add a course (HOD, administrator)', 'Courses › Add a course: code, title, units, level (typed, 100 to 1000), type C/E/O, module leader (or assign later), other lecturers and moderators.'],
      ['Change the team', 'Open the course and use Save team.'],
      ['Register as a student', 'Courses shows whether registration is open and how many units you have against the fewest and most allowed. Press Register on E and O courses, or Deregister to drop them.'],
      ['Late registration (level advisers and above)', 'Open the course › Add or remove a student (late registration) › type their student ID (Matric number) › Register or Remove. You are told if this takes them above the most units.'],
      ['Open a course page', 'It holds the class list, materials, assessments, Take attendance and each student’s attendance.'],
    ],
    warn: ['Students cannot change their courses once registration closes. Set the closing date with time for late changes.'],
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
    intro: 'On a course page, on the Attendance tab, choose how students check in and how long it stays open (5 to 60 minutes; 15 by default).',
    sections: [
      { h: 'The four ways', table: [['Way', 'How it works', 'Best for'],
        ['Changing QR code', 'A round code on the projector changes every 10 seconds, with a countdown ring and a live count of arrivals. Students who secured their phone unlock it, and show as “verified”.', 'The normal way'],
        ['Type a code', 'A 6-character code on screen; students type it at the check-in page. A code can be sent to a friend, so keep it for small classes.', 'Small classes, or no projector'],
        ['Fixed QR code', 'The same code until check-in closes. A photo of it works for anyone it is sent to.', 'Small rooms, slow phones'],
        ['Mark by hand', 'Tick names on a register, for a date and time you choose.', 'No phones or no internet in the hall']] },
    ],
    steps: [
      ['Allow typed codes', 'Codes are off beside the QR until you allow them. Tick “Also allow a typed code in this class”, or open “Typed codes for this course” to allow them for 1 to 30 days, or always while the class is small.'],
      ['Start', 'Course › Attendance › choose the way › Start. For QR, put the page on the projector.'],
      ['Approve new phones', 'A student on a new phone who has not secured one shows up under “Phones to approve”. Approving it replaces their old phone.'],
      ['Change a secured phone', 'Menu › Phones lists the students on your courses. Approve a request (the new phone works after 7 days), or write a reason to remove the old phone now. Your name is recorded.'],
      ['Close check-in', 'Press Close check-in, or let the time run out.'],
      ['Spot check', 'Press Spot check on the projector page or the register. Erionka picks 3 to 20 names at random from those who checked in by phone. Call each name, then press Here or Not here. Not here removes the check-in, tells the student and stops them checking in to that class again. You can change an answer.'],
      ['Correct the register', 'Open the class register: press Mark everyone present, or tick the names of those who are here, then Save register. Every change records who made it.'],
    ],
    warn: ['Unticking a student removes their check-in, even a scanned one.', 'One phone cannot check in two students; a shared phone is refused.'],
    where: [['Courses', 'a:/courses?show=teach']], demo: ['lecturer', '/courses?show=teach'] },

  { id: 'checkin', title: 'Checking in to a class (students)', ic: 'check', roles: ['student'], fig: 'phone',
    intro: 'Point your phone camera at the moving QR code on the lecture screen, then unlock your phone. That is all, after the first time.',
    steps: [
      ['First scan', 'Sign in with your Gmail account. If you are new to the department, give your student ID (matric number) and level once. This phone is now remembered.'],
      ['Secure your phone, once', 'Press Secure this phone (also on My page › Your check-in phone) and use your fingerprint, face or PIN. You can secure one phone.'],
      ['Every scan after', 'Scan, then unlock. You see a green tick with the course name.'],
      ['New phone?', 'On your old or new phone, open My page › Your check-in phone › I have a new phone, and say why. A lecturer of one of your courses, or your department, decides; the new phone works 7 days after approval. If your phone was lost or stolen, see your lecturer: they can waive the wait. If you had not secured a phone, your lecturer approves the new one on the projector.'],
      ['No camera?', 'If your lecturer allows it, open the check-in page and type the 6-character code from the screen. Otherwise your lecturer marks you by hand.'],
      ['No data?', 'Scan anyway and unlock: the phone keeps the check-in and sends it when you are back online the same day. This works once you have secured your phone and opened Erionka on it before.'],
    ],
    tips: ['Not registered for the course yet? You can still scan in. Your lecturer is told and confirms you as a student of the course, or sorts it out with you.'],
    warn: ['Your fingerprint and face stay on your phone. Erionka never receives them.', 'Below 75% attendance usually means you cannot sit the exam, and shows in red.'],
    where: [['Check in with a code', '/checkin'], ['My attendance', 'a:/attendance']], demo: ['student', '/attendance'] },

  { id: 'joiners', title: 'New in class: students who joined by scanning', ic: 'people', roles: ['lecturer', 'admin'], fig: 'qr',
    intro: 'A student who is not on your course can still check in by scanning the class QR code. Their attendance counts, and you are told so you can decide.',
    steps: [
      ['You are told', 'A notification says who joined which course, and the New in class tile shows how many are waiting.'],
      ['Review them', 'Open New in class. Each student shows the course and when they joined.'],
      ['Decide', 'Tick the students, then Confirm as students (they stay on the course), Keep pending (decide later), or Remove from course.'],
    ],
    warn: ['If the department has reached its student limit, a new student cannot join by scanning; their request waits on Join requests instead.'],
    where: [['New in class', 'a:/joiners']], demo: ['lecturer', '/joiners'] },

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
      ['Or import a file', 'Under Import marks, upload an Excel (.xlsx) or CSV file with Matric (student ID) and Mark columns, or paste the rows (student ID, mark per line).'],
      ['Send for moderation', 'Press Send for moderation. Exams go to the HOD; quizzes, CAs and assignments go to another tutor on the course. See the next chapter.'],
      ['Release results', 'Once moderation is approved, release results. Students see their marks only after that.'],
    ],
    table: [['Grade', 'Total'], ['A', '70 and above'], ['B', '60–69'], ['C', '50–59'], ['D', '45–49'], ['E', '40–44'], ['F', 'below 40']],
    tips: ['Students’ totals, grades and GPA (out of 5.00) on My progress use released results only, so they can change until all results are out.'],
    warn: ['Changing marks after moderation sends the assessment back to “Not sent for moderation”: send it again before releasing.'],
    where: [['Assessments', 'a:/assessments']], demo: ['lecturer', '/assessments'] },

  { id: 'moderation', title: 'Moderation before results are released', ic: 'shield', roles: STAFF, fig: 'papers',
    intro: 'A second pair of eyes checks every assessment before students see results. Results cannot be released until moderation is approved.',
    sections: [
      { h: 'Who moderates', table: [['Assessment', 'Moderated by'], ['Exam', 'The Head of Department (an administrator if there is no HOD).'], ['Quiz, CA, assignment', 'Another tutor on the course team: the module leader or another lecturer.']] },
      { h: 'Where it stands', table: [['Status', 'Meaning'], ['Not sent for moderation', 'Marking in progress.'], ['Waiting for moderation', 'Sent; the moderator is told.'], ['Moderated and approved', 'Results can be released.'], ['Moderator asked for changes', 'Read the comment, fix it, and send again.']] },
    ],
    steps: [
      ['Send it', 'On the assessment, press Send for moderation. The moderators are notified in the app, and you get WhatsApp or email links to remind them.'],
      ['Moderate', 'Moderators see it on the To moderate tile. Open it, check the questions and marks, then Approve, or Ask for changes with a comment.'],
      ['Release', 'After approval, the lecturer releases results.'],
    ],
    tips: ['The Assessments list shows each one’s moderation status.'],
    where: [['Assessments', 'a:/assessments']], demo: ['hod', '/assessments/9507'] },

  { id: 'progress', title: 'My progress and attendance (students)', ic: 'chart', roles: ['student'], fig: 'bars',
    intro: 'My progress brings your results together; Attendance shows every class.',
    steps: [
      ['My progress', 'Opens on your own dashboard: GPA, CGPA, totals, marks, attendance, a 3D view and a chart builder. It shows only your figures and released results. Press a bar to filter the other charts.'],
      ['Marks and feedback', 'The second tab lists each released mark with its feedback, and your total, grade and attendance in every course.'],
      ['Export', 'Press Export to save a chart, a page or everything as PNG, JPEG, PDF, Excel or CSV.'],
      ['Attendance', 'Your rate by course and your recent classes. Below 75% is in red.'],
      ['Download', 'Press Excel, PDF or CSV to keep your own copy.'],
    ],
    where: [['My progress', 'a:/reports'], ['Attendance', 'a:/attendance']], demo: ['student', '/reports'] },

  { id: 'transcript', title: 'CGPA and transcripts', ic: 'book', roles: ALL, fig: 'bars',
    intro: 'The transcript brings every semester together: each course with its grade, the GPA for each semester and the CGPA across all of them.',
    sections: [
      { h: 'How it is worked out', list: ['A course counts once its exam results are released. Until then it shows “in progress”.', 'Points = units × grade point (A 5, B 4, C 3, D 2, E 1, F 0).', 'GPA = total points ÷ units graded in the semester. CGPA = total points ÷ units graded in all semesters.', 'A carry-over is a course failed (F) and not yet passed in a later semester.'] },
      { h: 'Class of degree', table: [['Class', 'CGPA'], ['First Class', '4.50 and above'], ['Second Class Upper', '3.50–4.49'], ['Second Class Lower', '2.40–3.49'], ['Third Class', '1.50–2.39'], ['Pass', '1.00–1.49']] },
    ],
    steps: [
      ['Students', 'Open Transcript: your CGPA, class so far, units earned, carry-overs, and every semester.'],
      ['Staff', 'HODs, administrators, exam officers, coordinators and level advisers open Transcripts: every student’s CGPA, class and carry-overs. Filter by level or search, then open a student.'],
      ['Download', 'Press Excel, PDF or CSV.'],
    ],
    warn: ['Erionka’s transcript is unofficial. The final record needs Senate approval.'],
    where: [['Transcript', 'a:/transcript']], demo: ['student', '/transcript'] },

  { id: 'reports', title: 'Reports and analytics (staff)', ic: 'chart', roles: STAFF, fig: 'bars',
    intro: 'Reports covers your courses (lecturers) or the whole department (HOD, administrator, coordinators). It opens on an interactive dashboard; the lists beside it hold every row.',
    sections: [
      { h: 'The dashboard', table: [['Page', 'What it shows'],
        ['Summary', 'Grades, averages, turnout by week, attendance against results, who needs help, and what the figures say in plain words.'],
        ['Results', 'Pass rates, the spread of totals, grades in each course, and courses compared.'],
        ['Attendance', 'By course, day, week and start time, and how students checked in.'],
        ['Assessments', 'Average marks, work handed in, and work waiting to be marked.'],
        ['3D view', 'Charts you can turn by dragging and zoom by scrolling.'],
        ['Build a chart', 'Choose what to show, for each what, split by what, and the kind of chart.']] },
      { h: 'Ask a question', p: 'Press a bar, slice or cell and every other chart follows. Hold Ctrl (Cmd on a Mac) to choose more than one. Or use the filter lists. Press a dot to see the student. Each chart can be shown another way, or as a table, from its own list.' },
      { h: 'Export', p: 'Press Export for the whole page, every page, or charts you tick; or the arrow on one chart. Save as PNG, JPEG, PDF, Excel or CSV, in your own colours, white for print, or dark for slides. Filters apply to the file. Student names are left out of Excel and CSV unless you tick the box.' },
      { h: 'Saved views', p: 'Save a page with its filters under a name, or copy a link to it. Saved views stay on that device. The link works only for people who may see the same reports.' },
      { h: 'The lists', p: 'Student list, Attendance lists and Assessment lists show every row, with filters and a search box. Tick “At risk only” for students below 75% attendance or under 40% total.' },
    ],
    where: [['Reports', 'a:/reports']], demo: ['hod', '/reports'] },

  { id: 'exports', title: 'Downloading: Excel, PDF and CSV', ic: 'check', roles: ALL, fig: 'files',
    intro: 'Every report tab, mark sheet, class register, class list and a student’s own records download in three formats.',
    table: [['Format', 'Use it for'], ['Excel (.xlsx)', 'Working with the numbers: one sheet per table.'], ['PDF', 'Printing, sending or exam-board papers.'], ['CSV', 'Other systems and spreadsheets.']],
    tips: ['Look for the Excel · PDF · CSV buttons above a table. This handbook downloads as a PDF manual too (top of this page).'],
    where: [['PDF manual (everyone)', '/guide?all=1&format=pdf']] },

  { id: 'import', title: 'Importing from Excel or CSV', ic: 'check', roles: ['admin', 'lecturer'], fig: 'files',
    intro: 'Add many students or courses at once from a spreadsheet, and upload marks from a file.',
    sections: [
      { h: 'What you can import', table: [['What', 'Columns', 'Who'],
        ['Students', 'Matric (student ID), Name, Email (their Gmail), Level, Programme (optional)', 'HOD, administrator'],
        ['Courses', 'Code, Title, Units, Level, Type (C/E/O), Leader (their email), Programmes (optional)', 'HOD, administrator'],
        ['Marks', 'Matric, Mark', 'The course’s lecturers, on each mark sheet']] },
    ],
    steps: [
      ['Get the template', 'Import › Template: Excel or CSV. Keep the headings row; extra columns are ignored.'],
      ['Fill it in', 'One row per student or course. Excel (.xlsx) and CSV both work, or copy the rows and paste them in the box.'],
      ['Check first', 'Upload and press Check only. Nothing is saved; any problem rows are listed by line number with the reason.'],
      ['Import', 'Fix the problems, then press Import. Rows already there (same email or course code) are updated, not doubled.'],
    ],
    tips: ['Courses are added to the current semester. A course leader must already be staff in the department.'],
    warn: ['Up to 2,000 rows and 5 MB per file. Unverified departments are still limited to 50 students.'],
    where: [['Import', 'a:/import']], demo: ['hod', '/import'] },

  { id: 'people', title: 'Managing people and roles', ic: 'people', roles: ['admin', 'lecturer'], fig: 'stairs',
    intro: 'People (Join requests for lecturers) is where the department’s members are kept in order.',
    steps: [
      ['Approve or reject', 'Waiting for approval lists every request with the role asked for.'],
      ['Add staff directly', 'Add staff: their Google email, optional phone, and role: lecturer, level adviser (with a level), exam officer, course coordinator, HOD or account administrator.'],
      ['Remove roles', 'When someone leaves, press Remove next to their role.'],
      ['Students', 'The list of students with student ID, level and programme.'],
      ['Set programmes', 'Type a programme and a list of student IDs to set it for all of them at once. The programme decides which courses are compulsory for each student.'],
      ['Staff directory', 'Staff lists every staff member; contact details are visible to staff only.'],
    ],
    tips: ['Approvals, role changes, register corrections and marks all record who made them.'],
    where: [['People', 'a:/people'], ['Staff', 'a:/staff']], demo: ['admin', '/people'] },

  { id: 'notifications', title: 'Notifications and how you are told', ic: 'bell', roles: ALL, fig: 'phone',
    intro: 'Erionka tells you when something needs you: work to moderate, students new in class, join requests and more.',
    steps: [
      ['See them', 'The bell tile on the dashboard shows how many are unread. Notifications in the menu lists them; tap one to go straight there, or Mark all as read.'],
      ['Choose how you are reached (staff)', 'My page: In the app only, Email and in the app, or WhatsApp and in the app. With email or WhatsApp, colleagues who need you get a one-tap button to email or message you. For WhatsApp, add your number with the country code (for example +234 803 123 4567).'],
      ['Reaching colleagues', 'Where Erionka asks someone to act (for example a moderator), it gives you a ready-made WhatsApp or email message to send. It opens on your own phone or computer, so it costs nothing.'],
    ],
    tips: ['Erionka does not send text messages or bulk email itself; that is why there are no messaging charges.'],
    where: [['Notifications', 'a:/notifications'], ['My page', '/me']], demo: ['lecturer', '/notifications'] },

  { id: 'settings', title: 'Department settings: time zone and privacy notice', ic: 'gear', roles: ['admin'], fig: 'calendar',
    intro: 'HODs and administrators set how the department works on Erionka.',
    steps: [
      ['Country and time zone', 'Settings › choose the country. The time zone follows it (you can pick another one). Every date and time, from class times to assessment deadlines, uses it.'],
      ['Privacy notice', 'Write your department’s own privacy notice: what you keep and why. It is shown publicly at /privacy/ followed by your account’s address, next to Erionka’s own notice.'],
      ['Save your department’s backup', 'Department › Backup › Download zip. It holds lists of students, attendance and marks that open in Excel, and a full copy. When Erionka asks for it, your other pages wait until it is saved; running a class still works.'],
      ['Clear old registers', 'On the same page, after saving. Deletes the attendance of finished semesters from Erionka to free space, a little every hour. Marks and transcripts stay. Check your zip file first.'],
      ['Whole-site backup and usage (platform owner only)', 'Owner console › Usage shows how much of the free plan is used, notices, and which departments have saved. Owner console › Backup: download the whole site as one zip file, or upload one to put missing records back. Uploading never deletes anything.'],
    ],
    warn: ['Change the time zone before setting deadlines: times typed earlier keep their moment in time, so they will show differently.'],
    where: [['Settings', 'a:/settings'], ['Privacy notice', '/privacy']], demo: ['hod', '/settings'] },

  { id: 'themes', title: 'Colours and personal settings', ic: 'user', roles: ALL, fig: 'swatches',
    intro: 'Make Erionka yours.',
    steps: [
      ['Pick a colour theme', 'Press the palette button at the top: Indigo, Ocean, Forest, Sunset, Royal, Crimson or Graphite. Dark mode follows your phone.'],
      ['Phone and WhatsApp', 'Add or change your phone number, WhatsApp number and how you are told on My page.'],
    ],
    tips: ['Moving backgrounds switch off on low-power phones, in data-saver mode, and when your phone asks for reduced motion.'],
    where: [['Colour theme', '/theme'], ['My page', '/me']] },

  { id: 'demo', title: 'Practising in the demo', ic: 'flag', roles: ALL, fig: 'orbit',
    intro: 'A made-up Computer Science department, with 40 students at 300 level, six courses, a timetable with one clash on purpose, attendance, quizzes and marks, a past semester with released results (so transcripts and CGPA have numbers), a quiz waiting for moderation and two students new in class.',
    steps: [
      ['Open the demo', 'Choose who to be: HOD, administrator, course coordinator, lecturer, student, or a brand-new student with no department.'],
      ['Try it all', 'Every “Try it in the demo” button in this handbook signs you in as the right person and opens the right page.'],
    ],
    warn: ['Never type real student data in the demo.'],
    where: [['Demo', '/demo']] },

  { id: 'faq', title: 'Troubleshooting', ic: 'alert', roles: ALL, fig: null,
    faq: [
      ['“No account has that join code.”', 'Check the code with your department; letters are not case sensitive, and there is no 0/O or 1/I/L confusion in codes.'],
      ['My request has not been approved', 'Students are approved by a lecturer or the department; lecturers by the HOD or an administrator. Ask them to open People or Join requests.'],
      ['“See your lecturer” after scanning', 'You are on a new phone. Your lecturer approves it on the projector; then scan again.'],
      ['“Typed codes are off for this class.”', 'Scan the QR code instead, or ask your lecturer to allow codes or mark you by hand.'],
      ['“Your phone was not unlocked.”', 'Try again and finish the fingerprint, face or PIN step. If the phone has no screen lock, set one in its settings first.'],
      ['“That code is not open.”', 'The check-in has closed or the code was mistyped. Ask your lecturer.'],
      ['I scanned into a course I am not registered for', 'That is allowed: your attendance counts, and your lecturer confirms you on the course or contacts you.'],
      ['“Course registration closed on …”', 'Only your level adviser, the course coordinator or the HOD can change your courses now. Ask them.'],
      ['“… the most allowed this semester is 24.”', 'You have reached the most units. Drop a course first, or ask your level adviser.'],
      ['“… is compulsory for B.Sc. …, so it cannot be dropped.”', 'The course is compulsory for your programme even if it is elective for others. Check that People shows your right programme.'],
      ['I cannot release results', 'Results are released only after moderation is approved. Send for moderation, or check the moderator’s comments.'],
      ['My import shows problem rows', 'Each row lists the reason (for example a wrong email or a student ID already used). Fix them in the file and check again; the good rows can be imported anyway.'],
      ['Times look an hour or more out', 'The department’s country or time zone is wrong. The HOD or an administrator changes it in Settings.'],
      ['“Your phone clock is ahead.”', 'Set your phone’s time to automatic, then try again.'],
      ['My offline check-in was refused', 'Check-ins from a secured phone must be sent within a day of the class. Any other must arrive before check-in closes. Ask your lecturer to mark you by hand.'],
      ['I cannot see my marks', 'Marks show once the lecturer releases results.'],
      ['The QR code will not scan', 'Move closer or hold steady for a moment: the code usually changes every 10 seconds. If your lecturer shows a typed code, type it at the check-in page.'],
      ['The timetable refused my class', 'It clashes with the venue, lecturer or level, or the room is too small. Change it, or tick “Save anyway if it clashes”.'],
    ] },

  { id: 'glossary', title: 'Glossary', ic: 'book', roles: ALL, fig: null,
    glossary: [
      ['Account', 'A university, faculty or department on Erionka, with its own records.'],
      ['Join code', 'The short code that lets people ask to join an account.'],
      ['Student ID', 'A student’s registration number, called the student ID in many universities.'],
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
      ['Moderation', 'A check of an assessment by the HOD (exams) or another tutor before results are released.'],
      ['Registration window', 'The dates when students may register and drop courses.'],
      ['Units', 'Credit units of a course; a semester has a fewest and most.'],
      ['Programme', 'A student’s degree, such as B.Sc. Computer Science; it can change a course’s type.'],
      ['GPA', 'Grade point average for one semester, out of 5.00.'],
      ['CGPA', 'Cumulative GPA across all semesters.'],
      ['Carry-over', 'A failed course not yet passed in a later semester.'],
      ['Transcript', 'Every course and grade across semesters, with the CGPA.'],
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

// The demo chapter shows only to people who can open the demo.
export const handbookFor = (ctx) => (ctx.demo ? HANDBOOK : HANDBOOK.filter((c) => c.id !== 'demo'));

function demoButton(ctx, demo, slug) {
  if (!demo || !ctx.demo) return '';
  const [as, p] = demo;
  return html`<form class="inline try" method="post" action="/auth/demo"><input type="hidden" name="as" value="${as}"><input type="hidden" name="next" value="/a/${slug}${p}"><button class="small try-btn" title="Signs you in as the demo ${ROLE_LABEL[as] || as}">▶ Try it in the demo</button></form>`;
}
const ROLE_LABEL = { hod: 'HOD', admin: 'administrator', coordinator: 'coordinator', lecturer: 'lecturer', student: 'student' };

function chapterHtml(ctx, book, ch, i, mySlug, demoSlug) {
  const prev = book[i - 1], next = book[i + 1];
  const table = (rows) => html`<div class="tbl"><table><tr>${rows[0].map((c) => html`<th>${c}</th>`)}</tr>${rows.slice(1).map((r) => html`<tr>${r.map((c, j) => (j ? html`<td>${c}</td>` : html`<td><b>${c}</b></td>`))}</tr>`)}</table></div>`;
  return html`<section class="chapter reveal3d" id="${ch.id}" data-roles="${ch.roles.join(' ')}" data-title="${ch.title}">
    <div class="ch-head">
      <div class="ch-text"><span class="ch-num">Chapter ${i + 1}</span><h2><a href="#${ch.id}" class="anchor" aria-label="Link to this chapter">#</a>${ch.title}</h2>
        <div class="who">${ch.roles.length === 4 ? html`<span class="chip all">Everyone</span>` : ch.roles.map((r) => html`<span class="chip r-${r}">${ROLE_NAMES[r]}</span>`)}</div>
        <p class="lead">${ch.intro || ''}</p></div>
      ${ch.fig && FIGS[ch.fig] ? html`<div class="ch-fig" aria-hidden="true" data-tilt>${FIGS[ch.fig]()}</div>` : ''}
    </div>
    ${(ch.sections || []).map((s) => html`<div class="sub"><h3>${s.h}</h3>${s.p ? html`<p>${s.p}</p>` : ''}${s.list ? html`<ul>${s.list.map((l) => html`<li>${l}</li>`)}</ul>` : ''}${s.table ? table(s.table) : ''}</div>`)}
    ${ch.steps ? html`<ol class="steps3d">${ch.steps.map(([t, h], k) => html`<li class="s3" style="--i:${k}" data-tilt><span class="coin3d"><b>${k + 1}</b></span><div><h3>${t}</h3><p>${h}</p></div></li>`)}</ol>` : ''}
    ${ch.table ? table(ch.table) : ''}
    ${ch.faq ? html`<div class="faq">${ch.faq.map(([q, a]) => html`<details class="qa"><summary>${q}</summary><p>${a}</p></details>`)}</div>` : ''}
    ${ch.glossary ? html`<div class="gloss">${ch.glossary.map(([t, d]) => html`<button type="button" class="flip"><span class="fc front"><b>${t}</b><small>tap to turn</small></span><span class="fc back">${d}</span></button>`)}</div>` : ''}
    ${(ch.tips || []).map((t) => html`<div class="callout tip"><b>Tip</b> ${t}</div>`)}
    ${(ch.warn || []).map((t) => html`<div class="callout warnc"><b>Watch out</b> ${t}</div>`)}
    ${ch.where || ch.demo ? html`<div class="where"><span class="k">Go there</span>${(ch.where || []).map((w) => whereLink(ctx, w, mySlug))}${demoButton(ctx, ch.demo, demoSlug)}</div>` : ''}
    <div class="ch-foot"><button type="button" class="btn quiet small done-btn" data-done="${ch.id}">Mark as read</button>
      <span class="pn">${prev ? html`<a href="#${prev.id}">← ${prev.title}</a>` : ''}${next ? html`<a href="#${next.id}">${next.title} →</a>` : html`<a href="#top">Back to top ↑</a>`}</span></div>
  </section>`;
}

function manual(url, role, book) {
  const all = url.searchParams.get('all') === '1';
  const chapters = all ? book : book.filter((c) => c.roles.includes(role));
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
      ...chapters.map((c) => ({ name: `${book.indexOf(c) + 1}. ${c.title}`, columns: ['Step', 'Topic', 'Details'], rows: clean(rowsOf(c)) })),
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
  if (['pdf', 'xlsx', 'csv'].includes(url.searchParams.get('format'))) return manual(url, role, handbookFor(ctx));
  const mySlug = await myOnlySlug(ctx);
  const demoSlug = DEMO_SLUG;
  const book = handbookFor(ctx);
  const g = GUIDE[role];
  const mine = book.filter((c) => c.roles.includes(role));
  return page({ title: 'How to use Erionka', description: 'The illustrated Erionka handbook for students, lecturers, coordinators and heads of department, with a PDF manual.', person, head: html`<link rel="stylesheet" href="/guide.css">`, scripts: html`<script src="/guide.js" defer></script>`, body: html`<div class="hb" id="top" data-role="${role}">
    <div class="hb-progress" aria-hidden="true"><i></i></div>
    <section class="hb-hero">
      <div class="hb-intro"><span class="pill">The Erionka handbook · ${book.length} chapters</span>
        <h1>How to use <em>Erionka</em></h1>
        <p class="lead">A complete, illustrated guide for students, lecturers, coordinators and department heads. Spin the wheel and tap a chapter, pick your role for a learning path, or read from the contents.</p>
        <div class="hb-actions"><a class="btn" href="#path">Start your path</a><a class="btn quiet" href="#contents">Contents</a><a class="btn quiet ex-pdf" href="?role=${role}&format=pdf">PDF: ${g.label}</a><a class="btn quiet ex-pdf" href="?all=1&format=pdf">PDF: everyone</a></div></div>
      <div class="wheel" id="wheel" tabindex="0" aria-label="Chapters wheel: drag or use the arrow keys to turn, Enter to open">
        <div class="wheel-ring" id="ring">${book.map((c, i) => html`<a class="wcard" href="#${c.id}" style="--i:${i};--n:${book.length}" data-roles="${c.roles.join(' ')}"><span class="wi">${icon(c.ic)}</span><small>Chapter ${i + 1}</small><b>${c.title}</b></a>`)}</div>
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
          <div class="toc-read"><span id="read-n">0</span> of ${book.length} read<span class="bar"><i id="read-bar"></i></span></div>
          <ol>${book.map((c, i) => html`<li data-roles="${c.roles.join(' ')}" class="${c.roles.includes(role) ? 'for-me' : ''}"><a href="#${c.id}" data-toc="${c.id}"><span class="n">${i + 1}</span>${c.title}<span class="ok" aria-hidden="true">✓</span></a></li>`)}</ol>
          <label class="check small"><input type="checkbox" id="only-mine"> Only chapters for ${g.label.toLowerCase()}</label>
        </div>
      </aside>
      <div class="hb-main">
        <p class="no-hits muted" hidden>No chapter matches that search.</p>
        ${book.map((c, i) => chapterHtml(ctx, book, c, i, mySlug, demoSlug))}
        <p class="muted small">Still stuck? Ask your department’s administrator${ctx.demo ? html`, or try everything safely in the <a href="/demo">demo</a>` : ''}.</p>
      </div>
    </div>
    <a class="to-top btn" href="#top" aria-label="Back to top">↑</a>
  </div>` });
}
