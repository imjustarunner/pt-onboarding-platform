import { expect, it, vi } from 'vitest';
import { listNoteAidWorkQueue } from '../noteAidWorkQueue.controller.js';
import WorkQueue from '../../models/NoteAidWorkQueueItem.model.js';
import { reconcileBookedSessionWork } from '../../services/bookedSessionWorkQueue.service.js';
import { reconcileIntakeTreatmentPlanWork } from '../../services/intakeTreatmentPlanWork.service.js';
vi.mock('../../models/NoteAidWorkQueueItem.model.js', () => ({default:{listForUser:vi.fn()}}));
vi.mock('../../services/bookedSessionWorkQueue.service.js', () => ({reconcileBookedSessionWork:vi.fn()}));
vi.mock('../../services/intakeTreatmentPlanWork.service.js', () => ({reconcileIntakeTreatmentPlanWork:vi.fn()}));
vi.mock('../../services/h0002TaskAccess.service.js', () => ({h0002TaskAccess:{pending:async()=>[]}}));

it('reads the scoped work queue without reconciling assignments or adding tasks', async () => {
  WorkQueue.listForUser.mockResolvedValue([{id:51,status:'signed'}]);
  const res={json:vi.fn()};
  await listNoteAidWorkQueue({user:{id:7},auricwellPreview:{agencyId:450},query:{readOnly:'1'}},res);
  expect(res.json).toHaveBeenCalledWith({items:[{id:51,status:'signed'}]});
  expect(WorkQueue.listForUser).toHaveBeenCalledWith(7,{agencyId:450});
  expect(reconcileBookedSessionWork).not.toHaveBeenCalled();
  expect(reconcileIntakeTreatmentPlanWork).not.toHaveBeenCalled();
});
