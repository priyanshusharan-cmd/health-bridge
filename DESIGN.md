---
name: HealthBridge
description: Care written like a score. Ink on paper, and state shown by pattern.
colors:
  ink: "#111111"
  ink-soft: "#3a3a3a"
  paper: "#ffffff"
  paper-raised: "#fafafa"
  paper-pressed: "#f3f3f2"
  beat-band: "#e6e6e6"
  text-quiet: "#666666"
  text-faint: "#8c8c8c"
  rule: "#d6d6d6"
  clash: "#c4261d"
  clash-text: "#a51f17"
  clash-wash: "#fbeceb"
typography:
  display:
    fontFamily: "Federo, Barlow Semi Condensed, sans-serif"
    fontSize: "3.25rem"
    fontWeight: 400
    lineHeight: 1
  headline:
    fontFamily: "Federo, Barlow Semi Condensed, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 400
    lineHeight: 1.2
  title:
    fontFamily: "Barlow, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.4
  body:
    fontFamily: "Barlow, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Barlow Semi Condensed, Barlow, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    letterSpacing: "0.14em"
rounded:
  none: "0px"
spacing:
  s-1: "4px"
  s-2: "8px"
  s-3: "12px"
  s-4: "16px"
  s-5: "20px"
  s-6: "24px"
  s-7: "32px"
  s-8: "40px"
  s-9: "56px"
components:
  button:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "0 16px"
    height: "38px"
  button-hover:
    backgroundColor: "{colors.paper-pressed}"
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "0 16px 0 12px"
    height: "38px"
  button-primary-hover:
    backgroundColor: "{colors.ink-soft}"
  button-danger:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.clash-text}"
---

# Design System: HealthBridge

## Overview

**Creative North Star: "The Dance Score"**

In Labanotation, a dance is written on a vertical staff. What fills a block says how a movement is made, and how long the
block is says how long it lasts. HealthBridge writes a patient's care the same way. A block's fill is its state, and its
length is time.

The system is black ink on white paper, or the reverse in the dark theme. It is calm and exact, close to a printed
document, and it has one unmistakable element: the fill patterns. Tall display letters name the page or the person.
Everything else is quiet text on hairlines.

**Key Characteristics:**

- Ink and paper, with one red kept for conflicts and errors
- State shown by pattern, so it never depends on colour
- Square corners and thin rules instead of cards and shadows
- One tall display face, used for few words
- One main action on each screen, carrying a small staff mark

## Colors

Two neutrals do the work, and red speaks only when something is wrong. The values above are the light theme. The dark theme
swaps ink and paper and brightens the red. Both are in `frontend/src/styles/tokens.css`, and the phone app repeats them in
`mobile/src/ui/theme.ts`.

### Primary

- **Ink** (`ink`): text, rules, icons, the main action and finished blocks.

### Secondary

- **Clash Red** (`clash`): the cross-hatch and border of a conflict. Its darker form (`clash-text`) is for words, and its
  pale form (`clash-wash`) for the area behind them.

### Neutral

- **Paper** (`paper`): the background of everything.
- **Beat Band** (`beat-band`): the selected row, and the current moment in a timeline.
- **Quiet Text** (`text-quiet`): details that support a line. It passes 4.5:1 on paper.
- **Faint** (`text-faint`): disabled controls and decoration only. It is too light for text people must read.
- **Rule** (`rule`): the thin line between rows.

### Named Rules

**The One Red Rule.** Red means a conflict, an error or something destructive. It never decorates, sells or marks a brand.

**The Pattern First Rule.** Anything shown by colour must also be shown by a pattern, a word or a shape. Test it by looking
at the screen in grey.

## Typography

**Display Font:** Federo\
**Body Font:** Barlow, then the system's fonts for Devanagari, Kannada, Tamil, Bengali and other scripts\
**Label Font:** Barlow Semi Condensed

**Character:** Federo is tall, thin and a little theatrical, and appears only in names and page titles. Barlow is plain and
clear, and carries everything people read.

### Hierarchy

