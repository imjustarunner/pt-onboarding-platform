import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() }, onTableWrite: vi.fn() }));
vi.mock('../../models/User.model.js', () => ({ default: { findById: vi.fn() } }));
vi.mock('../../controllers/chat.controller.js', () => ({
  sendMessage: vi.fn(), assertThreadAccess: vi.fn(), findOrCreateDirectThread: vi.fn(), findExistingDirectThreadBetweenUsers: vi.fn()
}));
vi.mock('../../controllers/message.controller.js', () => ({ sendMessage: vi.fn() }));
vi.mock('../appointmentConversaSms.service.js', () => ({ appointmentConversaText: vi.fn() }));
vi.mock('../hubMessageQueue.service.js', async importOriginal => ({
  ...await importOriginal(),
  listDueHubQueue: vi.fn(),
  claimHubQueueRow: vi.fn(),
  markHubQueueSent: vi.fn(),
  markHubQueueFailed: vi.fn().mockResolvedValue(undefined)
}));
vi.mock('bcrypt', () => ({ default: { hash: vi.fn(), compare: vi.fn() } }));

import { processHubMessageQueue } from '../../controllers/messagesHub.controller.js';
import { sendMessage } from '../../controllers/message.controller.js';
import User from '../../models/User.model.js';
import { appointmentConversaText } from '../appointmentConversaSms.service.js';
import { claimHubQueueRow, listDueHubQueue, markHubQueueFailed, markHubQueueSent } from '../hubMessageQueue.service.js';

const actor = { id: 7, role: 'provider' };
const selection = { phone: '+12025550101', from: '+12025550102', recipientId: 51, numberId: 61 };
const row = {
  id: 1, agency_id: 6, user_id: actor.id, channel: 'sms', person_key: 'client:31@6', body: 'Please call the office.',
  payload_json: JSON.stringify({ appointmentId: 41, appointmentTextRecipient: selection })
};
beforeEach(() => {
  vi.clearAllMocks();
  User.findById.mockResolvedValue(actor);
  listDueHubQueue.mockResolvedValue([row]);
  claimHubQueueRow.mockResolvedValue(true);
  sendMessage.mockImplementation(async (_req, res) => res.status(201).json({ id: 400 }));
  appointmentConversaText.mockResolvedValue({ id: selection.recipientId, ...selection, name: 'Example Guardian' });
});

it('dispatches a queued appointment message only through its rechecked sender and recipient', async () => {
  expect(await processHubMessageQueue()).toMatchObject({ sent: 1, failed: 0 });
  expect(appointmentConversaText).toHaveBeenCalledExactlyOnceWith({ user: actor, agencyId: 6, clientId: 31, appointmentId: 41, selection });
  expect(sendMessage).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    body: expect.objectContaining({ clientId: 31, guardianUserId: 51, numberId: 61, startNewConversation: true }),
    appointmentText: { agencyId: 6, destination: { from: selection.from, to: selection.phone, recipientId: 51 } }
  }), expect.anything(), expect.any(Function));
  expect(markHubQueueSent).toHaveBeenCalledWith(row.id);
});

it('fails the queued appointment send without any carrier call if the guardian opted out meanwhile', async () => {
  appointmentConversaText.mockRejectedValueOnce(Object.assign(new Error('This recipient opted out.'), { status: 409 }));
  expect(await processHubMessageQueue()).toMatchObject({ sent: 0, failed: 1 });
  expect(sendMessage).not.toHaveBeenCalled();
  expect(markHubQueueFailed).toHaveBeenCalledWith(row.id, 'This recipient opted out.', { requiresReview: false });
});
