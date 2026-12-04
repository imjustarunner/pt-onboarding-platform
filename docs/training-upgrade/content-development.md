# Content development and pilot review

This handoff uses the existing ITSCO Mandated Reporting course as its pilot. Its policy sections and questions are taken from the supplied application export. The redesign changes how the learner encounters the material; it does not create a new reporting policy, passing score, signature requirement or credential.

## What the supplied content establishes

The upload contains 20 tenant-resolved Guide Learning definitions, seven Block LMS templates, a QA orientation fixture and four read-only reference guides. It does not contain the live database's full set of authored Block LMS courses. A template with an empty video URL is a format example, not a finished video training.

The pilot's stable document key is `mandated-reporting-sop`; its tenant-resolved definition key is `mandated-reporting-sop::itsco`. Keep those identities. Its exported `sourceVersionId: 1` is informational and must not be treated as the production database ID.

| Item | Supplied pilot requirement |
| --- | --- |
| Title | Mandated Reporting · Read & check |
| Audience | ITSCO workforce, as resolved by the existing app |
| Source | `training-content/complete-training-1-mandated-reporting-sop-itsco.json` in the upload |
| Reading | 13 source sections; 12 required |
| Questions | 10 existing scenarios, with stable question IDs and explanations |
| Completion | All required sections read and all required reflections submitted |
| Grading | Reflection mode; no learner pass/fail gate |
| Acknowledgment | None in this guide; do not add a checkbox that implies a new signature requirement |
| Video | None required by the supplied guide |
| Proposed duration | 25 minutes, a display estimate awaiting owner review; not credited time |

The raw definition includes a historical `passingScore: 100`. The supplied running service strips the learner-facing pass/fail framing and completes this guide through reflection. The package preserves that raw field for fidelity while explicitly setting `completion.mode: "reflection"`. A redesign must not accidentally revive a scored gate.

## Proposed course structure

These chapter labels and groupings are new editorial presentation. They need owner review. The source sections remain complete, visible and byte-for-byte unchanged in the package.

| Chapter | Source section slugs | Existing scenario IDs |
| --- | --- | --- |
| Recognize & act | `safety-and-purpose`, `child-reporting-duty`, `recognize-without-investigating`, `third-party-information` | `emergency`, `timing`, `bias`, `third-party` |
| Report & coordinate | `make-and-confirm-report`, `adult-reporting-route`, `company-reporting-context`, `privacy-and-communication` | `prior`, `adult`, `communication` |
| Document & follow up | `documentation`, `billing-and-work-time`, `follow-up-and-support` | `privacy`, `billing` |
| In-school practice | `itsco-school-reporting` | `school` |
| Sources & resources | `references-and-changes` — optional source reference | None |

Each source section is followed by its existing scenario when a scenario exists. A learner can revisit the complete source while reading feedback. The optional references section remains accessible without being promoted to a new completion requirement.

### Proposed learning objectives

After the course, the learner should be able to:

1. Locate the supplied reporting procedure and the source section relevant to a situation.
2. Distinguish the reporting routes and responsibilities described in the supplied SOP.
3. Apply the supplied privacy, documentation and school-coordination guidance to the existing practice scenarios.

These objectives describe the supplied course. They do not assert a new policy or establish professional competence beyond course completion.

## Source preservation and approval boundaries

`modules/pilot/source-export.unchanged.json` is the original full training export. `modules/pilot/content-provenance.json` records its SHA-256 fingerprint, all section hashes, the unchanged required-section set, the question identities and the proposed editorial changes.

The following are preserved exactly in the package:

- All 13 `body_html` strings and section titles, including the optional references section.
- All 10 question prompts, options, correct-answer indices, explanations and `sourceSlug` values.
- The existing required-section list and source hashes.
- The reporting, privacy, documentation, billing, school-coordination and scope wording already present in the source.

The package's `source.approvalStatus: "source-preserved"` means the supplied source was retained. It is not a newly issued compliance approval or a claim that outside sources were revalidated during this UI upgrade. The owner should use the same policy approval process already used for the source course.

Proposed items are restricted to chapter labels, the three objectives, resource-list labels, the time estimate and interface copy. New examples must remain visibly labeled as proposed until accepted. The example course supplied for the next import is entirely draft content; it is not approved policy.

### Why the pilot has no unsuccessful graded attempt

An unsuccessful attempt is meaningful for a graded Block LMS course. It would misrepresent this guide's existing rules. Its review should show a nonmatching reflection choice followed by the supplied explanation, without a failing score. A separate assessment demonstration can show the existing Block LMS score, attempts, remediation and retry rules, labeled as a separate demonstration.

## Media and resources

The upload includes official PlotLine logos, local Sora and Inter font files, product tokens and tenant logos. It also includes landscape and illustration assets and their supplied provenance. The pilot can be visually complete with those assets and its source material; a new video is not a prerequisite.

The archive does not supply actual agency-uploaded training videos, video captions, transcripts or external Google Slides/Forms/Docs content. Template video URLs are empty on purpose. If a future course uses video, request the actual media file or authorized URL, a human-reviewed transcript, caption files with language labels, an accessible text alternative, a poster image if available and confirmation of usage rights. Do not present an empty placeholder as a completed video lesson or award watch credit for it.

