import { beforeEach, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  read: vi.fn(), render: vi.fn(), brand: vi.fn(), task: vi.fn(),
  agency: vi.fn(), state: vi.fn(), signed: vi.fn()
}));
vi.mock('../prehirePortal.controller.js', () => ({
  getPortalTask: fake.task, findHirePortalAgency: fake.agency,
  portalStateForUser: fake.state, viewPortalSignedFile: fake.signed
}));
vi.mock('../../services/workplaceHandbook.service.js', () => ({ getPublishedHandbook: vi.fn() }));
vi.mock('../../services/hirePortalWorkflow.service.js', () => ({
  savePortalStep: vi.fn(), portalStepSubmissions: vi.fn(), validatePreemployment: vi.fn()
}));
vi.mock('../../services/storage.service.js', () => ({ default: { readObjectBuffer: fake.read } }));
vi.mock('../../services/documentSigning.service.js', () => ({
  default: { applyPacketBrandChromeToHtml: fake.brand, convertHTMLToPDF: fake.render }
}));

import { previewPortalDocument } from '../hirePortalWorkflow.controller.js';

const req = { portalUser: { id: 11 }, params: { taskId: '12' } };
const res = () => ({ set: vi.fn(), send: vi.fn() });
const directDeposit = {
  title: 'Direct deposit authorization', status: 'pending', taskType: 'document', metadata: {},
  document: { templateType: 'pdf', filePath: 'test/deposit.pdf' }
};

beforeEach(() => vi.resetAllMocks());

it('serves the authorized direct-deposit source with one object read and no portal rebuild', async () => {
  const data = Buffer.from('%PDF-1.4 synthetic test');
  fake.read.mockResolvedValue(data);
  fake.task.mockImplementation(async (_req, response) => response.json(directDeposit));
  const response = res(), next = vi.fn();

  await previewPortalDocument(req, response, next);

  expect(next).not.toHaveBeenCalled();
  expect(fake.task).toHaveBeenCalledWith(req, expect.any(Object), expect.any(Function), { previewOnly: true });
  expect(fake.read).toHaveBeenCalledExactlyOnceWith('test/deposit.pdf');
  expect(fake.agency).not.toHaveBeenCalled();
  expect(fake.state).not.toHaveBeenCalled();
  expect(response.set).toHaveBeenCalledWith(expect.objectContaining({ 'Cache-Control': 'no-store' }));
  expect(response.send).toHaveBeenCalledWith(data);
});

it('keeps completed forms on the retained signed-file path', async () => {
  fake.task.mockImplementation(async (_req, response) => response.json({
    ...directDeposit, status: 'completed', signedFileUrl: '/synthetic-signed-form'
  }));
  const response = res(), next = vi.fn();
  await previewPortalDocument(req, response, next);
  expect(fake.signed).toHaveBeenCalledWith(req, response, next);
  expect(fake.read).not.toHaveBeenCalled();
});
