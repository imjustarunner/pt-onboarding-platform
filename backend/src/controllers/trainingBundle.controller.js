import multer from 'multer';
import pool from '../config/database.js';
import User from '../models/User.model.js';
import { currentTrainingManager } from './trainingPackage.controller.js';
import { getUserCapabilities } from '../utils/capabilities.js';
import { assertReferenceAccess } from '../services/companyReferenceDocuments.service.js';
import { handbookTenant } from '../services/handbookTenant.js';
import { inspectBundleEdition, stageTrainingPackage } from '../services/trainingPackage.service.js';
import { trainingPackagesEnabled } from '../services/trainingPackageRegistry.service.js';
import { MAX_BUNDLE_BYTES, prepareBundleCourse, withTrainingBundle } from '../training-packages/bundleArchive.js';
import { saveBundleMedia } from '../training-packages/bundleMedia.js';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const platformRole = role => ['super_admin', 'superadmin'].includes(role);

export async function authorizeBundleManager(req, res, next) {
  try {
    const actor = await currentTrainingManager(req);
    if (!platformRole(actor.role) && !['admin', 'support'].includes(actor.role)) {
      throw fail('Training package management access denied.', 403);
    }
    if (!getUserCapabilities(actor, { effectiveRole: actor.effectiveRole }).canViewLibrary) {
      throw fail('Library access denied.', 403);
    }
    if (!trainingPackagesEnabled()) throw fail('Training package import is not enabled.', 503);
    req.trainingManager = actor;
    next();
  } catch (error) { next(error); }
}

const zipUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BUNDLE_BYTES, files: 1, fields: 2, fieldSize: 32 * 1024, parts: 4 }
}).single('bundle');

export function readBundleUpload(req, res, next) {
  zipUpload(req, res, error => {
    if (error) return next(fail(error.code === 'LIMIT_FILE_SIZE' ? 'Choose a training ZIP under 28 MiB.' : 'The training ZIP upload could not be read.'));
    if (!req.file?.originalname?.toLowerCase().endsWith('.zip')) return next(fail('Choose a training ZIP.'));
    next();
  });
}

async function manageableCompanies(actor) {
  const platform = platformRole(actor.role);
  const membership = platform ? [] : (await User.getAgencies(actor.id)).map(row => Number(row.id)).filter(id => Number.isSafeInteger(id) && id > 0);
  if (!platform && !membership.length) return [];
  const where = platform ? '' : `AND id IN (${membership.map(() => '?').join(',')})`;
  const [rows] = await pool.execute(`SELECT id, name, slug, color_palette FROM agencies
    WHERE is_active = 1 AND COALESCE(is_archived, 0) = 0
    AND (organization_type IS NULL OR organization_type NOT IN ('school', 'program', 'learning'))
    ${where} ORDER BY name, id`, membership);
  return rows.map(agency => {
    let palette = agency.color_palette;
    if (typeof palette === 'string') {
      try { palette = JSON.parse(palette); } catch { palette = null; }
    }
    const { primary, secondary, accent } = palette || {};
    return { id: Number(agency.id), name: agency.name, slug: agency.slug, tenant: handbookTenant(agency) || agency.slug, palette: { primary, secondary, accent } };
  });
}

const respond = (res, data) => res.set('Cache-Control', 'private, no-store').json(data);

export async function listBundleCompanies(req, res, next) {
  try { respond(res, { companies: await manageableCompanies(req.trainingManager) }); }
  catch (error) { next(error); }
}

function selectedCompanies(value) {
  if (!value) return new Map();
  let choices;
  try { choices = JSON.parse(value); } catch { throw fail('Invalid bundle course selections.'); }
  if (!Array.isArray(choices) || choices.length > 40) throw fail('Invalid bundle course selections.');
  const selected = new Map();
  for (const entry of choices) {
    if (typeof entry?.path !== 'string' || selected.has(entry.path) || !Number.isSafeInteger(entry.agencyId) || entry.agencyId < 1) {
      throw fail('Select one registered organization for each edition.');
    }
    selected.set(entry.path, entry.agencyId);
  }
  return selected;
}

function duplicatedEditions(courses) {
  const collisions = new Set();
  const claims = new Map();
  const identities = new Map();
  for (const { path, package: pkg } of courses) {
    if (!pkg?.target) continue;
    const edition = JSON.stringify([pkg.target.tenant, pkg.target.documentKey, pkg.packageVersion]);
    const previous = claims.get(edition);
    if (previous) { collisions.add(previous); collisions.add(path); }
    else claims.set(edition, path);
    const identity = JSON.stringify([pkg.target.tenant, pkg.packageId]);
    const known = identities.get(identity);
    if (known && known.documentKey !== pkg.target.documentKey) {
      collisions.add(known.path);
      collisions.add(path);
    } else if (!known) identities.set(identity, { path, documentKey: pkg.target.documentKey });
  }
  return collisions;
}

async function reviewBundle(req, { stage }) {
  const actor = req.trainingManager;
  const selections = selectedCompanies(req.body?.selections);
  if (stage && !selections.size) throw fail('Select at least one validated edition to stage.');
  const companies = await manageableCompanies(actor);
  return withTrainingBundle(req.file.buffer, async ({ hash, courses, readMedia }) => {
    if (stage && hash !== req.body?.bundleHash) throw fail('The ZIP changed. Validate the selected archive again.', 409);
    const paths = new Set(courses.map(course => course.path));
    if ([...selections.keys()].some(path => !paths.has(path))) throw fail('The ZIP does not contain one of the selected editions.');
    const duplicates = duplicatedEditions(courses);
    const results = [];
    for (const course of courses) {
      if (stage && !selections.has(course.path)) continue;
      const p = course.package;
      const matches = companies.filter(agency => agency.tenant === p?.target?.tenant);
      const explicit = selections.get(course.path);
      const company = explicit ? matches.find(agency => agency.id === explicit) : matches.length === 1 ? matches[0] : null;
      const row = { path: course.path, company, matches, target: p?.target?.tenant, title: p?.metadata?.title, version: p?.packageVersion };
      try {
        if (course.error) throw fail(course.error);
        if (duplicates.has(course.path)) throw fail('Two files claim the same training edition in this ZIP. Keep one file and validate again.', 409);
        if (!company) throw fail(matches.length > 1 ? 'Choose the intended organization.' : 'No active authorized organization matches this edition.');
        await assertReferenceAccess(actor, company.id, { manage: true });
        const { pkg, assets } = await prepareBundleCourse(course, company.id, readMedia);
        const validation = await inspectBundleEdition(company.id, pkg);
        const result = stage && validation.canStage
          ? await stageTrainingPackage(company.id, actor.id, pkg, { beforeInsert: () => saveBundleMedia(assets) })
          : validation;
        results.push({ ...row, ...result, assetCount: assets.size });
      } catch (error) {
        results.push({ ...row, canStage: false, error: error.status && error.status < 500 ? error.message : 'This edition could not be processed. Retry it through the importer.' });
      }
    }
    return { bundleHash: hash, editions: results };
  });
}

export async function inspectTrainingBundle(req, res, next) {
  try { respond(res, await reviewBundle(req, { stage: false })); }
  catch (error) { next(error); }
}

export async function stageTrainingBundle(req, res, next) {
  try { respond(res, await reviewBundle(req, { stage: true })); }
  catch (error) { next(error); }
}
