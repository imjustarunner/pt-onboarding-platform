import { beforeEach, expect, it, vi } from 'vitest';
import User from '../../models/User.model.js';
import { readConversaAgencies, readConversaAgencyScopes } from '../conversaAgencyReads.service.js';

vi.mock('../../models/User.model.js', () => ({ default: { getAgencies: vi.fn() } }));

const scopes = [2, 450, 442, 6, 1, 377].map(agencyId => ({ agencyId }));
const allow = ids => User.getAgencies.mockResolvedValue(ids.map(id => ({ id })));
const flush = () => new Promise(resolve => setImmediate(resolve));

beforeEach(() => {
  vi.clearAllMocks();
  allow([2, 450, 442, 6, 1, 377]);
});

it('reads authorized organizations with two workers and retains successes when one fails', async () => {
  allow([2, 450, 442, 6, 377]);
  const finish = new Map();
  const load = vi.fn(({ agencyId }, includeGlobal) => new Promise((resolve, reject) => {
    finish.set(agencyId, agencyId === 450 ? () => reject(new Error('synthetic read deadline'))
      : () => resolve({ items: [agencyId], includeGlobal }));
  }));
  const read = readConversaAgencies({ userId: 9, scopes, res: {} }, load);
  await flush();
  expect([...finish.keys()]).toEqual([2, 450]);
  finish.get(450)();
  await flush();
  expect([...finish.keys()]).toEqual([2, 450, 442]);
  finish.get(442)();
  await flush();
  expect([...finish.keys()]).toEqual([2, 450, 442, 6]);
  finish.get(2)();
  await flush();
  expect([...finish.keys()]).toEqual([2, 450, 442, 6, 377]);
  finish.get(6)();
  finish.get(377)();
  await expect(read).resolves.toEqual([
    { agencyId: 2, items: [2], includeGlobal: true },
    { agencyId: 450, unavailable: true },
    { agencyId: 442, items: [442], includeGlobal: false },
    { agencyId: 6, items: [6], includeGlobal: false },
    { agencyId: 1, inaccessible: true },
    { agencyId: 377, items: [377], includeGlobal: false }
  ]);
  expect(User.getAgencies).toHaveBeenCalledExactlyOnceWith(9);
});

it('stops dispatching agencies after a client disconnect', async () => {
  const res = { destroyed: false };
  let resolve;
  const pending = new Promise(done => { resolve = done; });
  const load = vi.fn(() => pending);
  const read = readConversaAgencies({ userId: 9, scopes, res }, load);
  await flush();
  expect(load).toHaveBeenCalledTimes(2);
  res.destroyed = true;
  resolve({});
  await read;
  expect(load).toHaveBeenCalledTimes(2);
});

it('keeps cursor reads scoped and rejects malformed, duplicate or unauthorized requests', async () => {
  const options = [{ agencyId: 2, inboxId: 17, cursor: 'opaque-cursor', includeGlobal: false }];
  const load = vi.fn(async () => ({}));
  await readConversaAgencies({ userId: 9, scopes: readConversaAgencyScopes(JSON.stringify(options)), res: {} }, load);
  expect(load).toHaveBeenCalledExactlyOnceWith(options[0], false);
  expect(() => readConversaAgencyScopes('[{"agencyId":2},{"agencyId":2}]')).toThrow('Invalid Messages organization scope');
  allow([]);
  await expect(readConversaAgencies({ userId: 9, scopes, res: {} }, load)).rejects.toMatchObject({ status: 403 });
  expect(load).toHaveBeenCalledTimes(1);
});

it('pins an otherwise multi-agency membership to the active preview organization', async () => {
  const load = vi.fn(async ({ agencyId }) => ({ items: [agencyId] }));
  const pages = await readConversaAgencies({ userId: 9, scopes: scopes.slice(0, 2), res: {}, previewAgencyId: 450 }, load);
  expect(load).toHaveBeenCalledExactlyOnceWith({ agencyId: 450 }, false);
  expect(pages).toEqual([{ agencyId: 2, inaccessible: true }, { agencyId: 450, items: [450] }]);
});
