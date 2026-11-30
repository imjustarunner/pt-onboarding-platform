import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../config/database.js', () => ({ default: { getConnection: vi.fn() } }));
vi.mock('../../models/StudentLearningPlan.model.js', () => ({ default: {
  findById: vi.fn(), findGoalById: vi.fn(), update: vi.fn(), create: vi.fn(),
  updateGoal: vi.fn(), addGoal: vi.fn(), getPlanBundle: vi.fn(), listObjectives: vi.fn(), updateObjective: vi.fn(), addObjective: vi.fn()
} }));

import pool from '../../config/database.js';
import StudentLearningPlan from '../../models/StudentLearningPlan.model.js';
import { saveLearningPlanEdit, validateLearningPlanEdit } from '../learningPlanEditing.service.js';

const subject = { id: 7, client_id: 5, agency_id: 2, subject_label: 'Reading' };
const approvedPlan = { id: 3, student_subject_id: 7, client_id: 5, agency_id: 2, status: 'active', approved_at: '2026-11-01T12:00:00Z', approved_by_user_id: 4 };
const originalGoal = { id: 8, learning_plan_id: 3, student_subject_id: 7, title: 'Blend words', metadata_json: { teachingRevision: 2, teachingActivities: [{ toolId: 'literacy.phonics.sound-boxes' }], source: 'baseline' } };
const originalObjective = { id: 88, plan_goal_id: 8, learning_plan_id: 3, title: 'Blend consonant digraphs' };
let db;

beforeEach(() => {
  vi.clearAllMocks();
  db = { beginTransaction: vi.fn(), execute: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() };
  pool.getConnection.mockResolvedValue(db);
  StudentLearningPlan.findById.mockResolvedValue({ ...approvedPlan });
  StudentLearningPlan.findGoalById.mockResolvedValue({ ...originalGoal });
  StudentLearningPlan.update.mockResolvedValue({ ...approvedPlan });
  StudentLearningPlan.create.mockResolvedValue({ ...approvedPlan, id: 4, status: 'draft', approved_at: null });
  StudentLearningPlan.getPlanBundle.mockResolvedValue({ plan: { ...approvedPlan }, goals: [{ ...originalGoal }], objectives: [{ ...originalObjective }] });
  StudentLearningPlan.listObjectives.mockResolvedValue([{ ...originalObjective }]);
  StudentLearningPlan.addGoal.mockResolvedValue({ id: 9 });
});

