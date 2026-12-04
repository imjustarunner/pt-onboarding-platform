# Reusable training module contract — v1.0 and v1.1

**Supported schema identifiers:** `plotline.training-package/1.0` and `plotline.training-package/1.1`  
**Runtime engine:** the application's existing `guide_learning`  
**Exchange file:** UTF-8 JSON, at most 2,000,000 bytes  
**Structural schemas:** `contracts/plotline-training-package.v1.schema.json` and `contracts/plotline-training-package.v1.1.schema.json`  
**Authoritative validator:** `repo/backend/src/training-packages/contract.js`

This format gives PlotLine a reusable, reviewable course package while retaining its existing Guide Learning enrollments and learning APIs. It is intentionally not a universal LMS format. Graded Block LMS content, SCORM/xAPI, new signatures/acknowledgments and learner-state migration must not be encoded as if they were supported here.

Schema **1.1** adds the optional `decision_explorer` shared component: a source-linked practice situation with selectable responses and authored explanations. Schema **1.0** and its original JSON Schema remain unchanged and accepted. A package that declares 1.0 cannot use a 1.1-only block. The backend selects its allowed vocabulary from the declared schema version; it never silently upgrades an imported file. The validation CLI reports the selected schema file.

Deploy the updated validator and shared renderer together before importing 1.1 packages. This extension uses the existing package registry and checkpoint tables; it requires no additional database migration beyond the previously documented registry/checkpoint migration. A changed presentation still needs a new package version and review. Existing assigned editions remain pinned.

## Package shape

| Property | Meaning |
| --- | --- |
| `schemaVersion` | Explicit `plotline.training-package/1.0` or `plotline.training-package/1.1`. Other structure versions are rejected. |
| `packageId` | Stable, lowercase package identity. Keep it across editions. |
| `packageVersion` | Monotonically increasing `major.minor.patch`; numeric components must be safe integers. A different draft at the same version is rejected. |
| `target.engine` | Literal `guide_learning`. |
| `target.documentKey` | Existing Guide Learning training key or a new stable key. The ITSCO pilot retains `mandated-reporting-sop`. |
| `target.tenant` | Canonical brand key (`itsco`, `nlu`, `isi`) or exact agency slug for another organization. The receiving authorized agency still determines actual scope; this field does not grant access. |
| `metadata` | Display title, description, audience, objectives, estimated minutes and tags. These are reviewable teaching/presentation metadata. |
| `source` | Source label, optional full export commit SHA, provenance status and source/approval notes. |
| `book` | Exact source section HTML and metadata. Exported database version IDs are informational only. |
| `definition` | Existing Guide Learning definition: required section identities, questions, answers, explanations and source hashes. |
| `presentation` | Ordered lesson groups and content blocks. Every required source section and reflection must appear once. |
| `resources` | Named safe references to webpages, PDFs or downloads. No automatic media fetch/upload occurs. |
| `completion` | Reflection mode; every required reading section and every response required; no new acknowledgment. |
| `release` | `new_training` or `new_version`, stable existing key where applicable, change summary and `preserve_pinned` impact policy. |

The real pilot and the smaller next-training example demonstrate this complete structure. Use those as templates; do not use a partial pseudocode object as an import file.

## Source and approval status

`source.approvalStatus: "source-preserved"` means the package claims to preserve the supplied source, not that the author is allowed to approve policy. For a source-controlled existing guide, the app compares all source section slugs, titles, original HTML, readiness states, required reading and question/answer/feedback content with the current source. A mismatched package is rejected.

`source.approvalStatus: "proposed"` labels newly authored content requiring review. For a new training, or a revised package-created training, publication requires explicit `policyReviewAccepted: true` in addition to general preview review. The server stores that decision, exact package hash and authorized reviewer identity. It does not silently convert a proposal into an existing approved company policy.

Policy and question changes to an existing source-controlled company guide use the existing document publication/training-review workflow first. Create a package from the resulting current source. This keeps the learning course and official reference source consistent.

Keep proposed chapter labels, timing estimates and objectives clear in `source.notes`. Supplementary text, callouts, images, video, slides and decision explorers must declare `provenance: "proposed"`; the import file cannot certify its own additions as approved. Approval is a recorded action in the app.

## Book and reading identity

`book.sections` keeps each original `slug`, `title`, `content_status: "ready"` and `body_html`. Additional existing source metadata such as ordering and parent slugs can remain. Every required section must exist, and each question's `sourceSlug` must point to an included section.

`definition.sectionHashes` must cover every required section and question source. Each hash is SHA-256 of the exact UTF-8 `body_html` string. The validator recomputes it. Empty or incomplete hashes cannot claim an unchanged source edition.

