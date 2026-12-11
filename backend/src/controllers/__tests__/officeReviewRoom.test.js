import { expect, it, vi } from 'vitest';
import { getMyOfficeReviewSummary } from '../officeReview.controller.js';
import db from '../../config/database.js';
import OfficeLocationAgency from '../../models/OfficeLocationAgency.model.js';
vi.mock('../../config/database.js', () => ({default:{execute:vi.fn()}}));
vi.mock('../../models/User.model.js', () => ({default:{getAgencies:async()=>[{id:450}]}}));
vi.mock('../../models/OfficeLocationAgency.model.js', () => ({default:{userHasAccess:vi.fn()}}));

it('filters the existing personal office review by authorized building and selected room', async () => {
  const req={user:{id:11,role:'admin'},query:{officeId:'21',roomId:'34'}};
  const res={json:vi.fn(),status:vi.fn().mockReturnThis()}, next=vi.fn();
  OfficeLocationAgency.userHasAccess.mockResolvedValueOnce(true);
  db.execute.mockResolvedValueOnce([[]]);
  await getMyOfficeReviewSummary(req,res,next);
  expect(db.execute).toHaveBeenCalledWith(expect.stringContaining('osa.room_id = ?'),[11,21,34]);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({assignments:[]}));
  OfficeLocationAgency.userHasAccess.mockResolvedValueOnce(false);
  await getMyOfficeReviewSummary(req,res,next);
  expect(res.status).toHaveBeenCalledWith(403);
  expect(db.execute).toHaveBeenCalledTimes(1);
});
