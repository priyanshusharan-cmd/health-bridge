# Product

<!-- impeccable:product-schema 1 -->

## Platform

web, with a phone app for iPhone and Android

## Users

- **Patients** preparing for a clinic visit, mostly on a phone, often between appointments and in a second language. Their job: say what is wrong in their own words, gather scattered reports in one place, ask questions, and come away knowing exactly what the clinician wants them to do next.
- **Clinicians and clinic owners** at small hospitals and practices, mostly on a laptop during a working clinic day. Their job: walk into each visit already knowing the patient's story, see what is missing or contradictory before it matters, answer patient questions, and send back clear, reviewed instructions.

- **Clinic staff** at the front desk, nurse station and laboratory, on shared computers and phones, often interrupted. Their job: know who is next, do one step, hand over.
- **Administrators** who run the clinic: staff, prices, billing and reports.

## Product Purpose

HealthBridge closes the gap between what a patient knows, what their paperwork says, and what the clinician needs at the start of a visit. A patient's intake, uploaded records, medications, allergies and vitals become a visit brief the clinician reviews; the clinician sends back versioned instructions and care tasks the patient acknowledges. Success: the clinician spends the visit on care rather than reconstruction, and the patient leaves knowing what happens next.

## Positioning

Every line in a visit brief points back to the exact passage of the source document it came from. Conflicts (two records disagreeing about an allergy) and gaps (no medication list) are surfaced, never smoothed over. The model only selects and organises verbatim evidence; it never diagnoses, prescribes, or rewrites clinical meaning. Clinicians author and approve everything a patient is told, including translations.

## Operating Context

- Patient flow: sign up or accept a clinic invitation → intake in their own words → upload PDFs, photos or text reports (OCR) → log medications, allergies and vitals → book a visit from the clinician's open slots → message the care team → read and acknowledge instructions, tick off care tasks.
- Clinician flow: triage queue of assigned patients (briefs to review, unanswered questions, new records, today's visits) → generate and review a source-linked brief → resolve flagged conflicts → publish versioned instructions and care tasks → manage availability and invitations.
- Clinic flow: check-in and token → nurse's measurements → consultation, prescription and tests → laboratory results → payment.
- Real-time: messages, new records and published instructions reach the other side live.
- Care content can be written in 31 languages (Indian scheduled languages plus major world languages). The interface itself is English only.

## Capabilities and Constraints

- Stack: FastAPI (Python) backend with MongoDB (Atlas in production) and Redis; React + TypeScript + Vite frontend. Deploy target: one Render web service, MongoDB Atlas, hosted Redis; Docker Compose for local.
- AI is optional: default mode is deterministic source selection; an OpenAI-compatible model may select evidence, and every excerpt must match its source verbatim or the brief is refused.
- No diagnosis, triage scoring, treatment suggestions or automatic clinical translation.
- Hospital identity and clinician licensing are not independently verified. Email needs a provider (SMTP or Brevo) before people can create accounts.

## Brand Commitments

- Name: HealthBridge. Line in current use: "A clearer path to care."
- Should feel like a real product a clinic would adopt, not a hackathon prototype. Demo accounts exist and are labelled as demo where they are offered, not across every screen.

## Evidence on Hand

- Seed data in the backend: demo patient, demo clinician, sample visit notes, lab report, referral, discharge summary and follow-up (all fictional).
- `demo-data/` holds three sample documents for upload demos.
- No customers, testimonials, clinical validation, certifications or usage metrics exist. Never invent them.

## Product Principles

1. Show the source. Anything the system organises carries a link to where it came from.
2. Uncertainty is information. Missing and conflicting facts are shown plainly to the person who can resolve them.
3. The clinician decides. The product prepares, the human approves.
4. Calm for patients, fast for clinicians. Same product, two working speeds.
5. Nothing is silently lost. Changes are versioned and outdated work is marked outdated.

## Accessibility & Inclusion

- WCAG 2.1 AA contrast and keyboard access throughout; visible focus; reduced-motion respected.
- Patients may read care content in scripts other than Latin (Devanagari, Kannada, Tamil, Arabic and more); typography and layout must hold up for those scripts and for right-to-left text inside content.
- Phone-first for patients: 44px touch targets, no hover-only affordances.