- **Display** (400, 3.25rem, 1): the page title or the patient's name, in capitals. One on each page.
- **Headline** (400, 1.5rem, 1.2): token numbers and the titles of dialogs and documents.
- **Title** (600, 1rem, 1.4): names in a list and the first line of a message.
- **Body** (400, 0.9375rem, 1.5): reading text, at most about 70 characters wide.
- **Label** (600, 0.75rem, 0.14em, capitals): buttons, column heads and the names of sections.

### Named Rules

**The Few Words Rule.** Federo is for names and titles of up to about four words. Never set a sentence in it on a working
screen.

**The No Kicker Rule.** No small label sits above a page title. The title says it.

## Layout

A rail of 216px holds the navigation. The content fills the rest in columns divided by single vertical rules. Spacing uses
the nine steps above, small inside a group and large between groups.

Lists are the main form. A row has the name first, then what matters now, then one action at the right. Timelines run
downwards, and a block's height is its real length.

At 960px wide columns stack. At 820px the rail becomes a bar with a menu. On a phone, tables become rows with the action below the
text, and everything that can be pressed is large enough for a thumb (48px in the app).

## Elevation & Depth

The page is flat. Depth comes from rules, white space and the grey band. Only things that float above the page have a
shadow: dialogs, menus and messages.

### Shadow Vocabulary

- **Overlay** (`box-shadow: 0 18px 48px -12px rgba(17, 17, 17, 0.28), 0 2px 6px rgba(17, 17, 17, 0.08)`): dialogs, menus and
  messages.

### Named Rules

**The Flat Page Rule.** If it scrolls with the page, it has no shadow.

## Shapes

Every corner is square. Lines are 1.2px, thick enough to read as ink. The basic shape is the staff block, a small rectangle
between two rules. It appears in progress rows, timelines, legends, the logo and the main button.

### The fills

| Fill | Meaning |
| --- | --- |
| Solid | Done |
| Diagonal hatch | Needs the person looking at it |
| Dots | Waiting for someone else |
| Empty | Not started |
| Vertical lines | Out of date |
| Red cross-hatch | Conflict |
| Moving hatch | Working |

## Components

### Buttons

- **Shape:** square, 38px high, or 30px in dense rows.
- **Primary:** ink with paper text and the staff mark at its left. One for each screen or dialog.
- **Secondary:** paper with an ink border.
- **Quiet:** no border until it is pointed at. For navigation back and rare actions.
- **Danger:** red border and red text.
- **Hover and focus:** the background shifts over 140ms. Focus is a 2px ink outline, 2px away.
- **Disabled:** a dotted ground, with the reason written nearby.
- **Working:** the words give way to a moving hatch. The size does not change.

### Fields

- **Style:** square, with an ink border and a label above. A hint sits below when it is needed.
- **Error:** a red cross-hatched square and a sentence that says what to change. What was typed is kept.

### Lists

- **Style:** rows divided by thin rules, without boxes around them.
- **Selected:** the grey band.

### Navigation

- **Style:** labels in the rail. The current page is a solid ink block. A small count shows what waits.

### Progress row

Five blocks on a line: visit details, records, brief, review, instructions. The fills show each step's state, and the words
beside them say what to do next. It looks the same for patients and doctors.

### Day staff

A vertical timeline of the day. Each visit is a block, as long as the visit, filled by its state. The band marks the current
time.

## Do's and Don'ts

### Do:

- **Do** say the state in words beside every pattern.
- **Do** give each screen one main action.
- **Do** write labels as short verbs: "Take payment", "Sign and finish".
- **Do** check every screen in both themes and at 390px.
- **Do** use the same word for the same thing in the website, the app and the manual.

### Don't:

- **Don't** round corners or add shadows to the page.
- **Don't** use red for emphasis.
- **Don't** put a coloured bar at the side of a box.
- **Don't** wrap every group in a card. Use space and one rule.
- **Don't** put the staff mark on more than the main action.
- **Don't** describe the interface in the interface. Say what the person needs to know.
