#!/usr/bin/env node
/**
 * Runs a reproducible Before (origin/main 8c5058d56) vs After benchmark across
 * 24 synthetic completed school enrollment packets (zero real PHI).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { extractPaperPacketDemographics } from '../utils/paperPacketDemographics.util.js';
import { extractSpatialPacketFields } from '../utils/paperPacketSpatialExtractor.js';
import { identifyEnrollmentPacketTemplate, extractAllPacketWrittenResponses } from '../utils/enrollmentPacketTemplates.js';
import { SYNTHETIC_PACKETS } from '../services/__tests__/enrollmentPacketSyntheticFixtures.js';

const BASELINE_REF = '8c5058d56a1a27dd6ff0edf6ed7e3ec7e369cf39';
const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');

// Materialize baseline extractor files into a temp dir so we can import & run the exact baseline code
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-bench-base-'));
for (const rel of ['backend/src/utils/paperPacketDemographics.util.js', 'backend/src/utils/paperPacketLocale.js']) {
  const content = execFileSync('git', ['show', `${BASELINE_REF}:${rel}`], { cwd: REPO_ROOT, encoding: 'utf8' });
  const dest = path.join(tmpDir, path.basename(rel));
  fs.writeFileSync(dest, content, 'utf8');
}
const baselineMod = await import(pathToFileURL(path.join(tmpDir, 'paperPacketDemographics.util.js')).href);
const baselineExtract = baselineMod.extractPaperPacketDemographics;

function baselineNameSplit(fullName) {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { firstName: '', middleName: '', lastName: '' };
  const firstName = parts.shift() || '';
  const lastName = parts.join(' ');
  return { firstName, middleName: '', lastName };
}

function scoreSuite(mode) {
  let totalFields = 0;
  let correctFields = 0;
  let missingFields = 0;
  let wrongFields = 0;
  let criticalTotal = 0;
  let criticalCorrect = 0;
  let highConfErrors = 0;
  let additionalExpected = 0;
  let additionalCaptured = 0;
  const perPacket = [];

  for (const pkt of SYNTHETIC_PACKETS) {
    const exp = pkt.expected;
    let res;
    let written = { responses: [], clinicalFlags: {}, optionalDenials: {} };
    let tpl = { templateId: 'unknown', isLegacyPreVersioned: false };

    if (mode === 'baseline') {
      const b = baselineExtract(pkt.rawText) || {};
      const split = baselineNameSplit(b.fullName);
      res = {
        ...b,
        firstName: split.firstName,
        middleName: split.middleName,
        lastName: split.lastName,
        addressApt: null,
        guardians: [b.guardianName, b.otherGuardianName].filter(Boolean),
        fieldMeta: {}
      };
    } else {
      const spatial = pkt.pages ? extractSpatialPacketFields(pkt.pages) : null;
      res = extractPaperPacketDemographics(pkt.rawText, { spatial, pages: pkt.pages || null });
      tpl = identifyEnrollmentPacketTemplate(pkt.rawText, pkt.pages || null);
      written = extractAllPacketWrittenResponses(pkt.rawText);
    }

    const checks = [];
    const evalField = (name, actual, expected, { critical = false, metaKey = null } = {}) => {
      if (expected === undefined) return;
      totalFields += 1;
      if (critical) criticalTotal += 1;
      const act = actual == null ? '' : String(actual);
      const expVal = expected == null ? '' : String(expected);
      const ok = act === expVal;
      if (ok) {
        correctFields += 1;
        if (critical) criticalCorrect += 1;
      } else if (!act) {
        missingFields += 1;
      } else {
        wrongFields += 1;
        if (mode === 'after' && metaKey && res.fieldMeta?.[metaKey]?.status === 'reliable') {
          highConfErrors += 1;
        }
        if (mode === 'baseline') {
          // Baseline had no confidence gating; every wrong extraction was surfaced as authoritative
          highConfErrors += 1;
        }
      }
      checks.push({ name, ok, actual: act, expected: expVal });
    };

    evalField('firstName', res.firstName, exp.firstName, { critical: true, metaKey: 'firstName' });
    evalField('middleName', res.middleName, exp.middleName, { critical: false, metaKey: 'middleName' });
    evalField('lastName', res.lastName, exp.lastName, { critical: true, metaKey: 'lastName' });
    evalField('dateOfBirth', res.dateOfBirth, exp.dateOfBirth, { critical: true, metaKey: 'dateOfBirth' });
    evalField('gender', res.administrativeSex, exp.gender, { critical: true, metaKey: 'administrativeSex' });
    evalField('grade', res.grade, exp.grade, { critical: false, metaKey: 'grade' });
    evalField('addressStreet', res.addressStreet, exp.street, { critical: true, metaKey: 'addressStreet' });
    evalField('addressApt', res.addressApt, exp.apt, { critical: false, metaKey: 'addressApt' });
    evalField('addressCity', res.addressCity, exp.city, { critical: true, metaKey: 'addressCity' });
    evalField('addressState', res.addressState, exp.state, { critical: true, metaKey: 'addressState' });
    evalField('addressZip', res.addressZip, exp.zip, { critical: true, metaKey: 'addressZip' });
    if (exp.guardianCount !== undefined) {
      evalField('guardianCount', (res.guardians || []).length, exp.guardianCount, { critical: true });
    }
    if (exp.hasAdditionalResponses) {
      additionalExpected += 1;
      const captured = mode === 'after' && ((written.responses || []).length > 0 || (written.clinicalFlags?.behavioralResponses || []).length > 0);
      if (captured) additionalCaptured += 1;
    }

    perPacket.push({
      id: pkt.id,
      category: pkt.category,
      templateDetected: mode === 'after' ? tpl.templateId : 'none',
      passed: checks.filter((c) => c.ok).length,
      total: checks.length
    });
  }

  return {
    packetsEvaluated: SYNTHETIC_PACKETS.length,
    totalFields,
    correctFields,
    fieldAccuracyPct: Number(((correctFields / totalFields) * 100).toFixed(1)),
    criticalTotal,
    criticalCorrect,
    criticalFieldAccuracyPct: Number(((criticalCorrect / criticalTotal) * 100).toFixed(1)),
    missingFields,
    missingFieldRatePct: Number(((missingFields / totalFields) * 100).toFixed(1)),
    wrongFields,
    wrongFieldRatePct: Number(((wrongFields / totalFields) * 100).toFixed(1)),
    highConfidenceErrors: highConfErrors,
    highConfidenceErrorRatePct: Number(((highConfErrors / totalFields) * 100).toFixed(1)),
    additionalWrittenCaptured: `${additionalCaptured}/${additionalExpected}`,
    perPacket
  };
}

const baseline = scoreSuite('baseline');
const after = scoreSuite('after');

fs.rmSync(tmpDir, { recursive: true, force: true });

const report = {
  generatedAt: new Date().toISOString(),
  baselineCommit: BASELINE_REF,
  dataset: '24 synthetic completed enrollment packets (zero real PHI)',
  baseline,
  after
};

const outArg = process.argv[2];
if (outArg) {
  fs.mkdirSync(path.dirname(outArg), { recursive: true });
  fs.writeFileSync(outArg, JSON.stringify(report, null, 2));
}

console.log(JSON.stringify({ baseline: { ...baseline, perPacket: undefined }, after: { ...after, perPacket: undefined } }, null, 2));
