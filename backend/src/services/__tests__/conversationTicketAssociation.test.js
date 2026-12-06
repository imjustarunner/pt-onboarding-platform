import { describe, expect, it, vi } from 'vitest';
import { ensureConversationFollowupTicket, isEmailWorkTicket, resolveConversationEmailTicket }
  from '../conversationTicketAssociation.service.js';

// In-memory transaction/row-lock fixture. This exercises the complete service,
// failures and concurrent callers; it is not a MySQL integration test.
function fixture({ canonical = null, tickets = [], links = [], failLink = false,
  schoolAllowed = true, clientAllowed = true, clientHomeAgencyId = 2, secondaryMembership = null, channel = 'sms' } = {}) {
  let state = { conversation: { id: 11, agency_id: 2, channel, subject: 'Synthetic conversation',
    owner_user_id: 8, support_ticket_id: canonical, last_message_preview: 'A fictional request' },
    tickets: structuredClone(tickets), links: [{ id: 1, entity_type: 'school', entity_id: 7 }, ...structuredClone(links)] };
  let nextTicket = 201, tail = Promise.resolve(), shouldFail = failLink;
  const calls = [];
  const database = { getConnection: vi.fn(async () => {
    let work, unlock;
    return {
      async beginTransaction() { calls.push('begin'); },
      async commit() { if (work) state = work; calls.push('commit'); unlock?.(); unlock = null; },
      async rollback() { calls.push('rollback'); unlock?.(); unlock = null; },
      release() { calls.push('release'); },
      async execute(sql, params = []) {
        calls.push({ sql, params });
        expect((sql.match(/\?/g) || []).length).toBe(params.length);
        if (sql.startsWith('SELECT * FROM communication_conversations')) {
          expect(sql).toMatch(/FOR UPDATE$/);
          const previous = tail;
          tail = new Promise(resolve => { unlock = resolve; });
          await previous;
          work = structuredClone(state);
          return [[work.conversation]];
        }
        if (sql.startsWith('SELECT * FROM support_tickets')) {
          return [work.tickets.filter(ticket => ticket.id === Number(params[0]) && ticket.agency_id === params[1])];
        }
        if (sql.startsWith('SELECT * FROM communication_links')) return [work.links];
        if (sql.startsWith('SELECT s.id FROM agencies')) return [schoolAllowed ? [{ id: 7 }] : []];
        if (sql.startsWith('SELECT id FROM clients')) {
          expect(sql).toContain('ca.is_active=1');
          expect(params[1]).toBe(params[2]);
          const belongs = clientHomeAgencyId === params[1]
            || (secondaryMembership?.agencyId === params[2] && secondaryMembership.active);
          return [clientAllowed && belongs ? [{ id: params[0] }] : []];
        }
        if (sql.startsWith('INSERT INTO support_tickets')) {
          const ticket = { id: nextTicket++, school_organization_id: params[0], agency_id: params[1],
            client_id: params[2], subject: params[3], question: params[4], priority: params[5],
            created_by_user_id: params[6], source_channel: 'app', status: 'open' };
          work.tickets.push(ticket); return [{ insertId: ticket.id }];
        }
        if (sql.startsWith('UPDATE communication_conversations SET support_ticket_id=')) {
          if (work.conversation.support_ticket_id) return [{ affectedRows: 0 }];
          work.conversation.support_ticket_id = params[0]; return [{ affectedRows: 1 }];
        }
        if (sql.startsWith('INSERT INTO communication_links')) {
          if (shouldFail && params[1] === 'ticket') { shouldFail = false; throw new Error('Synthetic link failure'); }
          if (!work.links.some(link => link.entity_type === params[1] && link.entity_id === params[2])) {
            work.links.push({ entity_type: params[1], entity_id: params[2], label: params[3] });
          }
          return [{ affectedRows: 1 }];
        }
        throw new Error(`Unexpected fixture SQL: ${sql}`);
      }
    };
  }) };
  return { database, calls, state: () => state,
    create: options => ensureConversationFollowupTicket(11, { userId: 8, ...options }, { database }) };
}

