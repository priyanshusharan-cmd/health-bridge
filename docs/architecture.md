# Architecture

HealthBridge is one API that serves a website and a phone app. MongoDB holds everything that must last. Redis holds
everything that may be lost.

```mermaid
flowchart LR
    Web["Website<br/>React, TypeScript"] -->|HTTPS, session cookie| API
    App["Phone app<br/>Expo, React Native"] -->|HTTPS, session cookie| API
    API["API<br/>FastAPI"] --> Mongo[("MongoDB<br/>records, files, audit")]
    API --> Redis[("Redis<br/>sessions, limits, events, jobs")]
    Redis -->|jobs| Worker["Worker<br/>reads uploaded files"]
    Worker --> Mongo
    Worker -->|events| Redis
    API -->|codes, invitations| Mail["Email<br/>SMTP or Brevo"]
    API -.->|optional| Model["Language model<br/>picks passages only"]
```

In production one container serves the API and the built website from the same address, so there are no cross-site
cookies. The worker runs inside that container by default, or on its own with `python -m app.worker`.

## Code layout

| Folder | Holds |
| --- | --- |
| `backend/app/api/routes` | One module per area. Checks input and access, calls a service, returns JSON |
| `backend/app/services` | The clinic's rules: visits, billing, laboratory, briefs, scheduling |
| `backend/app/core` | Shared foundations: database, cache, permissions, audit, limits, settings |
| `backend/app/demo` | Builds the demo clinic |
| `frontend/src/features` | The website, one folder per kind of user, plus `shared` |
| `frontend/src/styles` | The design system |
| `mobile/src/app` | The app's pages. Paths match the website, so notification links open the right page |
| `mobile/src/features` | The app's screens |

The app imports plain TypeScript from the website (types, formats, wording, the rules for a visit's progress). It never
imports React components. Both products therefore word and calculate things the same way.

## Who may do what

Access is decided in three steps, all on the server:

1. **Role.** `core/permissions.py` gives each role the areas its job needs, such as `billing` or `lab`.
2. **Care team.** Reading a patient's chart needs a care team entry for that doctor and patient. No role grants it, not
   even administrator.
3. **Clinic.** Every query for clinic data includes the clinic's id.

When someone outside the care team asks for a chart, the answer is the same whether or not the patient exists.

## A visit

```mermaid
stateDiagram-v2
    [*] --> waiting: checked in, token given
    waiting --> ready: nurse saves measurements
    waiting --> in_consult: doctor starts
    ready --> in_consult: doctor starts
    in_consult --> ready: back to queue
    in_consult --> completed: signed
    waiting --> left
    ready --> left
    completed --> [*]
```

Each step is one conditional update on the current state. If two people act at once, one succeeds and the other is told
what changed. Signing closes the note, updates the patient's medicines, publishes the advice
and completes the booking in one transaction. A signed note is never edited. Later remarks are added below it.

## The visit brief

`services/brief_builder.py` collects what the patient wrote, their medicines, allergies, readings and passages from their
records. Every line carries a reference to its source. Differences between sources become flags for the doctor.

No language model is needed. If one is configured, it only chooses which passages to show, and `services/evidence.py`
drops any passage that is not in the source word for word.

## Uploads

1. The API checks the type, the size and the file's real contents, then stores the original in GridFS.
2. A job on a Redis Stream asks the worker to read it.
3. The worker starts a separate process with no settings or secrets, a time limit and, on Linux, a memory limit. That process
   extracts the text, using OCR for photos and scans.
4. The record is saved and the patient's screen updates by itself.

A job is confirmed only after it is finished. If a worker stops halfway, another one picks the job up. After three
failures the file is marked as unreadable, and the original stays available.

## Live updates

A change that someone else should see is published to that person's Redis channel. Browsers listen on
`GET /api/v1/events` (Server-Sent Events) and reload only the parts the event names. The phone app refreshes when it is
opened, when a page is pulled down, and every 20 seconds for the queue.

## Data

| Collections | Hold |
| --- | --- |
| `users`, `sessions`, `challenges`, `trusted_devices` | Accounts, sign-ins, one-time codes |
| `organizations`, `org_patients`, `services`, `counters` | Clinics, hospital numbers, price lists |
| `care_team`, `invitations`, `access_log` | Who may open a chart, and who did |
| `encounters`, `lab_orders`, `invoices`, `appointments`, `availability` | The clinic's day |
| `intakes`, `records`, `record_versions`, `upload_jobs`, `briefs`, `instructions`, `care_tasks` | Preparation and follow-up |
| `medications`, `allergies`, `vitals` | Health data |
| `conversations`, `messages`, `notifications` | Communication |
| `audit`, `org_audit` | What happened, by whom |

Indexes are declared in `core/db.py` and created when the API starts. Unique indexes protect the rules that must hold even
when two requests arrive together: one consultation at a time per doctor, one open visit per patient, one booking per
slot, one token per number and day. Old sessions, codes and notifications are removed by expiry indexes.

Transactions need a MongoDB replica set. One member is enough, and Atlas always runs one.