The strict importer accepts a small HTML vocabulary for source text: paragraphs/headings, lists, emphasis, links, simple tables, blockquotes, code and a few plain structural tags. It rejects executable elements, scripts, styles, event handlers, malformed tags, comments, SVG/MathML, unquoted attributes and unsafe links. It rejects unsafe source rather than rewriting approved wording. Use the shared image/video blocks for media instead of embedding custom HTML widgets. The Vue renderer also sanitizes displayed HTML.

Safe media URLs use HTTPS or an app-relative path. Source/resource links may also use HTTP, mailto, tel or a fragment as appropriate. Protocol-relative URLs, credentials in URLs, control characters and backslashes are rejected. URL validation does not guarantee availability or licensing; the reviewer checks those references.

## Supported shared content types

| Type | Required content | Behavior and completion |
| --- | --- | --- |
| `source_section` | `id`, `type`, `sourceSlug` | Renders the exact original source, paginated by the shared lesson renderer. Reading completion saves the original section slug. It must not replace policy with an AI summary. |
| `reflection` | `id`, `type`, `questionId` | References the existing question definition. Choice feedback is retrieved through the existing reflection endpoint. It is practice/reflection, with no pass/fail score. |
| `text` | `id`, `type`, `text`, `provenance: "proposed"`; optional `title` | Plain text teaching content. No executable HTML. Adds no independent completion rule. |
| `callout` | Same as text; optional `tone` of `info`, `tip`, or `important` | A visible explanation or reminder. It cannot override required policy wording. |
| `image` | `id`, `type`, `url`, meaningful `alt`, `provenance`; optional `caption` | Shared image presentation with a text alternative. Media remains a reference. |
| `video` | `id`, `type`, `url`, `title`, `provenance`; `transcript` or `captionsUrl` | Shared video presentation. Provide a plain-text transcript or caption file reference. The v1 package does not add a watch-percentage completion rule. |
| `slides` | `id`, `type`, `provenance`, `slides[]` | Each slide has `title`, `text`, optional `imageUrl` plus `imageAlt`. Uses button/keyboard navigation, without drag-only interaction. |
| `decision_explorer` — **1.1 only** | `id`, `type`, `provenance`, `title`, `context`, `prompt`, 2–4 `options`, `takeaway` | Optional practice with source-linked explanations and a compare-all text alternative. No grade, required response, attempt record, or completion credit. |

One `presentation.lessons[]` entry looks like:

```json
{
  "id": "recognize-and-act",
  "title": "Recognize & act",
  "sectionSlugs": ["safety-and-purpose"],
  "blocks": [
    { "id": "safety-and-purpose-source", "type": "source_section", "sourceSlug": "safety-and-purpose" },
    { "id": "emergency-reflection", "type": "reflection", "questionId": "emergency" }
  ]
}
```

Block, lesson, question and resource IDs must be stable and unique within the package. Every required source and every question must have an explicit presentation reference. Optional reference sections may also appear; the original `requiredSections` list controls completion. Reordering presentation does not reorder the stored answer array: answers are still submitted in the existing `definition.questions` order.

New drag/drop activities, multi-step branching simulations, sortable exercises, surveys, multi-select scoring or document signatures require a new validated contract type and a shared accessible renderer before they can be imported. A package containing an unknown block is rejected instead of displaying an empty placeholder.

## Decision exploration in schema 1.1

Each option has a stable lowercase `id`, a visible `label`, `feedbackTitle`, `feedback`, `sourceSlug` and `feedbackTone` (`affirm` or `redirect`). Option IDs are unique within the activity. Every source slug must identify an included book section; the app opens that exact source through the shared source dialog. All activity copy is plain text. HTML markup, unknown fields, scoring fields and required-activity flags are rejected.

Limits are 250 characters for activity/feedback titles, 4,000 for context, 1,500 for the prompt, 1,200 for each option label, and 3,000 each for feedback and takeaway. An activity contains 2–4 options. These bounds keep authoring reviewable and prevent a package from introducing executable interaction code.

```json
{
  "id": "source-navigation-practice",
  "type": "decision_explorer",
  "provenance": "proposed",
  "title": "Find the source behind a response",
  "context": "You want to review the source wording while exploring a fictional training situation.",
  "prompt": "Which action helps you check the explanation?",
  "options": [
    {
      "id": "open-source",
      "label": "Open the linked source section.",
      "feedbackTitle": "Compare with the original wording",
      "feedback": "The source button opens the preserved section for review.",
      "sourceSlug": "existing-source-slug",
      "feedbackTone": "affirm"
    },
    {
      "id": "use-summary-alone",
      "label": "Rely only on the activity summary.",
      "feedbackTitle": "Keep the source close",
      "feedback": "Proposed teaching copy supports the source; required reading remains part of the course.",
      "sourceSlug": "existing-source-slug",
      "feedbackTone": "redirect"
    }
  ],
  "takeaway": "Use the original source when you need the exact wording."
}
```

