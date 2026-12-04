# Import a training ZIP in PlotLine

Open **Workspace → PlotLine Learning** from the Superadmin workspace bar or from the Superadmin dashboard. The direct route is `/learning-admin` on the signed-in app host. Administrators with access to an organization can also open the existing importer from Courses & Learning Paths.

1. Choose the original ZIP in **Training ZIP**. The review shows each recognized course's title, version, matching organization name, slug and numeric ID. Resolve any ambiguous organization and select **Revalidate ZIP**. Exact matches use the application's training tenant aliases and the active organization registry.
2. Review the validation results and select **Stage selected**. Every selected course receives its own result. The action creates review drafts only. A matching draft or published edition can be reopened, and a conflicting hash for an existing edition requires a new version. The application checks the authorized organization and validates the current registry again during staging.
3. Select **Review draft** for an employee-perspective preview using the regular lesson player. The preview runs without recording employee progress, training time or completion. To return later, select the organization and use **View saved editions**.
4. From the individual preview, publish the exact edition after reviewing the course and any required policy approval. Assign published training through your existing employee training workflow. Grouping courses in a ZIP has no effect on assignments.

Single-file JSON import remains available. Course content, version updates and compatible media use the importer after the initial paired application release. New interaction types and changes to the importer follow the code release process.

## Onboarding and On-Demand

Publishing an imported edition makes it available in its organization's **My Learning → On-Demand** library. Staff can revisit that course through an optional practice record.

To require the course for onboarding, open **Onboarding library → Review learning**, preview the published course and select **Approve this version**. In the job editor, open **Pre-hire & onboarding packages → Onboarding** and choose **This job** or **All jobs**. Under **Company guides**, set the imported course to **Required**, then save the job or the all-jobs defaults. The promotion-to-onboarding dialog also provides a requirement selector for the individual hire.

Imported courses use the same organization scope and review gate as the existing guides. New course editions require review again when the organization has enabled onboarding content review. Already-started hires use their saved packet, and stored course editions continue to supply their existing completion records.

The onboarding connection adds no migration or feature flag. Validate it through the ordinary onboarding selection and promotion entry points after the paired release.

## ZIP format

- Include ordinary `plotline.training-package/1.0` or `plotline.training-package/1.1` JSON editions. Each edition specifies `target.tenant`, `target.documentKey`, `packageId` and `packageVersion`. Keep the registered package identity for revisions and use `new_version` with an incremented version.
- The archive can contain a root folder, course folders and supporting review material. The importer reads course JSONs and resolves only media explicitly referenced from supported media/resource fields. The supplied expansion handoff works as packaged.
- Use app-relative references such as `/bundle-media/media/intro.mp4` and `/bundle-media/media/intro.vtt` for files in the archive. Paths are relative to the ZIP root or the course archive's outer folder. Use simple names with hyphens. Supported bundled types are PNG, JPEG, WebP, MP4, WebM, PDF resources and WebVTT captions. Existing external URL references continue to work under the package contract. Video still requires captions or a transcript.
- Limits are 28 MiB compressed, 96 MiB declared uncompressed, 600 entries, 40 editions, 2 MiB per course JSON and 20 MiB per referenced media file.

## Release verification

Use the paired frontend/backend deployment process. The ZIP importer shares `TRAINING_PACKAGE_IMPORT_ENABLED` and the registry/checkpoint schema from migration `1927`. The bundle change adds no migration or new flag. Bundled media uses the application's existing private storage bucket with create-only content-addressed objects and signed reads from authorized previews and learner records. Confirm that the serving identity can create/read these objects and generate signed URLs. For video with bundled WebVTT captions, confirm the bucket CORS policy permits the application origin to read the signed video and track.

In a signed-in test environment, start from a tenant workspace and check **Superadmin dashboard** and **PlotLine Learning**. Import a ZIP with two test organizations and a small image, video, and caption. Confirm both scoped drafts appear, the employee preview renders each, an identical retry returns the same drafts, and employee discovery changes only after individual publication. Test an account limited to one organization and verify it cannot stage or open the other organization's edition. Verify individual JSON import and an existing learner's pinned edition.
