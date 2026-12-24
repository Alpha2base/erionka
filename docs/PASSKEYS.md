# Phone unlock at check-in (passkeys)

## Switching a department to Required

1. Leave the department on **Optional** (the default) for a few weeks. Students are invited to secure their phone after each check-in.
2. Open **Phones** in the department's menu. It shows how many students have secured a phone.
3. When nearly all have, open **Settings › Phone unlock at check-in**, choose **Required** and save. Only the HOD or an administrator can. You can switch back at any time.

## What students see

| Setting | Phone secured | Phone not secured |
| --- | --- | --- |
| Off | Scan, done | Scan, done |
| Optional | Scan, unlock, done ("verified"). They may skip the unlock (not verified) | Scan, done, then an invitation to secure the phone |
| Required | Scan, unlock, done | "Secure your phone first". If the phone cannot, the lecturer marks them by hand |

## What lecturers do

- **Mark by hand:** on the class register, press *Mark everyone present*, or tick names and save. There is no limit. Each change records who made it and for whom.
- **Typed codes** are off beside the QR until the lecturer allows them: for one class (a box on the form, or a button on the register), for 1 to 30 days, or always while the course has a chosen number of students or fewer.

## Changing phone

The student asks (My page › Your check-in phone). A lecturer of one of the student's current courses, the HOD or an administrator approves on **Phones**; each of them is notified. Lecturers see only students on the courses they teach, while the semester runs. The old phone stops and, 7 days later, the new one can be secured. Any of them can waive the wait with a written reason. Every decision records who made it. A student's first phone needs no approval.

## Limits to know about

- **Domain.** A passkey works only on the hostname it was made on. Moving Erionka to a new address means every student secures their phone again. `PASSKEY_RP_ID` (a Worker variable) can name a parent domain you own, so that all its subdomains share passkeys. It cannot bridge from `workers.dev` to another domain.
- **Offline check-ins trust the phone's clock.** They are accepted for 24 hours after class, only when signed by a secured phone, and marked "offline" on the register. A typed code from a phone that is not secured counts when it arrives, and only while check-in is open. A student who is sent the code or a photo of the QR could set their clock back and sign from elsewhere.
- **Fixed QR codes.** A lecturer can choose a code that stays the same until check-in closes. A photo of it works from anywhere until then, although a secured phone must still be unlocked. The changing code is the default.
- **Synced passkeys** follow the student's Google or Apple account to their other devices. The Phones page shows "synced".
- **No attestation.** A technically skilled student could imitate a phone in software. Passkeys stop casual cheating, not determined cheating.
- **One phone, many hands.** A student who hands over the phone and its PIN can still be checked in by a friend. Spot checks cover that: the lecturer presses **Spot check** on the projector page or register, Erionka picks names at random, and the lecturer answers Here or Not here. They catch it only if lecturers use them, best near the end of class.

## How it works

The phone signs SHA-256 of `[kind, code or QR token, person, time, nonce]` (`challengeFor` in `src/passkey.js`, `sign` in `public/checkin.js`). No server challenge is needed, so it works offline. The server rebuilds the hash, checks the signature, the unlock flag, the code against its time, and that the nonce is new.