This is a shape example, not a complete importable package. Replace its source slug with a real included section and author the situation from that source.

The renderer keeps exploration choices local to the activity. The course can save its position as `block:<block-id>` using the same revision-bound checkpoint. Choosing an option does not mark a source section read, answer an existing reflection, add a quiz attempt or create a score. Required reading and reflection remain controlled solely by the original `definition.requiredSections` and `definition.questions`. Returning to the activity may reset its optional exploration choice; durable learner completion and source feedback retain their existing behavior.

All practice feedback is part of the published presentation, deliberately available for exploration and comparison. Existing reflection answer keys still follow their original server-feedback contract. `feedbackTone` controls presentation, not assessment results.

## Questions and feedback

Guide Learning currently accepts 3–12 questions. Each question has:

```json
{
  "id": "stable-question-id",
  "prompt": "A source-grounded situation and question.",
  "options": ["First option", "Second option", "Third option"],
  "correctAnswer": 1,
  "explanation": "The source-grounded reason for the suggested response.",
  "sourceSlug": "source-section-slug",
  "choiceExplanations": ["Optional feedback for option 1", "Optional feedback for option 2", "Optional feedback for option 3"]
}
```

The authored option order and answer index are preserved. Choice-specific explanations, if provided, must match the number of options. Learner detail omits the correct answer and explanations until the server returns reflection feedback. An admin-only draft review can inspect the complete answer key.

The historical `passingScore: 100` in some supplied definitions is retained in the raw pilot for source fidelity. It is not a new gate. The runtime already operates in reflection mode and removes that score from the learner payload. A learner who selects a less suitable response receives the source-grounded explanation; this does not create an unsuccessful graded attempt.

## Completion, versions and learner impact

The supported completion object is:

```json
{
  "mode": "reflection",
  "requireAllReading": true,
  "requireAllResponses": true,
  "acknowledgment": null
}
```

The pilot has no required acknowledgment in the supplied source. No signature, assessment pass score or extra policy attestation has been invented. For a future training that needs graded passing or an acknowledgment, use/extend the existing Block LMS contract deliberately; this Guide Learning importer rejects such a package.

| Release | What it does |
| --- | --- |
| `new_training` | Requires an unused training key/package identity for the authorized agency. Publication makes it available; it does not automatically assign it or change onboarding rules. |
| `new_version` | Requires the same existing key/package identity and a higher version. Existing official guides must match their current approved source. Package-created courses can contain explicitly reviewed proposed revisions. |
| `inProgressPolicy: preserve_pinned` | New starts use the current release. Existing in-progress/completed enrollments retain their exact snapshots and history. |
| In-place migration / forced reassignment | Unsupported in v1. Rejected instead of silently remapping lessons or erasing progress. |

A new explicit assignment after a previous one is complete creates a separate enrollment and preserves the earlier completion. An active assignment is resumed instead of duplicated by a publication. The current source-controlled `requiredTrainingKeys` behavior is retained; the example course's omitted onboarding audience does not make it automatically required.

## Creation and review process

1. Collect purpose, audience, approved sources, employee outcomes, examples/media/resources, desired length and exact assessment/acknowledgment rules. Missing policy decisions stay open questions.
2. Choose whether the course fits Guide Learning reflection mode. If not, identify the missing shared feature before producing an import file.
3. For an existing course, export the current source and definition. Preserve the stable training key, source wording and required content. For a new course, choose a new key/package identity.
4. Build source-grounded lessons and supported presentation blocks. Mark proposed additions. Use question IDs and source section references, not duplicated answer keys inside blocks.
5. Recompute source hashes, validate the JSON Schema, then run the app's local validator. A local pass does not prove company permissions, current source compatibility or media availability.
6. Stage the package in the actual app. Review every lesson, required source, feedback message, resource and proposed addition in the shared player.
7. Publish the exact reviewed hash using an authorized manager account. Review new/proposed source explicitly.
8. Test a synthetic enrollment before assigning employees. Preserve old enrollments and give any new refresher assignment its own request identity.

The reusable content-creation prompt and example package are included in the handoff's module/content-development files. For another organization, author/review that organization's actual source and set its exact target scope; changing only the tenant label is not a valid policy adaptation.
