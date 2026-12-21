---
version: 1
slug: "frontend-src-main-tsx"
primary_target: "frontend/src/main.tsx"
related_targets: []
---

# HealthBridge web app

Scope: every authenticated screen (clinician and patient) plus sign-in, registration and invitation pages. Mode: Operate.
Audience: clinicians at small clinics on laptops in daylight; patients on phones. Job: prepare and close the loop on a visit.
Constraints: standard web controls and navigation; WCAG AA; state never carried by colour alone; Indic scripts in content.
Unresolved: none.

## Direction contract

THESIS: Care moves like a score: every patient's handoff is written as notation, where fill is state and length is time. Refuses the category's white SaaS dashboard of stat tiles, pastel badges and rounded cards.

OWN-WORLD: White score paper (#ffffff, #fafafa) and ink (#111111); beat band #e6e6e6 marks "now" and selection. State is fill, not colour: solid = done, diagonal hatch = needs the clinician, dot screen = with the patient, outline = not started, cross-hatch in clinical red (#c4261d) = conflict. Hairline 1.2px ink rules, square corners, no shadows except overlays. Federo (deco display, tall forms, few words) for page and patient names; Barlow Semi Condensed tracked caps for labels and buttons; Barlow for reading text. Buttons carry a small staff glyph. Dark theme inverts paper and ink.

STORY: The clinician sees at a glance who needs them and why, opens a patient, reads a brief whose every line names its source, resolves conflicts, approves, and sends instructions. The patient sees their own score: what is done, what their clinician asked, their next visit, their medicines in 1-0-1 notation.

FIRST VIEWPORT: Clinician Today. Left rail (wordmark with staff glyph, nav in tracked caps). Header: "Today" in Federo at 52px, legend of fills and search on the right. Three columns: queue rows each with a five-block notation staff and its reason; the selected patient's brief with sources in a shoulder column and Approve as the primary ink button; a vertical day staff with visit blocks sized to their length and a beat band at now.

FORM: Challenger notation-diagram-systems-labanotation (Labanotation dance score), adopted by the user over the assigned Strip & Ballpoint after comparing sketches. seed:01961cbee7e57d82.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
