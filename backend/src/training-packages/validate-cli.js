import { readFile } from 'node:fs/promises';
import { validateTrainingPackage, packageHash, PACKAGE_SCHEMA_FILES } from './contract.js';

const filename = process.argv[2];
if (!filename) { console.error('Usage: npm run validate:training-package -- /path/to/package.json'); process.exitCode = 1; }
else {
  try {
    const p = validateTrainingPackage(JSON.parse(await readFile(filename, 'utf8')));
    console.log(JSON.stringify({ valid: true, schemaVersion: p.schemaVersion, schemaFile: PACKAGE_SCHEMA_FILES[p.schemaVersion], packageId: p.packageId, packageVersion: p.packageVersion, packageHash: packageHash(p), target: p.target, sections: p.book.sections.length, lessons: p.presentation.lessons.length, reflections: p.definition.questions.length, note: 'Structure/content validation only. Agency permissions, existing identity/source, media availability and publication require the app review workflow.' }, null, 2));
  } catch (error) { console.error(JSON.stringify({ valid: false, message: error.message }, null, 2)); process.exitCode = 1; }
}
