# Kimi enrollment document recovery — November 29, 2026

Awaiting the separate release chat. Not deployed.

Branch: `codex/kimi-enrollment-packet-fix-20261129`.
Base: `2f6eae2c91f8944c41c60379162c990406f2d8e7` (fetched origin/main).
The final release handoff provides the full feature commit SHA.

## Problem and resulting behavior

The supplied screenshots show a clinical enrollment sequence (provider matching,
therapist gender, multiple cities, insurance and safety) on kimicain.com, followed
by an empty Document page saying “No document selected.” The screenshot does not
include the full intake URL; that URL was requested but has not been supplied.
Do not claim the exact original path has been reproduced from these screenshots.

Read-only public checks on November 29 verified that the canonical coaching packet,
`https://kimicain.com/intake/kimi-coaching-enrollment`, currently publishes three
coaching agreement steps (templates 187, 188 and 189), communication choices, and
goals/strengths/progress/accountability questions. Its video, phone and in-person
preferences are separate choices. It has no clinical provider/gender/city picker
or insurance step. Each public agreement HTML endpoint returned nonempty coaching
text. No enrollment, signature, client record, account, email or other production
data was submitted or changed during these checks. The public frontend manifest
reported build `7739ba9098e1dc3b14beeb653be997c68c3879cd`.

Implemented fixes:

- The runner resolves both `templateId` and older `template_id` references, plus
  embedded template IDs, against the packet's published document inventory.
  Spanish editions retain the same source-to-translation mapping. The backend's
  required-signature selection recognizes the same references; unknown IDs do
  not become authorized documents and required agreements remain required.
- An unavailable agreement shows an explicit explanation and retry action instead
  of an unexplained Untitled/blank preview. Retry refreshes only the same packet's
  document inventory and preserves answers, session, position and completion
  state. Previous navigation uses the actual flow position. An HTML agreement
  whose text failed to load cannot be signed by pressing Continue.
- Explicit coaching channels are recognized even if custom messages are missing.
  Public loading, the office-master model, and finalization never load/apply a
  clinical master to an explicitly coaching packet, including when a stale office
  inheritance flag is present. This avoids adding clinical matching, insurance,
  questionnaire and consent screens to the coaching packet. Clinical and learning
  packets continue to use their own existing paths and requirements.
- General enrollment meeting preferences always offer separate Virtual and In
  person choices plus Either. An empty provider result no longer collapses the
  select to Either alone. A preference does not confirm availability or reserve an
  appointment. Kimi's coaching packet uses its own existing meeting preferences.

No migration or environment configuration change is required by this branch.
There are no production data-repair scripts. If the missing full URL identifies
an incorrectly configured existing clinical shell or another entry route, inspect
that specific configuration through authorized access; do not relabel every Kimi
clinical/learning packet as coaching or silently skip required legal documents.

## Validation and limitations

Final automated checks:

- Frontend intake regressions: 176 tests passed in 18 files, including all targeted
  PublicIntake view suites, coaching enrollment, document reference resolution,
  insurance continuation, tutoring, guardians/resume, Spanish fallback, provider
  matching and reusable-signature controls. A final focused rerun also passed all
  9 coaching view tests after adding the Previous-button assertion.
- Backend readiness/access/consent/inquiry regressions: 78 tests passed in 9 files.
  Added checks prove coaching finalization does not create/load a clinical master
  and all three allowed document-reference formats retain required signatures.
- Node coaching and public legal-locale suites: 15 tests passed, including a stale
  office-inheritance flag on an explicit coaching channel.
- JavaScript syntax and `git diff --check`: passed.
- Full `npm run build --prefix frontend` with 8 GiB Node heap: passed, including
  public-site post-build packaging. Existing chunk-size/import-splitting warnings
  remain. Generated output is not part of this feature.

Earlier new tests failed on a case-sensitive “signature” assertion and on an
unrelated no-write expectation in a malformed enrollment fixture. The assertions
were corrected to test signature enforcement and clinical-master isolation
respectively; the final runs above passed. A Python public-read attempt could not
use its local TLS certificate chain; system curl with normal TLS verification
succeeded. No verification bypass was used.

Not run: physical iPhone/Safari, live enrollment or signature submissions, real
client/account workflows, a complete repository test suite, or production
deployment. There is no SQL change requiring a database migration test. The exact
URL used for the supplied screenshots remains an open diagnostic detail.

## Separate release instructions

Integrate this feature with the coordinator's current main and pending handoffs;
do not overwrite the independent support-Group/ticket-routing feature. Record the
final feature/integration SHAs. Run the established paired backend/frontend release
for `ptonboard-dev/us-west3`, services `onboarding-backend` and
`onboarding-frontend`. Deployments belong to the separate release chat.

After release, verify under normal user testing:

1. Open the canonical coaching URL in a fresh tab. Confirm life goals/preferences
   and the three coaching agreements appear, without clinical matching or insurance.
2. Read and sign all three agreements, explicitly applying each signature. Confirm
   completion still rejects missing signatures; saving/resuming retains progress.
3. Simulate an unavailable agreement through controlled non-production testing:
   no blank agreement can be signed, retry recovers text, and previous navigation
   works without losing answers.
4. On a clinical/learning test packet with no providers, verify separate meeting
   preferences remain selectable and no appointment confirmation is implied.
5. When supplied, check the reporter's original full URL and entry link. Do not
   claim that a different clinical packet has become coaching without verifying
   its intended service and tenant configuration.

The temporary checkout, borrowed dependency symlinks, generated bundle and task
logs should be removed after the named branch is committed, pushed and verified.
Preserve the shared dirty checkout, other releases and user artifacts.