describe('existing nonemail ticket action and email compatibility', () => {
  it('serializes simultaneous nonemail tabs and a later retry without changing conversation ownership', async () => {
    const h = fixture();
    const results = await Promise.all([h.create(), h.create()]);
    expect(results.map(result => result.ticket.id)).toEqual([201, 201]);
    expect(results.filter(result => result.created)).toHaveLength(1);
    expect(await h.create()).toMatchObject({ created: false, relationship: 'related_followup', ticket: { id: 201 } });
    expect(h.state().tickets).toHaveLength(1);
    expect(h.state().links.filter(link => link.entity_type === 'ticket')).toHaveLength(1);
    expect(h.state().conversation).toMatchObject({ support_ticket_id: 201, owner_user_id: 8 });
    expect(h.calls.some(call => call.sql?.includes('communication_conversation_reads'))).toBe(false);
  });

  it('rolls back the inserted ticket when linking fails, then safely retries', async () => {
    const h = fixture({ failLink: true });
    await expect(h.create()).rejects.toThrow('Synthetic link failure');
    expect(h.state().tickets).toEqual([]);
    expect(h.state().conversation.support_ticket_id).toBeNull();
    expect(h.state().links.some(link => link.entity_type === 'ticket')).toBe(false);
    expect(await h.create()).toMatchObject({ created: true });
    expect(h.state().tickets).toHaveLength(1);
    expect(h.calls.filter(call => call === 'rollback')).toHaveLength(1);
  });

  it.each(['email', 'public_web'])('returns an existing %s workflow without creating app work', async source_channel => {
    const ticket = { id: 20, agency_id: 2, source_channel, claimed_by_user_id: 99 };
    const h = fixture({ channel: 'email', canonical: 20, tickets: [ticket] });
    expect(await h.create()).toMatchObject({ created: false, relationship: 'email_workflow', ticket });
    expect(h.state().tickets).toEqual([ticket]);
    expect(h.state().conversation.support_ticket_id).toBe(20);
  });

  it('reuses a legacy app canonical link without rewriting it or adding another competing ticket', async () => {
    const h = fixture({ channel: 'email', canonical: 20, tickets: [{ id: 20, agency_id: 2, source_channel: 'app' },
      { id: 21, agency_id: 2, source_channel: 'app' }], links: [{ entity_type: 'ticket', entity_id: 21 }] });
    expect(await h.create()).toMatchObject({ created: false, relationship: 'related_followup', ticket: { id: 20 } });
    expect(h.state().tickets).toHaveLength(2);
    expect(h.state().conversation.support_ticket_id).toBe(20);
  });

  it('recovers the old linked-only case without silently selecting between competing links', async () => {
    const ticket = { id: 20, agency_id: 2, source_channel: 'app' };
    const h = fixture({ tickets: [ticket], links: [{ entity_type: 'ticket', entity_id: 20 }] });
    expect(await h.create()).toMatchObject({ created: false, ticket });
    const ambiguous = fixture({ links: [{ entity_type: 'ticket', entity_id: 20 }, { entity_type: 'ticket', entity_id: 21 }] });
    await expect(ambiguous.create()).rejects.toMatchObject({ status: 409 });
    expect(ambiguous.state().tickets).toEqual([]);
  });

  it('refuses a mismatched tenant ticket, school or client without a partial record', async () => {
    const otherTenant = fixture({ canonical: 20, tickets: [{ id: 20, agency_id: 3, source_channel: 'email' }] });
    await expect(otherTenant.create()).rejects.toMatchObject({ status: 409 });
    const school = fixture({ schoolAllowed: false });
    await expect(school.create()).rejects.toMatchObject({ status: 400 });
    expect(school.state().tickets).toEqual([]);
    const client = fixture({ clientAllowed: false });
    await expect(client.create({ clientId: 13 })).rejects.toMatchObject({ status: 400 });
    expect(client.state().tickets).toEqual([]);
  });

  it('does not create an extra ticket for an email thread, even through an old client action', async () => {
    const h = fixture({ channel: 'email' });
    await expect(h.create()).rejects.toMatchObject({ status: 409 });
    expect(h.state().tickets).toEqual([]);
    expect(h.state().conversation.support_ticket_id).toBeNull();
  });

  it('does not collapse independent destination conversations that share content', async () => {
    const first = fixture(), second = fixture();
    expect((await first.create()).created).toBe(true);
    expect((await second.create()).created).toBe(true);
    expect(first.state().tickets).toHaveLength(1);
    expect(second.state().tickets).toHaveLength(1);
  });

  it('preserves active secondary client assignments without granting inactive or unrelated agencies', async () => {
    const active = fixture({ clientHomeAgencyId: 3, secondaryMembership: { agencyId: 2, active: true } });
    expect(await active.create({ clientId: 13 })).toMatchObject({ created: true, ticket: { agency_id: 2, client_id: 13 } });
    for (const secondaryMembership of [{ agencyId: 2, active: false }, { agencyId: 4, active: true }, null]) {
      const denied = fixture({ clientHomeAgencyId: 3, secondaryMembership });
      await expect(denied.create({ clientId: 13 })).rejects.toMatchObject({ status: 400 });
      expect(denied.state().tickets).toEqual([]);
    }
  });

  it('does not expose an existing ticket private body or delivery metadata through an idempotent action', async () => {
    const h = fixture({ channel: 'email', canonical: 20, tickets: [{ id: 20, agency_id: 2, source_channel: 'app',
      subject: 'Related work', status: 'open', question: 'PRIVATE unrelated ticket details',
      question_ciphertext: 'encrypted-secret', ai_draft_metadata_json: { private: 'hidden' }, source_email_message_id: 'private-header' }] });
    const result = await h.create();
    expect(result.ticket).toEqual({ id: 20, agency_id: 2, source_channel: 'app', subject: 'Related work', status: 'open' });
    expect(JSON.stringify(result)).not.toMatch(/PRIVATE|encrypted-secret|private-header|hidden/);
    expect(h.state().tickets[0].question).toBe('PRIVATE unrelated ticket details');
  });
});

