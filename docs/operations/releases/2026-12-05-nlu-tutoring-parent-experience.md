# NLU tutoring parent experience — screenshot follow-up

December 5, 2026, America/Denver.

Branch: `codex/nlu-tutoring-parent-experience-20261205`.
Base: `origin/main` at `6ad20c22910702a29323901f66c0efc6e5e9c310`.
This base already contains the prior enrollment retest commit
`5846cbc93819553bbf060ceb8f1b9d0562a7b322`.
The final chat handoff records the exact full feature commit to integrate.

**Awaiting the separate release chat. Not deployed.**

The 17 screenshots in the December 5 tutoring-parent ZIP were reviewed as evidence.
No image or archive was uploaded into the application, and no instructions implied
by attachment filenames were executed against application records.

## Findings and implementation

| Screenshot area | Change or verified behavior |
| --- | --- |
| 01: blank initial loading screen | The NLU startup screen now displays the NLU logo and an opening message before application JavaScript loads. Scoped to NLU hosts/public paths. |
| 02–03: price and getting-started information buried/missing | Home and Tutoring now link from the hero to a visible pricing/start overview. It explains three practical steps and renders fee ranges from the existing public learning catalog, with links to tutors/availability. Empty or failed catalogs offer team contact and retry; no prices are invented. |
| 04: “Opening your workspace” during public enrollment | Join routes now render their public view without importing/mounting the employee workspace. Existing direct intake rendering remains independent. Authentication/route guards are unchanged. |
| 05–06: pale controls that appear unavailable | Button text is selected for the actual brand background; form headings/secondary controls use readable brand text. The mint primary color itself is retained. The active mint buttons measured 9.33:1 text contrast in Chrome. |
| 07: learning form | Required grade remains persisted; the required marker now stays inline with its label instead of pushing the grade select out of alignment. |
| 08: tutor selection | An unspecified learning format previously requested VIRTUAL even when the UI said Either/Discuss. It now requests ALL, and explicit modality changes synchronize learning format and refresh matching results. Grade/subject/program filters and server availability rules remain in place. Empty tutoring results offer “Let our team match a tutor,” and a filtered name search can be cleared. |
| 09: communication wall of text | Tutoring email/text disclosures are expandable while the choices remain prominent. Choosing texts automatically exposes the full texting terms. Existing disclosure text, signature requirements, saved consent data, and opt-in defaults are preserved. New form text has curated Spanish. |
| 10: duplicate optional label | The upload caption shows “optional” once. |
| 11: agreement inner scroll | The existing eight sections now use normal page scrolling; there is no nested scroll box. Acceptance and signature remain separate and required. |
| 12–14: permissions and submission | Explicit optional media/school choices and the existing pending-submit protection/status remain covered by regression checks. |
| 15: confirmation | Success and receipt details precede next steps and portal setup. The new follow-up panel explains review, tutor/schedule/price confirmation, and portal use. Known-agency portal actions are available immediately, without an automatic portal-preview request or preparing spinner. Setup email is requested only by clicking its button; failures remain retryable. |

No provider was made eligible by bypassing availability, grade, subject or program
rules. Actual tutor inventory/configuration was not inspected through an application
account. A genuinely empty published list still needs the team's normal matching
workflow or authorized configuration review.

## Validation

- **367 frontend tests passed**, 29 files; no final failures or skipped tests.
  `frontend/node_modules/.bin/vitest run --config frontend/vitest.nlu-parent-experience.config.js`
  Includes clinical provider-selection regressions, public/private app boundaries,
  tutoring format requests, completion order, consent expansion, published-fee
  handling, portal retries, and existing enrollment/language behavior.
- **Local Chrome passed at 390px and 1280px**, using real components and synthetic
  API responses. Checked normal page scrolling, no horizontal overflow, first grade
  retention, English/Spanish agreement content, school permission fields, typed
  signature spaces, immediate portal actions with zero preview requests, completion
  order, published pricing, and the hero anchor. Also checked Bridge identity and
  the clinical essential-only care-reason path.
- Checked the NLU startup logo with application JavaScript deliberately blocked.
- Checked active mint CTA contrast in the form and join chooser: **9.33:1**.
  `node frontend/scripts/check-nlu-enrollment-retest.mjs`
- **Production Vite compilation passed**, 12GiB Node heap. Public-directory copying
  was disabled in a temporary validation config to avoid duplicating 675MiB of
  static assets. The normal release's static-site generation/copy pipeline remains
  required. Existing warnings about large chunks remain.
- `git diff --check`: passed.

Initial checks found stale portal expectations, missing sparse image assets,
missing communication data in the minimal test fixture, and a real shared CSS rule
that forced white text onto pale buttons. Those issues were corrected; the browser
contrast check then passed against the rendered result.

Not run: production or authenticated application end-to-end tests, DB integration,
real Google CAPTCHA, live email/SMS, Stripe, or production latency measurements.
This follow-up changes frontend presentation/request behavior only. Local adapter
checks do not establish actual delivery, provider inventory, or cold-network timing.

## Release requirements and data scope

- No migration, new environment variable, or production data edit is required.
- Numeric website prices depend on the existing published learning catalog. If it
  contains no fee schedule, the site asks the family to contact the team. Publishing
  or changing rates is a separate authorized application-data action.
- Integrate this exact feature commit and use the established paired backend/frontend
  release process. Run the normal website/static-asset generators in that process.
- Verify the public NLU home and Tutoring page, direct join, a new tutoring enrollment,
  both modality choices, empty and populated tutor results, completion order, and a
  requested setup email through normal authorized release testing. Check mobile,
  Spanish form text, real CAPTCHA, and actual network timing.
- No main push/merge, deployment dispatch/cancellation, application impersonation,
  superadmin work, production record cleanup, or live messages occurred in this chat.

The final chat reports cleanup of the task-owned checkout, extracted evidence copy,
cache/build artifacts and available space. The user's original ZIP remains intact.
