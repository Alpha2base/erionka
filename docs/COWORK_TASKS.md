# Jobs for Claude Cowork (non-coding)

These jobs need the owner's own accounts, documents or contacts rather than code. Give each one to Claude Cowork on its own. Nothing here should ever be committed to the public repository.

## 1. Turn on deploys (about 15 minutes)
1. In Cloudflare, create an API token from the "Edit Cloudflare Workers" template, then add D1 edit permission.
2. Copy the Account ID from the Workers overview page.
3. In GitHub, open Alpha2base/erionka, then Settings → Secrets and variables → Actions. Add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
4. Re-run the latest "Test and deploy" workflow and note the `*.workers.dev` address it prints.

## 2. Google sign-in (Gmail)
1. In Google Cloud Console, create a project called "Erionka", then set up the OAuth consent screen: External, app name, support email, scopes `openid email profile`.
2. Create an OAuth client of type Web application. Its authorised redirect URI is `https://<workers.dev address>/auth/callback`.
3. In the Cloudflare dashboard, open Workers → erionka → Settings → Variables:
   - `GOOGLE_CLIENT_ID` as a plain variable.
   - `GOOGLE_CLIENT_SECRET` as a secret.
   - `OWNER_EMAILS` as a variable holding the owner's Gmail address.
4. Publish the consent screen. Unpublished, only test users can sign in.

## 3. Privacy policy and terms
- Send the draft privacy policy (Claude Doc "Privacy policy (sample draft)") to a Nigerian data-protection lawyer for review against the Nigeria Data Protection Act 2023. Ask them to add terms of service and a data-processing agreement for departments.
- Once approved, publish it at `/privacy`. The coding session can wire this in.

## 4. Pilot department
- Pick one department and one 300-level course for a 4-week pilot. Get the HOD's written agreement and a named contact.
- Prepare a one-page guide for lecturers ("press Open check-in, put it on the projector") and one for students ("scan, sign in with Gmail once").
- Collect feedback: scan success at the back of the hall, how many students had no data, and any phone-change cases.

## 5. Pricing and payments
- Draft a price list for departments, faculties and universities, using the feasibility study's cost plan (about £15–19 a month to run).
- Open a Paystack business account for later subscription billing (module 8).

## 6. Domain
- Buy a short domain (about £1–10 a year), add it to Cloudflare, then add one wildcard route so that each department gets its own subdomain (see the brief's "Limits" section).

## 7. Backups
- Choose a private place for weekly D1 exports, such as a private Google Drive folder that only the owner can see. It must never be the public GitHub repository.