Existing source links are listed as resources in the pilot package. Links to `/library?companyDocument=...` are app routes; a downloaded offline HTML file cannot replace the signed-in company library. The review must either explain that limitation or provide a source excerpt already embedded in the review. Production navigation must retain the organization's route context.

The supplied guide metadata also references staff portrait files intentionally excluded from the export. They are not needed for the course player. The redesigned learning experience should not show broken portrait images.

### Optional orientation clip, if requested later

A short navigation clip could introduce the player without rewriting policy. It is not part of the required pilot content. Suggested storyboard:

| Moment | Picture | Draft narration |
| --- | --- | --- |
| 0–8 seconds | Course outline and next action | “Your course is organized into short chapters. Start with the next lesson or return to a section you want to review.” |
| 8–18 seconds | Complete source section | “Read the source material in the lesson. The original procedure remains available as you work.” |
| 18–30 seconds | Scenario and feedback | “Choose a response, then compare your decision with the explanation and the linked source section.” |
| 30–40 seconds | Save state, resume and finish | “Check that your work is saved. Continue returns you to your course, and the completion summary shows what remains.” |

Required production assets would be a screen recording of the accepted interface, approved narration, timed captions and a transcript. Record it after the UI is accepted to avoid documenting controls that change during review.

## Missing decisions for this pilot

The purpose, audience, source material, existing questions and completion rules are available. Do not ask the owner to restate them. The useful remaining content decisions are:

1. Is the proposed 25-minute display estimate appropriate, or should the pilot target a different length? A shorter target cannot silently remove required source material.
2. Are the proposed chapter labels and objectives acceptable?
3. Is an optional orientation video wanted, or should this pilot remain reading plus scenarios?

Publication also requires the application's existing authorized review and confirmation that the supplied source edition is still the intended edition. If the production policy has changed since the export, obtain the newer source instead of overwriting it with this package.

## Repeatable development process for the next training

### 1. Gather only the missing essentials

Start from the user's supplied materials and the current module contract. Ask for missing items that materially affect the course:

| Essential | What to establish |
| --- | --- |
| Purpose and audience | The work problem, learner roles, tenant and prerequisites |
| Sources | Approved policy, exact required wording, current screenshots or software steps, owner and revision |
| Outcomes | What employees should be able to do after learning |
| Examples | Representative situations, common mistakes and appropriate feedback |
| Media and resources | Files, usage rights, captions/transcripts, resource links and access constraints |
| Length | Approximate target and whether it is flexible |
| Completion | Required reading, practice vs graded assessment, passing score and attempts if applicable, exact acknowledgment wording if any |
| Release impact | New training, a new edition, and whether current learners need a separate reassignment |

Do not invent missing statutory rules, organization policy, passing thresholds, retry caps, signatures or payroll requirements. Record a specific open decision and keep the package in review.

### 2. Develop the content

Map each outcome to a lesson and a useful interaction. Policy material benefits from exact source reading and decisions grounded in that source. A software walkthrough benefits from short steps, annotated screenshots and practice tasks. Judgment-based material benefits from plausible choices, choice-specific explanations and a clear link back to the source. Do not add interaction merely to create clicks.

Keep approved wording intact. Place new summaries, scenarios and explanations in an identifiable proposed layer. For every question, write the intended response, a useful explanation and a source reference. A reflection does not need a passing score. A graded assessment needs server-enforced rules supported by the selected engine.

### 3. Assemble and validate

Use `plotline.training-package/1.1` for decision explorations (1.0 remains supported for its original types), stable source and question IDs, explicit tenant scope and the supported block list in the contract. The included `modules/examples/learning-workspace-orientation.v1.0.0.json` is a small complete draft that can be copied and edited. Its three sections and three questions meet the current Guide Learning shape.

Recompute section hashes when authored source text changes. A changed hash is a new source edition, not permission to overwrite an active enrollment. Keep new-version packages tied to the existing document key and use `preserve_pinned` for in-progress learners. A material update that existing learners must take should create new assigned work through the application's assignment workflow.

### 4. Review, publish and verify

Generate the interactive preview from the package and shared player. Review the content, visual hierarchy, required actions, feedback, resume behavior and failure states. Use the staged import workflow and the exact package hash for authorized publication. Imported content should be reviewable before it becomes available to learners.

After integration, verify that a new learner receives the new edition, an in-progress learner resumes their pinned edition, old attempts and completions are still visible, and unauthorized users cannot publish or access another tenant's content. A published new course is available for assignment; it should not silently become required for all employees.

## Content verification

Run `node modules/verify-content.mjs` from the handoff root. This checks the pilot against the unchanged source export, validates every section hash, checks required reading and scenario coverage in the presentation, and confirms that the example remains explicitly proposed.

The backend validator and integration tests cover additional package, permission and persistence rules. Content fidelity checks do not replace a real database integration run or a policy-owner review.


## Review 2: interactive guide development

Michael clarified that the priority is the existing guide-based catalog. Crisis & Emergency Response is the second rebuilt course, with its complete source preserved and proposed choices, feedback, slides and an illustration. See `learning-design-direction.md` and `modules/crisis/course-design.md` for this repeatable design approach. The shared decision activity is optional, unscored and has a text comparison alternative. The original reading/reflection completion model remains authoritative.