describe('learning plan editor persistence', () => {
  it('keeps approved plan, goal, objective and teaching activity identities on a partial edit', async () => {
    const result = await saveLearningPlanEdit({ id: 3, studentSubjectId: 7, goals: [{ id: 8, successCriteria: 'Read 4 of 5 target words independently.' }] }, 4, subject);
    expect(StudentLearningPlan.updateGoal).toHaveBeenCalledWith(8, { id: 8, successCriteria: 'Read 4 of 5 target words independently.' }, db);
    expect(StudentLearningPlan.update.mock.calls[0][1]).not.toHaveProperty('status');
    expect(result.plan.approved_at).toBe(approvedPlan.approved_at);
    expect(result.goals[0].metadata_json).toEqual(originalGoal.metadata_json);
    expect(result.objectives).toEqual([originalObjective]);
    expect(StudentLearningPlan.addGoal).not.toHaveBeenCalled();
    expect(StudentLearningPlan.getPlanBundle).toHaveBeenCalledWith(3, db);
    expect(db.commit).toHaveBeenCalledOnce();
    expect(db.release).toHaveBeenCalledOnce();
  });

  it('rolls back the entire plan-and-goals edit if a later goal write fails', async () => {
    StudentLearningPlan.findGoalById.mockImplementation(async id => ({ ...originalGoal, id }));
    StudentLearningPlan.updateGoal.mockResolvedValueOnce(originalGoal).mockRejectedValueOnce(new Error('Synthetic write failure'));
    await expect(saveLearningPlanEdit({ id: 3, title: 'Updated reading plan', goals: [{ id: 8, title: 'Blend words' }, { id: 9, title: 'Read connected text' }] }, 4, subject)).rejects.toThrow('Synthetic write failure');
    expect(StudentLearningPlan.update.mock.calls[0][3]).toBe(db);
    expect(StudentLearningPlan.updateGoal.mock.calls.every(call => call[2] === db)).toBe(true);
    expect(db.rollback).toHaveBeenCalledOnce();
    expect(db.commit).not.toHaveBeenCalled();
    expect(db.release).toHaveBeenCalledOnce();
  });

  it('validates all fields before opening a transaction', async () => {
    await expect(saveLearningPlanEdit({ id: 3, title: 'Valid title', goals: [{ id: 8, baselineText: 'a'.repeat(513) }] }, 4, subject)).rejects.toMatchObject({ status: 400 });
    expect(pool.getConnection).not.toHaveBeenCalled();
    expect(StudentLearningPlan.update).not.toHaveBeenCalled();
  });

  it.each(['client_id', 'agency_id', 'student_subject_id'])('rejects a plan %s mismatch under the row lock', async field => {
    StudentLearningPlan.findById.mockResolvedValue({ ...approvedPlan, [field]: 999 });
    await expect(saveLearningPlanEdit({ id: 3, title: 'Edited title' }, 4, subject)).rejects.toMatchObject({ status: 404 });
    expect(db.execute).toHaveBeenCalledWith(expect.stringContaining('FOR UPDATE'), [3]);
    expect(StudentLearningPlan.update).not.toHaveBeenCalled();
    expect(db.rollback).toHaveBeenCalledOnce();
  });

  it('rejects a foreign goal before changing the plan title', async () => {
    StudentLearningPlan.findGoalById.mockResolvedValue({ ...originalGoal, learning_plan_id: 999 });
    await expect(saveLearningPlanEdit({ id: 3, title: 'Edited title', goals: [{ id: 8, title: 'Edited goal' }] }, 4, subject)).rejects.toMatchObject({ status: 404 });
    expect(StudentLearningPlan.update).not.toHaveBeenCalled();
    expect(StudentLearningPlan.updateGoal).not.toHaveBeenCalled();
  });

  it('adds a new goal in the same transaction without replacing the existing goal collection', async () => {
    await saveLearningPlanEdit({ id: 3, goals: [{ title: 'Read long A vowel teams', sortOrder: 4, baselineText: 'Reads ai with prompting.' }] }, 4, subject);
    expect(StudentLearningPlan.addGoal).toHaveBeenCalledWith({ title: 'Read long A vowel teams', sortOrder: 4, baselineText: 'Reads ai with prompting.', learningPlanId: 3, studentSubjectId: 7, metadata: null }, db);
    expect(StudentLearningPlan.updateGoal).not.toHaveBeenCalled();
    expect(db.commit).toHaveBeenCalledOnce();
  });

  it('does not accept injected plan or goal provenance metadata', async () => {
    await saveLearningPlanEdit({ id: 3, metadata: { source: 'invented' }, goals: [{ id: 8, title: 'New title', metadata: { teachingActivities: [] } }] }, 4, subject);
    expect(StudentLearningPlan.update.mock.calls[0][1]).not.toHaveProperty('metadata');
    expect(StudentLearningPlan.updateGoal.mock.calls[0][1]).not.toHaveProperty('metadata');
  });

  it('preserves the existing verified family-question edit contract', async () => {
    await saveLearningPlanEdit({ id: 3, goals: [{ id: 8, guardianRatingQuestion: ' How confident is your child? ', guardianRatingQuestionVerified: true }] }, 4, subject);
    expect(StudentLearningPlan.updateGoal.mock.calls[0][1].metadata).toEqual({
      guardianRatingQuestion: 'How confident is your child?', guardianRatingQuestionVerifiedAt: expect.any(String), guardianRatingQuestionVerifiedBy: 4
    });
  });

  it('cannot approve a previously unapproved plan through ordinary save', async () => {
    StudentLearningPlan.findById.mockResolvedValue({ ...approvedPlan, status: 'draft', approved_at: null });
    await saveLearningPlanEdit({ id: 3, status: 'active' }, 4, subject);
    expect(StudentLearningPlan.update.mock.calls[0][1].status).toBe('draft');
  });

  it('does not reactivate a superseded approved plan through ordinary save', async () => {
    StudentLearningPlan.findById.mockResolvedValue({ ...approvedPlan, status: 'superseded' });
    await saveLearningPlanEdit({ id: 3, status: 'active' }, 4, subject);
    expect(StudentLearningPlan.update.mock.calls[0][1].status).toBe('superseded');
    expect(db.execute.mock.calls[0]).toEqual(['SELECT id FROM student_subjects WHERE id=? FOR UPDATE', [7]]);
  });

  it('edits existing objectives and adds new ones in the same transaction without changing IDs', async () => {
    await saveLearningPlanEdit({ id: 3, goals: [{ id: 8, objectives: [{ id: 88, title: 'Updated step', description: 'Practice independently' }, { title: 'New step' }] }] }, 4, subject);
    expect(StudentLearningPlan.updateObjective).toHaveBeenCalledWith(88, { title: 'Updated step', description: 'Practice independently' }, db);
    expect(StudentLearningPlan.addObjective).toHaveBeenCalledWith({ learningPlanId: 3, planGoalId: 8, title: 'New step', description: undefined, sortOrder: 1 }, db);
    expect(db.commit).toHaveBeenCalledOnce();
  });

  it('rejects an objective from another goal before any plan or goal write', async () => {
    StudentLearningPlan.listObjectives.mockResolvedValue([{ ...originalObjective, plan_goal_id: 99 }]);
    await expect(saveLearningPlanEdit({ id: 3, goals: [{ id: 8, objectives: [{ id: 88, title: 'Foreign step' }] }] }, 4, subject)).rejects.toMatchObject({ status: 404 });
    expect(StudentLearningPlan.update).not.toHaveBeenCalled();
    expect(StudentLearningPlan.updateGoal).not.toHaveBeenCalled();
    expect(db.rollback).toHaveBeenCalledOnce();
  });

  it('creates a new plan and its goals together without importing original IDs', async () => {
    await saveLearningPlanEdit({ studentSubjectId: 7, title: 'Reading plan', status: 'active', goals: [{ title: 'Blend digraphs' }] }, 4, subject);
    expect(StudentLearningPlan.create).toHaveBeenCalledWith(expect.objectContaining({ agencyId: 2, clientId: 5, studentSubjectId: 7, status: 'pending_review' }), 4, db);
    expect(StudentLearningPlan.addGoal).toHaveBeenCalledWith(expect.objectContaining({ learningPlanId: 4, sortOrder: 0 }), db);
    expect(db.commit).toHaveBeenCalledOnce();
  });

  it('does not delete omitted goals or accept duplicate and empty goal entries', () => {
    expect(validateLearningPlanEdit({ id: 3, goals: [] })).toEqual({ id: 3, goals: [] });
    expect(() => validateLearningPlanEdit({ id: 3, goals: [{ id: 8 }, { id: '8' }] })).toThrow('unique valid ID');
    expect(() => validateLearningPlanEdit({ id: 3, goals: [{ title: ' ' }] })).toThrow('non-empty text');
    expect(() => validateLearningPlanEdit({ id: 3, goals: {} })).toThrow('array');
    expect(() => validateLearningPlanEdit({ id: 3, goals: [{ id: 8, sortOrder: -1 }] })).toThrow('Goal order');
  });
});
