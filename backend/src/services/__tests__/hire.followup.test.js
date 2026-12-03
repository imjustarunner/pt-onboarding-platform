import { describe, expect, it, vi } from 'vitest';
import { defaultOrientationChecklist, finalizeHireFollowup, queueInternalHireReview } from '../hireFollowup.service.js';
import { hireMonitorMessage, queueHireMonitor, validHireMonitorAddress } from '../hireMonitor.service.js';

function fixture({ configured = true, review = true, created = true } = {}) {
  const execute = vi.fn(async sql => {
    if (sql.includes('FROM hire_followup_settings')) return [[...(configured ? [{
      reviewer_user_id: 21, orientation_user_id: 22, orientation_checklist: defaultOrientationChecklist,
      monitor_email: 'monitor@example.org'
    }] : [])]];
    if (sql.includes('FROM hire_followup') && sql.includes('FOR UPDATE')) return [[...(review ? [{
      user_id: 14, agency_id: 2, task_id: 31, assignee_user_id: 21,
      phase: 'internal_review', checklist: [{ label: 'Review records' }]
    }] : [])]];
    if (sql.includes('FROM users WHERE')) return [[{ first_name: 'Sample', last_name: 'Employee' }]];
    if (sql.includes('clinical_practice_assistant')) return [[{ id: 22 }]];
    if (sql.includes('INSERT IGNORE INTO hire_followup')) return [{ affectedRows: Number(created) }];
    if (sql.includes('INSERT INTO tasks')) return [{ insertId: 33 }];
    return [{ affectedRows: 1 }];
  });
  return { execute };
}

describe('tenant hire handoffs', () => {
  it('assigns a submitted hire exactly once using the saved reviewer', async () => {
    const db = fixture();
    await queueInternalHireReview(14, 2, db);
    const task = db.execute.mock.calls.find(([sql]) => sql.includes('INSERT INTO tasks'));
    expect(task[1].slice(2, 4)).toEqual([21, 2]);
    expect(JSON.parse(task[1][4])).toEqual({ source: 'hire_followup', phase: 'internal_review', hireUserId: 14 });
    const retry = fixture({ created: false });
    await queueInternalHireReview(14, 2, retry);
    expect(retry.execute.mock.calls.some(([sql]) => sql.includes('INSERT INTO tasks'))).toBe(false);
  });

  it('preserves existing onboarding behavior for companies with no assignments configured', async () => {
    const db = fixture({ configured: false });
    await queueInternalHireReview(14, 2, db);
    expect(db.execute).toHaveBeenCalledTimes(1);
  });

  it('requires the assigned reviewer and every internal checklist item before orientation is queued', async () => {
    const db = fixture();
    const request = { db, userId: 14, agencyId: 2, actorId: 99, checked: [0] };
    await expect(finalizeHireFollowup(request)).rejects.toMatchObject({ status: 403 });
    await expect(finalizeHireFollowup({ ...request, actorId: 21, checked: [] })).rejects.toMatchObject({ status: 400 });
    expect(db.execute.mock.calls.some(([sql]) => sql.includes('INSERT IGNORE'))).toBe(false);
    await finalizeHireFollowup({ ...request, actorId: 21 });
    expect(db.execute.mock.calls.find(([sql]) => sql.includes('INSERT IGNORE INTO hire_followup'))[1])
      .toEqual([14, 2, 'orientation', 22, JSON.stringify(defaultOrientationChecklist), 'pending']);
  });
});

describe('monitor receipts', () => {
  it('accepts only the monitor mailbox on the configured sender domain', () => {
    expect(validHireMonitorAddress('monitor@example.org', 'people-ops@example.org')).toBe(true);
    expect(validHireMonitorAddress('monitor@another.example', 'people-ops@example.org')).toBe(false);
    expect(validHireMonitorAddress('monitor@example.org, bad@example.org', 'people-ops@example.org')).toBe(false);
  });

  it('queues only configured stage receipts and constructs a staff sign-in link', async () => {
    const db = fixture();
    await queueHireMonitor({ agencyId: 2, userId: 14, type: 'onboarding_invite' }, db);
    expect(db.execute.mock.calls[1][1]).toEqual([2, 14, 'onboarding_invite', 'onboarding_invite', 'monitor@example.org']);
    const message = hireMonitorMessage({ name: 'Example Company', slug: 'example', agency_id: 2, user_id: 14,
      event_type: 'onboarding_invite', passwordless_token: 'private-secret', first_name: 'Candidate identity' });
    expect(message.text).toContain('/admin/hiring/people/14/packages');
    expect(message.text).not.toContain('private-secret');
    expect(message.text).not.toContain('Candidate identity');
  });
});
