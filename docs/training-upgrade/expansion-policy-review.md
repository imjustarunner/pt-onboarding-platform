# PlotLine Learning expansion publication decisions

Compared the combined handoff with the handbook, compensation, training and program sources on the Review 2 release baseline `c5432a38f09184e52b64cb827ed16c112fb64706`. Live published revisions, organization overrides, individual pay terms and site settings require authorized application access. The questions below are targeted confirmations for publication. Draft previews can be reviewed first.

| Topic | What the repository establishes | Input needed for this edition |
| --- | --- | --- |
| ITSCO Service Codes | The payroll fallback dictionary classifies H2014, T1017, and 97535 as direct 15-minute units. Handbook material calls for code-specific approval, and the supplied content's 97535 handbook reference classifies it as Clinical Session Rate at 0.25 credit. | For each of these three codes, confirm the authorized uses and effective-dated compensation mapping, or omit the disputed rate and teach the escalation path. For 97535, resolve Clinical Session Rate versus Direct Care. |
| Indirect time and NLU H2014 | NLU's Therapy + Tutoring clarification covers eligible individual and small-group H2014, the applicable category and level, and a separate actual-attendance group supplement. The program schedule uses 10 minutes of indirect allowance per eligible direct hour. The handbook's 20% sick-leave administrative equivalent is a separate figure. | Verify the effective NLU configuration and schedule against the live records. Confirm that the ITSCO Skill Builders “20%” sentence should use the applicable 10-minute paid allowance, or provide the approved ITSCO-specific exception. |
| ITSCO schools and Skill Builders | The school guide and company handbook supply the source-controlled school material. The group moratorium allows approved Skill Builders activity within its authorization. The app's Skill Builders eligibility and school/program links support operational access. | Confirm whether In-School Steps supplements the existing School Practice Guide assignment. Identify any changed consent, safety or escalation contact since the supplied school export. For Skill Builders, identify the written authorization and sites/cohorts it covers, and who signs off facilitator readiness at each site. |
| ITSCO Student Training | The student agreement distinguishes practicum and internship, including direct-entry internship, and describes the transition review. The handoff records the owner's clarification on same-day notes, initial pay processing and Practice-provided intern insurance. | Confirm the mentorship cadence and the person or role who approves independent work or signs off supervision in each setting covered by the course. Supply a current link or contact for those duties. |
| Basics of Counseling | The seven editions share one teaching core. The current Counseling Practice Guide already has its own training identity and completion records. | Confirm each intended organization's clinical audience and whether Basics is optional orientation or a separately assigned supplement. If an organization already uses this expansion edition, retain its existing key and versioning workflow. |

The unlabeled service-code usage extracts can stay out of learner-facing summaries unless an organization and date range can be verified. Media, course duration estimates, captions and relative link checks are editorial or preview acceptance work unless the owner wants to add or change the material. Approved procedures for late work can be linked once identified, with the supplied initial-pay wording preserved in the interim.

## Repository references

- [Payroll service-code fallbacks](../../backend/src/services/payrollServiceCodeDefaults.js)
- [ITSCO compensation and group handbook wording](../../backend/src/content/compensationHandbookClarifications.js)
- [Current handbook revisions and the NLU H2014 clarification](../../backend/src/content/nluH2014ProgramClarification.js)
- [Program service-rate and indirect allowance rules](../../backend/src/content/programServiceRates.js)
- [School handbook source and amendment](../../backend/src/services/companyReferenceContent.js) and [School Support Hours](../../backend/src/content/schoolSupportHandbookAmendment.js)
- [Skill Builders program settings and affiliations](../SKILL_BUILDERS_PROGRAM_AND_AFFILIATIONS.md)
- [Student training agreement](../../backend/src/content/studentTrainingAgreement.js)
