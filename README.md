<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/art/hero-dark.svg">
  <img alt="HealthBridge. A clearer path to care, for patients and the clinics that look after them." src="docs/images/art/hero-light.svg" width="100%">
</picture>

[![Checks](https://github.com/priyanshusharan-cmd/health-bridge/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/priyanshusharan-cmd/health-bridge/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/priyanshusharan-cmd/health-bridge?color=111111)](https://github.com/priyanshusharan-cmd/health-bridge/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-111111)](LICENSE)

HealthBridge runs a small clinic or hospital from the patient's first message to the last instruction. Patients describe
their problem and add their reports before they arrive. The front desk, nurse, doctor and laboratory each see their part
of the visit, and the patient goes home with clear instructions, in their own language when the clinic writes them.

It is a website for everyone, and a phone app for patients, doctors and nurses.

**[Open HealthBridge](https://priyanshusharan-cmd.github.io/health-bridge/)** · **[Try it](#try-it)** · **[User manual](docs/manual/README.md)** ·
**[Documentation](docs/README.md)** · **[API](docs/api.md)** · **[Security](docs/security.md)** · **[Privacy](docs/policies/privacy-policy.md)** ·
**[Terms](docs/policies/terms-and-conditions.md)**

## Contents

- [The film](#the-film)
- [One visit](#one-visit)
- [The visit brief](#the-visit-brief)
- [What each person sees](#what-each-person-sees)
- [The phone app](#the-phone-app)
- [Everything it does](#everything-it-does)
- [Try it](#try-it)
- [How it is built](#how-it-is-built)
- [Security and privacy](#security-and-privacy)
- [Running it for a clinic](#running-it-for-a-clinic)
- [Working on it](#working-on-it)
- [What it does not do](#what-it-does-not-do)

## The film

One patient, one visit, and everything HealthBridge does along the way, in 13 minutes.

https://github.com/user-attachments/assets/1e1a8e5a-565a-44b5-921c-dfe07374b944

**[Watch it in 4K](https://github.com/priyanshusharan-cmd/health-bridge/releases/download/v2.0.0/healthbridge-film-4k.mp4)** (601 MB) · **[Watch the small version](docs/video/healthbridge-film.mp4)** (10 MB)

## One visit

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/art/day-dark.svg">
  <img alt="A visit as a score. The patient describes the problem, the front desk gives a token, the nurse measures, the doctor reads the brief and orders a test, the laboratory runs it, the doctor prescribes and signs, the front desk takes payment, and the patient reads the instructions." src="docs/images/art/day-light.svg" width="100%">
</picture>

Each person finishes one step and the next one sees it at once. Nobody phones to ask where a patient or a report is.

The look comes from Labanotation, the way dances are written down: a block's fill is its state, and its length is time.
Solid is done, hatched needs you, dotted is waiting for someone else, and a red cross-hatch is a conflict. State is never
shown by colour alone.

## The visit brief

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/art/brief-dark.svg">
  <img alt="Two documents disagree about an allergy. The brief quotes both, marks the conflict, and shows it as settled once the doctor confirms it with the patient." src="docs/images/art/brief-light.svg" width="100%">
</picture>

Before the visit, HealthBridge puts everything known about the patient on one page.

- **Every line is a quote.** Choose its source and the document opens at that passage.
- **Disagreements are shown.** If one paper lists an allergy and another says there are none, the doctor has to settle it
  before approving the brief.
- **Nothing is made up.** The brief contains no diagnosis and no summary. A language model is optional, and can only pick
  passages that exist in the source word for word.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/doctor-brief-dark.webp">
  <img alt="A brief with an allergy conflict to confirm before it can be approved" src="docs/images/doctor-brief-light.webp">
</picture>

## What each person sees

### Doctors

The day in one page: who is in the clinic, who needs something, and what the next patient's papers say.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/doctor-today-dark.webp">
  <img alt="A doctor's day, with the queue, patients who need something and a timeline" src="docs/images/doctor-today-light.webp">
</picture>

| The consultation | The week |
| --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/doctor-consult-dark.webp"><img alt="Writing a note, with measurements and earlier visits beside it" src="docs/images/doctor-consult-light.webp"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/doctor-schedule-dark.webp"><img alt="Bookings of a week as blocks on a staff" src="docs/images/doctor-schedule-light.webp"></picture> |

### Patients

What to do next, how far the visit's preparation has come, and what the doctor asked.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/patient-home-dark.webp">
  <img alt="A patient's home page with the next step, medicines and instructions" src="docs/images/patient-home-light.webp">
</picture>

| Booking a visit | Health |
| --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/patient-booking-dark.webp"><img alt="Choosing a doctor, a day and a time" src="docs/images/patient-booking-light.webp"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/patient-health-dark.webp"><img alt="Medicines in morning-noon-night notation, allergies and readings" src="docs/images/patient-health-light.webp"></picture> |

### The clinic

| Front desk | Nurse |
| --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/desk-today-dark.webp"><img alt="The queue, with a token for each patient" src="docs/images/desk-today-light.webp"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/nurse-queue-dark.webp"><img alt="Patients waiting to be measured" src="docs/images/nurse-queue-light.webp"></picture> |
| **Laboratory** | **Billing** |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/lab-orders-dark.webp"><img alt="Tests in progress" src="docs/images/lab-orders-light.webp"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/desk-billing-dark.webp"><img alt="Invoices waiting for payment" src="docs/images/desk-billing-light.webp"></picture> |

### Administrators

Visits, waiting times and money, along with staff, prices and clinic details.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/admin-overview-dark.webp">
  <img alt="Clinic overview with visits and money collected per day" src="docs/images/admin-overview-light.webp">
</picture>

## The phone app

One app for iPhone and Android, with the same account as the website.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/app-patients-dark.webp">
  <img alt="Home, records, health and care plan in the phone app" src="docs/images/app-patients-light.webp">
</picture>

Patients prepare visits, photograph paper reports, book, read instructions and write to their care team. Doctors review
briefs, open charts and answer messages, and nurses record measurements. App lock asks for a face, fingerprint or phone
code.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/app-doctors-dark.webp">
  <img alt="Today, a chart, a brief and the schedule in the phone app" src="docs/images/app-doctors-light.webp">
</picture>

The [phone app guide](docs/mobile.md) explains how to run it and build it for the app stores.

## Everything it does

<table>
<tr><th align="left" width="180">Before the visit</th><td>

- Visit details in the patient's own words, in any language
- PDF, photo and text records, with text read by OCR and correctable
- Medicines, allergies and home readings
- Booking from the doctor's free times, in person or by video
- A visit brief with sources, conflicts and gaps

</td></tr>
<tr><th align="left">At the clinic</th><td>

- Registration with a check for duplicates, and hospital numbers
- Check-in with tokens, urgent cases first, and a waiting room screen without names
- Measurements by the nurse
- Consultation notes that save while writing, diagnoses, prescriptions with an allergy check, tests
- Laboratory work from sample to released report, with reference ranges
- Invoices, part payments, discounts, refunds and receipts

</td></tr>
<tr><th align="left">After the visit</th><td>

- Instructions in plain language, with a translation written or checked by the clinic (31 languages)
- Tasks with due dates
- Signed visit summaries and prescriptions to print or save
- Messages with the care team

</td></tr>
<tr><th align="left">Running the clinic</th><td>

- Staff with roles, invitations and departments
- Prices and services
- Reports on visits, waiting times and money
- A log of who opened which record, and of every administrative change

</td></tr>
<tr><th align="left">Accounts</th><td>

- Email codes, two-step sign-in with an authenticator app, recovery codes
- A list of signed-in devices
- For patients: who opened my record, download my data, delete my account

</td></tr>
</table>

## Try it

The demo clinic is online: **[open HealthBridge](https://priyanshusharan-cmd.github.io/health-bridge/)** and choose
a role on the sign-in page. The first visit after a quiet period can take up to a minute, while the server wakes up. The
demo is shared, so do not enter real patient information.

To run it on your own computer:

You need [Docker](https://docs.docker.com/get-docker/).

```bash
git clone https://github.com/priyanshusharan-cmd/health-bridge.git
```

```bash
cd health-bridge
```

```bash
docker compose up --build
```

Open <http://localhost:8080> and choose a role under **Or open the demo clinic as**: administrator, doctor, front desk,
nurse, laboratory or patient. To see a visit from both sides, open the doctor in one browser and the patient in another.

The demo's patients are invented, and it is rebuilt every day.

To create your own clinic, choose **Create an account**. Without an email provider, codes are printed in the log:

```bash
docker compose logs app
```

## How it is built

```mermaid
flowchart LR
    Web["Website<br/>React, TypeScript"] --> API
    App["Phone app<br/>Expo, React Native"] --> API
    API["API<br/>FastAPI"] --> Mongo[("MongoDB<br/>records, files, audit")]
    API --> Redis[("Redis<br/>sessions, limits, events, jobs")]
    Redis --> Worker["Worker<br/>reads uploaded files"]
    Worker --> Mongo
```

| Part | Made with |
| --- | --- |
| API | Python 3.13, FastAPI, Pydantic, PyMongo |
| Data | MongoDB with transactions and GridFS, Redis for sessions, limits, jobs and live updates |
| Website | React 19, TypeScript, Vite, TanStack Query, Radix, hand-written CSS |
| Phone app | Expo, React Native, Expo Router |
| Reading files | pdfplumber and Tesseract, in a separate process without secrets |
| Checks | Pytest, Vitest, Jest, Ruff, ESLint, pip-audit, Bandit, npm audit |

A few decisions that shape the code:

- **The database guards the rules.** Two people pressing the same button at once cannot both win. Conditional updates and
  unique indexes decide, not the screen.
- **What is signed stays signed.** Notes, invoices and reports are never edited afterwards. Corrections are added and
  stay visible.
- **One set of words and rules.** The phone app uses the website's own types, formats and wording.

More in [Architecture](docs/architecture.md) and [Design system](DESIGN.md).

```text
backend/     API, worker, demo clinic and tests
frontend/    Website
mobile/      Phone app
docs/        Manual, policies, guides
demo-data/   Sample documents for trying uploads
```

## Security and privacy

- A doctor can open a chart only while on that patient's care team. Administrators cannot open charts at all.
- Opening a chart is logged, and the patient can see it.
- Passwords are stored with scrypt, codes as keyed hashes, and authenticator secrets encrypted.
- Sign-in, codes and uploads are limited. Uploaded files are checked and read in isolation.
- Every change is tested as a stranger, as each role and as staff of another clinic.

[Security](docs/security.md) has the details, the known limits and what an operator must do. [Report a
problem privately](https://github.com/priyanshusharan-cmd/health-bridge/security/advisories/new), as described in the
[security policy](SECURITY.md).

The [privacy policy](docs/policies/privacy-policy.md) and [terms](docs/policies/terms-and-conditions.md) are the ones the
website shows. Have them reviewed by a lawyer before you treat real patients.

## Running it for a clinic

`render.yaml` sets up the service and its Redis on [Render](https://render.com), with your database on
[MongoDB Atlas](https://www.mongodb.com/atlas). Any host that runs a container works too. The
[deployment guide](docs/deployment.md) covers email, every setting, backups and a checklist before the first real patient.

## Working on it

```bash
.venv/bin/uvicorn app.main:app --app-dir backend --reload
```

```bash
npm run dev --prefix frontend
```

The [development guide](docs/development.md) has the full setup and the checks. [Contributing](CONTRIBUTING.md) explains
how to propose a change.

## What it does not do

- It does not diagnose, suggest treatment or translate clinical text by itself.
- The allergy check compares medicine names. It does not check doses, ingredients or interactions.
- It records payments but does not take them online.
- It does not send text messages or push notifications.
- It has no pharmacy stock, beds or inpatient wards, and no insurance claims.
- It does not verify that a clinic or doctor is licensed.
- It is not certified as a medical device or for any health data standard.

## License

[MIT](LICENSE). Fonts: Federo and Barlow, under the SIL Open Font License.
