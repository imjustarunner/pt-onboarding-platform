import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() } }));
import pool from '../../config/database.js';
import StudentLearningPlan from '../StudentLearningPlan.model.js';

beforeEach(() => vi.clearAllMocks());

it('uses the supplied transaction for the plan write and following read', async () => {
  const db = { execute: vi.fn().mockResolvedValueOnce([{ affectedRows: 1 }]).mockResolvedValueOnce([[{ id: 3, title: 'Reading', metadata_json: '{"source":"baseline"}' }]]) };
  const result = await StudentLearningPlan.update(3, { title: 'Reading' }, 4, db);
  expect(pool.execute).not.toHaveBeenCalled();
  expect(db.execute).toHaveBeenCalledTimes(2);
  expect(result.metadata_json.source).toBe('baseline');
  expect(db.execute.mock.calls[0][0]).not.toContain('approved_at');
  expect(db.execute.mock.calls[0][0]).not.toContain('metadata_json');
});

it('updates a goal in place and preserves metadata when ordinary fields change', async () => {
  const db = { execute: vi.fn().mockResolvedValueOnce([{ affectedRows: 1 }]).mockResolvedValueOnce([[{ id: 8, metadata_json: '{"teachingRevision":2,"teachingActivities":[]}' }]]) };
  const result = await StudentLearningPlan.updateGoal(8, { baselineText: 'With prompting', successCriteria: '4 of 5 independent' }, db);
  expect(pool.execute).not.toHaveBeenCalled();
  expect(db.execute.mock.calls[0][0]).toBe('UPDATE student_learning_plan_goals SET baseline_text = ?, success_criteria = ? WHERE id = ?');
  expect(db.execute.mock.calls[0][1]).toEqual(['With prompting', '4 of 5 independent', 8]);
  expect(result.id).toBe(8);
  expect(result.metadata_json.teachingRevision).toBe(2);
});

it('merges a reviewed family question without overwriting teaching activities', async () => {
  const db = { execute: vi.fn().mockResolvedValueOnce([{ affectedRows: 1 }]).mockResolvedValueOnce([[{ id: 8 }]]) };
  await StudentLearningPlan.updateGoal(8, { metadata: { guardianRatingQuestion: 'How is practice going?' } }, db);
  expect(db.execute.mock.calls[0][0]).toContain('JSON_MERGE_PATCH(COALESCE(metadata_json, JSON_OBJECT())');
  expect(db.execute.mock.calls[0][0]).not.toContain('DELETE');
  expect(pool.execute).not.toHaveBeenCalled();
});