describe('email transport is determined by the actual scoped ticket type', () => {
  it('keeps the legacy app relationship out of the email-only ticket sender', async () => {
    const database = { execute: vi.fn(async () => [[{ id: 20, agency_id: 2, source_channel: 'app' }]]) };
    expect(await resolveConversationEmailTicket({ channel: 'email', agency_id: 2, support_ticket_id: 20 }, database)).toBeNull();
    expect(database.execute.mock.calls[0][1]).toEqual([20, 2]);
  });

  it.each(['portal', 'credentialing', 'unexpected_source'])('fails closed for an unrecognized %s canonical association', async source_channel => {
    const database = { execute: vi.fn(async () => [[{ id: 20, agency_id: 2, source_channel }]]) };
    await expect(resolveConversationEmailTicket({ channel: 'email', agency_id: 2, support_ticket_id: 20 }, database))
      .rejects.toMatchObject({ status: 409 });
  });

  it('preserves the canonical email sender and the separate kiosk workflow', async () => {
    const database = { execute: vi.fn(async () => [[{ id: 20, agency_id: 2, source_channel: 'email' }]]) };
    expect(await resolveConversationEmailTicket({ channel: 'email', agency_id: 2, support_ticket_id: 20 }, database)).toMatchObject({ id: 20 });
    expect(isEmailWorkTicket({ source_channel: 'public_web', created_by_source_key: 'office_kiosk_support' })).toBe(false);
    database.execute.mockResolvedValue([[{ id: 20, agency_id: 2, source_channel: 'public_web', created_by_source_key: 'office_kiosk_support' }]]);
    await expect(resolveConversationEmailTicket({ channel: 'email', agency_id: 2, support_ticket_id: 20 }, database)).rejects.toMatchObject({ status: 409 });
    database.execute.mockResolvedValue([[]]);
    await expect(resolveConversationEmailTicket({ channel: 'email', agency_id: 3, support_ticket_id: 20 }, database)).rejects.toMatchObject({ status: 409 });
  });
});
