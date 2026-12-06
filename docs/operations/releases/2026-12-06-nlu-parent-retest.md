# NLU tutoring parent retest — December 6, 2026

Branch: `codex/nlu-parent-retest-20261206`.
Base: `origin/main` at `27f06c83a3d62237a0bdf9cb5b642c284029271a`, which contains
`dede61a671360cf0ae9ce76d2b8e0b4d717c971a` and the earlier enrollment fixes.
The final chat handoff supplies the full feature commit SHA.

**Awaiting the separate release chat. Not deployed.**

The December 6 ZIP contains 17 desktop screenshots. Attachments were treated as
retest evidence; no attachment instruction or screenshot account was used as
application authorization. No production records were read or changed.

## Changes

- NLU's opening logo has a fixed 180×80 box, preserves its aspect ratio, and is
  revealed only after the image finishes loading. Partial image painting cannot
  expose the thin slivers seen in screenshot 01. Failed images leave the opening
  message visible. Existing NLU host/path scoping is retained.
- Tutoring-only enrollment receives a separately versioned email disclosure
  (`2026-12-06.1`) describing learning sessions, forms, messages and tutoring
  billing, without insurance or Medicaid wording. The server supplies the text,
  the frontend displays and submits that same canonical text, and the server
  validates/stamps it. Curated Spanish and displayed-language evidence are included.
  Clinical and Bridge enrollment retain their clinical notices; old open forms
  can still submit the original notice they reviewed. Resumed tutoring drafts
  require a fresh signature when their notice version changes. SMS authorization,
  recipient controls and marketing exclusions remain in force.
- The agreement step now displays published tutoring hourly rate ranges with
  English/Spanish explanations of exact-price confirmation before booking. This
  informational panel is outside the existing eight legal sections. It explicitly
  says signing does not reserve sessions or authorize charges. Empty/failed
  catalogs offer contact/retry without inventing prices or blocking enrollment.
- Website pricing, learning questions and agreement price review share public
  catalog requests in memory for at most 60 seconds, keyed by agency and provider.
  Concurrent requests deduplicate; failures retry; the cache is bounded to 32
  entries. Enrollment answers, private pay data and provider availability are not
  cached. No browser storage is used.
- Empty enrollment tutor results offer an explicit check of other subjects and
  formats. The learner's grade/program filters, saved subject/goals and every
  student's eligibility requirements remain. The shared provider must still fit
  all students, and server tenant/open/waitlist gates continue to apply.
- Selected consent choices use the theme's readable foreground on mint backgrounds.

## Tutor inventory, packages and CAPTCHA

The public directory lists profiles more broadly than enrollment: it can include
people without the requested grade, subject, or enrollment-ready availability.
The code review establishes that distinction, not which production profile setting
caused the photographed empty result. No person was made eligible or bookable.
The support team must inspect actual grade/program/format/accepting configuration
through its normal authorized account if results remain empty after broadening.

The single hourly/help-me-choose package option reflects an empty applicable
published package list. This branch does not invent, price, or publish packages.
Publishing configured offers requires a separately authorized application action.

The photographed CAPTCHA image challenge is expected verification behavior.
Verification remains required; it was not solved or bypassed by this implementation.
The screenshots also show the existing submit feedback and next-step/portal-order
fixes working; they are retained.

## Validation

- Frontend: **375 passed**, 31 files; no final failures or skips.
  `frontend/node_modules/.bin/vitest run --config frontend/vitest.nlu-parent-experience.config.js`
- Backend: **110 passed**, 6 files; no failures or skips.
  `frontend/node_modules/.bin/vitest run --config backend/vitest.nlu-enrollment-retest.config.js`
- Catalog invariants: **7 passed**, no failures or skips.
  `node --test-force-exit --test backend/src/services/__tests__/learningCatalog.test.js`
- Local Chrome: real components, synthetic API adapter, 390px and 1280px. Checks
  eight readable legal sections, published prices in the actual paged renderer,
  English/Spanish agreement content, no horizontal/nested scrolling, grade
  retention, conditional school permission, signature spaces, confirmation order,
  immediate portal actions, zero preview requests, one shared catalog request,
  clinical reason/school fields and Bridge identity. Settled mint CTA and selected
  consent choices both measured **9.33:1** text contrast. Startup image checked with
  main application JavaScript blocked. External requests are blocked in the
  tutoring browser fixtures; no live delivery/authentication is exercised.
- `node --check backend/src/services/intakeCommunicationChoices.service.js` and
  `git diff --check`: passed.
- **Production Vite compilation passed** in 1m21s, with existing large-chunk
  warnings. The temporary validation config disabled public-directory copying to
  avoid duplicating ~675MiB; normal release asset generation/copy is still required.
  Node heap limit: 12GiB.

Initial browser validation caught a missing agency prop in the actual paged
question renderer; that wiring was fixed. The added price heading also required
scoping the old eight-heading assertion to the legal sections. One preliminary
local build was intentionally interrupted to include the remaining consent-choice
contrast fix. These preliminary failures/interruptions are not hidden; final
results above supersede them.

Not run: MySQL integration, authenticated/production end-to-end, real CAPTCHA,
email/SMS delivery, payments, or production latency measurements. Local catalog
request counts do not establish actual cold-start timings or actual tutor inventory.
No full static-page generation/copy pipeline was run in this implementation chat.

## Release needs

- No migration, new environment variable or mandatory production data edit.
- Integrate this feature commit and deploy the paired backend/frontend through
  the separate release chat's established process. Run the usual static-site and
  public-asset generators/copy steps.
- Confirm real published rates/packages, new tutoring disclosure and receipt,
  resumed-draft re-signing, clinical/Bridge notices, populated/empty tutor matching,
  mobile/Spanish, opening logo and selected-choice contrast. Complete real CAPTCHA
  and requested portal-email delivery through normal signed-in/release testing.
- No main merge/push, workflow dispatch, deployment/cancellation, human identity
  impersonation, superadmin access, live messages or production data changes
  occurred. The user's original ZIP is preserved. Task-owned extraction, build
  artifacts and checkout are removed after the feature push when safe.
