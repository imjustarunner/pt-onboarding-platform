# Crisis & Emergency Response — interactive course design

## What this course is

This is a presentation upgrade to the existing ITSCO `crisis-response-guide`, using the complete source export supplied with the development ZIP. It is the second example of turning an existing guide into a more engaging learning experience in the shared PlotLine player.

The package preserves every source section and the entire original question definition. It adds a teaching layer: five chapters, four decision explorations, three orientation slides and one editorial illustration. New teaching material is explicitly marked `provenance: "proposed"` and needs content review before publication.

The course retains **20 source sections, 11 required readings and eight existing reflections**. The nine other source sections stay accessible as optional reference. Completion remains reflection-based. There is no new passing score, graded attempt, retry limit, acknowledgment or professional credential.

## Learner experience

The first activity is a short situation with a choice: immediate danger has already been identified, and a colleague is opening an app message. The learner explores what should happen next, receives feedback grounded in the supplied source, and can inspect other choices. The exercise then leads into the complete original Immediate response section and the existing reflection question.

This opening gives the source reading a purpose. It does not ask the learner to diagnose a person or decide whether a real situation meets a clinical threshold. The circumstances are stated in the practice prompt, and the clinical and legal procedure remains in the unchanged source.

Later decisions address three different distinctions: a signature versus a clinical assessment; an address on file versus a remote client's actual location; and a contact attempt versus an accepted handoff. Each is followed by or linked to its relevant source section.

## Chapter map

| Chapter | Source sections, in presentation order | Existing reflections | New optional teaching |
| --- | --- | --- | --- |
| **Ready to respond** | `immediate-response`; `preparation-and-roles`; `company-response-context`; optional `intake-and-confidentiality`, `contacts-and-readiness` | `immediate`, `role` | Opening decision exploration; three orientation slides |
| **Stay within your role** | Optional `recognizing-concerns`; `suicide-risk`; `safety-planning`; optional `threats-to-others` | `promise` | Signed-plan decision exploration before the original safety-planning section |
| **Respond where the client is** | `on-site-emergency`; `remote-emergency`; `evaluation-and-transport` | `remote`, `hold` | Remote-location decision exploration before the original remote procedure |
| **Keep reporting responsibilities clear** | `reporting-children`; `reporting-adults`; optional `report-information` | `child`, `adult` | Original source and existing reflections; no additional reporting rule |
| **Confirm the handoff** | Optional `handoff-and-follow-up`; `documentation`; optional `billing-and-work-time`, `staff-support`, `references-and-updates` | `record` | Handoff decision exploration; editorial support illustration |

The source book retains its original section order and all original section objects. The lesson map provides a separate learning sequence; it does not rewrite the source book or alter its required-section list.

## Source map for new teaching material

| New block | What the learner explores | Supporting source slugs |
| --- | --- | --- |
| `first-action` | Emergency action in a situation explicitly described as immediate physical danger; an app reply or form must not become a prerequisite | `immediate-response` |
| `signature-and-assessment` | A saved signature records participation; it does not create assessment authority or replace qualified assessment and follow-up | `safety-planning`, `preparation-and-roles` |
| `remote-location` | Directing help to the actual location; retaining callback/disconnection planning without a rigid rule that prevents an emergency call | `remote-emergency` |
| `confirmed-handoff` | Confirming accepted responsibility; keeping records in authorized channels rather than treating voicemail or shared-task visibility as a handoff | `handoff-and-follow-up`, `documentation` |
| `response-orientation-slides` | A three-card overview of urgent action, role boundaries and a confirmed next step | `immediate-response`, `preparation-and-roles`, `handoff-and-follow-up` |
| `coordinated-support-illustration` | The visual theme of staff coordination and support | `staff-support` |

Each decision option has its own stable ID, explanation and source slug. Options use `affirm` or `redirect` feedback tones to communicate the reasoning; these are presentation states, not grades. The decision explorations do not write new assessment attempts, add required answers or change the eight existing reflection questions.

## Illustration and media

The package references `/assets/plotline/learning/crisis-support-illustration-v1.png`. Its alternative text describes an editorial illustration of two colleagues coordinating support in a quiet workplace. Its caption identifies it as proposed learning imagery rather than a clinical assessment or procedure diagram.

The asset is included once in the course sequence, before the optional staff-support section. The review may also use it in the course introduction. Ship the asset at the referenced app path when integrating the package. The learning interactions remain understandable without the image.

No new video is necessary for this course. A video, timed captions or transcript should be added only if there is a useful approved demonstration to show. The source's existing external references and review dates are retained; the redesign does not claim that those references were revalidated or updated.

## Completion and saved history

The package uses `release.kind: "new_version"`, retains `existingTrainingKey: "crisis-response-guide"` and declares `inProgressPolicy: "preserve_pinned"`. Its `packageVersion: "1.0.0"` is the first packaged presentation, not a claim that the existing source course or learner history is new.

The source's historical `passingScore: 100` remains in the unchanged definition. The package's explicit completion mode and current Guide Learning behavior remain reflection-based: read the 11 required source sections and submit the eight original reflections. Supplemental choices, slides and illustrations cannot make that rule stricter.

New starts can use the published interactive edition. Existing enrollments retain their saved edition, attempts, readings, responses and completion records. A later request to require new learning for existing employees should use the authorized assignment workflow; it should not mutate those records through a presentation update.

## Review decisions

The content needed for the original course is already available. Remaining editorial review concerns the new teaching layer:

- Accept or refine the four practice situations, feedback and takeaways.
- Confirm the chapter names and learning objectives.
- Review the proposed 35-minute display estimate. It is not a required minimum, a paid-time credit or a guarantee of completion time; optional references may extend the visit.
- Confirm the illustration and its placement.

No new clinical policy decision has been filled in. Existing source statements, legal wording, required readings and original questions remain unchanged. Before publication, the application's authorized reviewer should compare this package with the intended current source edition, review the proposed teaching layer and publish through the staged package workflow.

## Verification

`source-export.unchanged.json` preserves the supplied full export. `content-provenance.json` records its fingerprint, all 20 section hashes, unchanged identities and the source map for new teaching.

Run the dedicated fidelity checks from the handoff root:

```bash
node modules/crisis/verify-crisis-content.mjs --json verification/crisis-content-results.json
```

These checks verify content preservation, complete presentation coverage, referenced source slugs, optional supplemental blocks and unchanged completion settings. The app's package validator, component tests and integration tests separately verify rendering and persistence behavior.
