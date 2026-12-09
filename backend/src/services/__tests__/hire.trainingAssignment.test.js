import { beforeEach, expect, it, vi } from 'vitest';
import { changeHireTraining } from '../hireTrainingAssignment.service.js';
const input = { userId: 8, agencyId: 2, actorId: 3 };
let db, pool, stage, existing, task;
beforeEach(() => {
  stage = 'ONBOARDING'; existing = []; task = { id: 77, task_type: 'training', reference_id: 91, metadata: { portalPhase: 'onboarding' }, status: 'completed', completed_at: '2026-04-11' };
  db = { beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn(),
    execute: vi.fn(async (sql, values) => {
      if (sql.includes('JOIN user_agencies')) { expect(values).toEqual([2,8]); return [[{status:stage}]]; }
      if (sql.includes('FROM hire_journeys')) return [[{agency_id:2}]];
      if (sql.includes('FROM modules')) { expect(values).toEqual([91,2]); return [[{title:'Course'}]]; }
      if (sql.includes('SELECT id,title,task_type')) return [existing];
      if (sql.includes('SELECT prehire_settings')) return [[{}]];
      if (sql.includes('INSERT INTO tasks')) return [{insertId:77}];
      if (sql.includes('SELECT id,title,reference_id')) { expect(values).toEqual([77,8,2]); return [[task].filter(Boolean)]; }
      if (sql.includes('UPDATE tasks') || sql.includes('INSERT INTO task_audit_log')) return [{}];
      throw Error('Unexpected query ' + sql);
    }) };
  pool = {getConnection:async()=>db};
});
it('assigns a published individual module and audits the staff actor', async () => {
  await expect(changeHireTraining({...input,moduleId:91},pool)).resolves.toEqual({taskId:77,changed:true});
  expect(db.execute.mock.calls.find(([sql])=>sql.includes('INSERT INTO task_audit_log'))[1].slice(0,4)).toEqual([77,'assigned',3,8]);
});
it('retries without duplicating a current assignment or audit event', async () => {
  existing = [task];
  await expect(changeHireTraining({...input,moduleId:91},pool)).resolves.toMatchObject({changed:false});
  expect(db.execute.mock.calls.some(([sql])=>sql.startsWith('INSERT'))).toBe(false);
});
it.each(['pending','in_progress','completed'])('retains prior %s training and the removal reason', async status => {
  task.status = status;
  await changeHireTraining({...input,taskId:77,reason:'Role changed'},pool);
  const event = db.execute.mock.calls.find(([sql])=>sql.includes('INSERT INTO task_audit_log'))[1];
  expect(JSON.parse(event[4])).toMatchObject({moduleId:91,priorStatus:status,reason:'Role changed'});
  expect(db.execute.mock.calls.find(([sql])=>sql.includes('UPDATE tasks'))[0]).not.toContain('completed_at');
});
it('rejects another phase, a missing scoped assignment and a closed process', async () => {
  task.metadata.portalPhase='pre_hire';
  await expect(changeHireTraining({...input,taskId:77,reason:'Role changed'},pool)).rejects.toMatchObject({status:404});
  task=null;
  await expect(changeHireTraining({...input,taskId:77,reason:'Role changed'},pool)).rejects.toMatchObject({status:404});
  stage='ACTIVE_EMPLOYEE';
  await expect(changeHireTraining({...input,moduleId:91},pool)).rejects.toMatchObject({status:409});
  expect(db.commit).not.toHaveBeenCalled();
});
