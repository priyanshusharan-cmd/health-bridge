# Security

What protects an installation of HealthBridge, and what its operator still has to do.

## Signing in

| Measure | Detail |
| --- | --- |
| Passwords | At least 10 characters, common ones refused, stored with scrypt (N = 2¹⁵) and a separate salt |
| One-time codes | 6 digits, 10 minutes, 5 tries. Stored as keyed hashes |
| New accounts | Confirmed by email before they can be used |
| Two-step sign-in | Any authenticator app (TOTP). Ten recovery codes, each used once. Required for staff in new clinics |
| Authenticator secrets | Encrypted with AES-256-GCM and tied to one account |
| Sessions | A random token in an HttpOnly, SameSite cookie. Only its hash is stored. 12 hours at most, 60 minutes idle |
| Same answers | Signing in, signing up and resetting a password do not reveal whether an email has an account |
| Limits | Sign-in, codes, emails, uploads and messages are limited per person and per address |

Changing a password ends every other session. Accounts, sessions and devices can be ended at any time in settings, and an
administrator can remove a staff member's access at once.

## Access to records

- Every request is checked on the server for role, care team and clinic. Screens hide what a person cannot use, but never
  decide it.
- Being an administrator does not open medical charts.
- Opening a chart is logged. Patients see who opened their record, and administrators see it for their clinic.
- Text meant only for clinicians never leaves the server in a patient's response.
- Signed notes, issued invoices and released reports cannot be edited. Corrections are added and stay visible.

## Input, files and pages

- Every field has a type, a length and a range. Unknown fields are ignored. Request bodies are limited to 512 KB, and
  uploads to 15 MB.
- An upload's real contents must match its type. It is read in a separate process that has no secrets, with time and memory
  limits. Files are sent back with the type found during that check, and browsers are told not to
  guess another.
- Writes from other websites are refused by origin, and the session cookie is not sent with them.
- When the website has another address than the API, its cookies are partitioned: the browser sends them only for requests
  made from that website. They stay HttpOnly.
- Pages have a strict Content Security Policy with no inline scripts, no framing by other sites, and HSTS over HTTPS.
  GitHub Pages cannot refuse framing. A page framed by another site gets no cookie, so nobody is signed in there.
- Text from users is shown as text, never as HTML.

## The phone app

- Production builds refuse a server address that is not `https`.
- Health data is not written to the phone's backup. Opened documents are kept in the app's private cache and removed.
- App lock asks for a face, fingerprint or phone code, and hides the app in the list of recent apps.

## What is checked on every change

- Tests that act as a stranger, a patient, each staff role and staff of another clinic against the API.
- Hostile input for every kind of field.
- Known vulnerabilities in Python and JavaScript packages, and a static scan of the API. Both also run weekly.
  A problem that cannot affect HealthBridge and has no fixed version yet is listed with its reason in
  [`scripts/audit_python.py`](../scripts/audit_python.py). It counts again as soon as a fix is released.

These checks find many mistakes, not all of them. No independent audit has been made.

## What the operator has to do

1. Use HTTPS and set `COOKIE_SECURE=true` and `ENVIRONMENT=production`.
2. Set `SECRET_KEY` to a random value, keep a copy, and never commit it.
3. Give MongoDB and Redis passwords, and let only the API reach them.
4. Set `CLIENT_IP_HEADER` only if your proxy always overwrites that header. Otherwise anyone can avoid the limits.
5. Turn on encryption at rest and automated backups for MongoDB, and try restoring one.
6. Turn off `DEMO_ENABLED` where real patients are treated, unless you want a public demo beside them.
7. Watch the logs. Each line has a request id. They contain no message texts, notes or passwords.
8. Have the policies reviewed, and follow the health and privacy law that applies to you.

## Known limits

- HealthBridge does not check whether a clinic or doctor is licensed.
- The allergy warning compares medicine names. It does not check doses, ingredients or interactions.
- Front desk staff can give a discount of any size. A reason is required and the discount is logged.
- Front desk staff can set the email address of a patient who has no login yet, and send the login link there. The change
  is logged.
- Data is not encrypted field by field. Someone with full access to the database can read health records.
