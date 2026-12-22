// The draft platform privacy policy offered in the owner console. It is not shown to the public until the owner
// publishes it. It describes what the code does today: change it when the code starts keeping something new.
// Lines starting with "## " become headings.

// Gaps the owner fills in under Site details. Publishing is refused while any is left.
const GAPS = { operator: '[OPERATOR NAME]', email: '[CONTACT EMAIL]', address: '[POSTAL ADDRESS]' };
export const gapsIn = (text) => Object.values(GAPS).filter((g) => String(text).includes(g));

export const privacyDraft = (site, updated) => {
  const v = (k) => site[k] || GAPS[k];
  return `Last updated: ${updated}

## Who we are
Erionka is an academic records platform run by ${v('operator')} ("we", "us"). You can reach us at ${v('email')} or ${v('address')}.

## Who is responsible for your information
Each university, faculty or department that opens an account decides what it records about its staff and students. It is the data controller for those records, and we store and handle them on its instructions. Ask your department first about your courses, attendance, marks or results. Its own notice, if it has published one, is on its privacy page.
We are the data controller for what we need to run the platform itself: your sign-in details, security records and messages you send us.

## What we keep
From Google when you sign in: your name, email address and profile picture. We never see your Google password, and we do not ask for access to your Gmail, Drive or contacts.
From you: a phone and WhatsApp number if you add them, and how you want to be notified.
From your department: your roles, student or matric number, level, programme, course registrations, timetable, assessment answers and links, marks, feedback and results.
When you check in to a class: the time, how you checked in, whether your phone was offline, and a scrambled identifier for your phone with a short description such as "Android phone". This is how one phone is matched to one student. We do not record your location.
When you secure your phone for check-in, your phone makes a passkey. We keep its public key, its ID, a name for the phone such as "Tecno Spark · Chrome", whether your Google or Apple account syncs it, and the dates it was made and last used. Your fingerprint, face and PIN stay on your phone: they are never sent to us and we never store them. If you ask to change phone, we keep your reason and who decided.
For accountability: a log of important actions, such as approvals and changed settings, with who did them and when.
Technical request logs, kept by our hosting provider to run and protect the site.

## Why we use it, and our legal basis
To provide the platform and keep your department's academic records: on your department's instructions, under the legal basis your department relies on.
To sign you in and give you the right access: because it is necessary to provide the service you asked for.
To keep the platform secure, prevent false check-ins and fix faults: our legitimate interest in a safe, reliable service.
Your phone and WhatsApp numbers: only if you choose to give them. You can remove them on My page.
Quizzes may be marked automatically from the answers your lecturer set. Your department stays responsible for your results, so ask it to review any mark you disagree with.
We do not sell your information or show advertising.

## Who can see it
Staff in your department see what their role needs. Administrators of a parent faculty or university may also see its departments. Phone numbers are shown to staff, not to students.
We, as the platform owner, can open accounts to verify them, give support and fix problems.
Cloudflare hosts the site and its database. Google provides sign-in.
Course pages may show videos, slides or forms from YouTube, Vimeo, Google or Jotform. Those companies receive your internet address and handle what you enter under their own policies.
If you choose email or WhatsApp notices, a colleague may send you a message from their own email or phone.
We may also disclose information where the law requires it.

## Where it is kept
The database was created in Western Europe, and Cloudflare may handle requests in other countries where it operates. This means your information may leave the country you live in. Coursework files stay in Google Drive or wherever they were saved: we keep only the link.

## How long we keep it
Academic records stay for as long as your department needs them under its own rules, or until it asks us to delete them. Your sign-in profile stays while you use the platform. Records are not deleted automatically, so ask your department or us if you want something removed. Copies in database backups may remain for a short time after deletion.

## Cookies and storage on your device
We use only what the site needs, with no advertising or tracking cookies:
erionka_session keeps you signed in, for 14 days.
erionka_oauth and erionka_pending finish signing in or checking in, for 10 minutes.
erionka_device remembers your phone for class check-in, for 400 days.
erionka_passkey finishes securing your phone, for 5 minutes.
palette and bg remember your colour theme and background, for 400 days.
Your browser also stores check-ins waiting to be sent, the ID of your passkey, copies of pages for use without a connection (removed when you sign out) and the handbook chapters you have read.

## Your rights
Depending on the law where you live, including the Nigeria Data Protection Act 2023 and, where it applies, the UK or EU GDPR, you may ask for a copy of your information, have it corrected or deleted, limit or object to its use, receive it in a portable form, or withdraw consent you gave. Some academic records must be kept by law or by your institution's rules.
Write to your department for its records, or to ${v('email')} for ours. If you are not satisfied, you can complain to the Nigeria Data Protection Commission or the data protection authority where you live.

## Security
The site uses encrypted connections, signed sessions and access limited by role. No system is perfectly secure. If a breach affects your information, we will tell the affected departments, and the authorities and you where the law requires it.

## Younger students
Erionka is for higher education. If a student is under 18, the department is responsible for any permission the law requires from a parent or guardian.

## Changes
We will update this page when our practices change, and change the date at the top.`;
};
