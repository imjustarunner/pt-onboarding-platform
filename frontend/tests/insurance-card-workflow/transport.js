// Fictional data only. This adapter intentionally has no network transport.
const json = (key, fallback) => JSON.parse(sessionStorage.getItem(key) || 'null') ?? fallback;
const save = (key, data) => sessionStorage.setItem(key, JSON.stringify(data));
const client = {
    id: 61,
    name: 'Rowan Example'
  },
  agencyId = 47;
const policy = {
  insurerName: 'Fictional Silver',
  subscriberFirstName: 'Robin',
  subscriberLastName: 'Example',
  relationshipToSubscriber: 'child',
  memberId: 'TEST-ONLY'
};
const payer = {
  id: 17,
  name: 'Example Health',
  names: ['Fictional Silver'],
  payerId: 'TEST-C',
  eligibilityPayerId: 'TEST-E',
  programType: 'commercial'
};
const sides = () => Object.fromEntries(['primary_front', 'primary_back'].map(k => [k, {
  received: !!sessionStorage.getItem(k),
  encouraged: true,
  needsReplacement: json('replacement', {}).slots?.includes(k) === true
}]));

function task() {
  const slots = sides(),
    missingSlots = Object.keys(slots).filter(k => !slots[k].received);
  return {
    profileId: 72,
    cycle: 'example-cycle',
    receivedAt: missingSlots.length ? null : '2026-12-01T15:00:00Z',
    replacementReason: json('replacement', {}).reason,
    ownerName: 'Robin Example',
    clients: [client],
    state: json('state', missingSlots.length ? 'missing' : 'review'),
    slots,
    missingSlots,
    assignment: 'Designated card review team'
  };
}
export const isApiRateLimited = () => false;
export const apiRateLimitRetryAt = () => 0;
const agency = {
  id: 47,
  name: 'Fictional Practice',
  slug: 'fictional',
  organization_type: 'agency',
  counts: {},
  connection: {},
  enrollments: []
};
const child = {
  client_id: 61,
  full_name: 'Rowan Example',
  agency_id: 47,
  agency_name: agency.name,
  agency_slug: 'fictional',
  client_type: 'clinical',
  organization_type: 'agency',
  relationship_type: 'guardian',
  access_enabled: 1
};
export default {
  defaults: {
    baseURL: '/api'
  },
  async get(url, opts = {}) {
    let data = {
      shares: [],
      accounts: [],
      items: [],
      documents: [],
      events: [],
      services: [],
      grants: [],
      sessions: [],
      subjects: [],
      plans: []
    };
    if (url.endsWith('/read') && opts.params?.resource === 'profile') data = {
      name: client.name,
      branding: {
        clinical: true,
        name: agency.name,
        slug: 'fictional'
      },
      documents: true,
      clientType: 'clinical',
      careAllowed: true
    };
    else if (url.endsWith('/read') && opts.params?.resource === 'card-receipts') data = {
      tasks: [task()]
    };
    else if (url.endsWith('/read')) data = {
      balances: [],
      receipts: [],
      tasks: [],
      items: [],
      shares: []
    };
    else if (url === '/auth/session-lock-config') {
      const t = Date.now();
      data = {
        session: {
          serverNow: t,
          expiresAt: t + 3600000,
          lockAt: t + 1800000,
          lastActivityAt: t,
          phase: 'active'
        }
      };
    } else if (url === '/guardian-portal/overview') data = {
      children: [child],
      programs: [agency]
    };
    else if (url === '/medical-billing/workspace') data = {
      organizations: [agency],
      total: 0,
      claims: [],
      capabilities: {},
      updatedAt: '2026-12-01'
    };
    else if (url.includes('/agencies/') && url.includes('login-theme')) data = {
      agency
    };
    else if (url.includes('agencies') || url.includes('organizations')) data = [agency];
    else if (url === '/guardian-billing/overview') data = {
      clients: [{
        clientId: 61,
        clientName: client.name,
        canManageInsurance: true,
        responsiblePayers: []
      }],
      profiles: [],
      cards: [],
      paymentCards: []
    };
    else if (url.endsWith('/staff/workspace')) data = {
      rows: [task()],
      enabled: false,
      canReview: json('role', 'reviewer') !== 'restricted',
      team: ['Fictional Reviewer']
    };
    else if (url.endsWith('/insurance-cards')) data = {
      tasks: [task()]
    };
    else if (url.endsWith('/insurance')) data = {
      canReviewCards: true,
      insurance: json('policy', {
        primary: {},
        patient: {
          firstName: 'Rowan',
          lastName: 'Example',
          dateOfBirth: '2015-01-01'
        }
      }),
      payers: json('ambiguous', false) ? [payer, {
        ...payer,
        id: 18,
        name: 'Alternative Health',
        payerId: 'TEST-B',
        eligibilityPayerId: 'TEST-B-E'
      }] : [payer],
      policies: [{
        id: 72,
        submittedBy: 'Robin Example',
        primary: policy,
        cardEvidence: {
          primary_front: true,
          primary_back: true
        }
      }]
    };
    else if (url.endsWith('/insurance-card') || url.includes('/file/')) {
      const side = opts.params?.slot || url.split('/').at(-1);
      const f = json(side, {});
      data = new Blob([Uint8Array.from(atob(f.bytes), c => c.charCodeAt(0))], {
        type: f.mime
      });
    } else if (url.endsWith('/billing-offices')) data = {
      items: [{
        id: 42,
        name: 'Test office',
        practice_npi: 'TEST'
      }]
    };
    else if (url.endsWith('/coverage')) {
      const fields = json('policy', {}).primary?.subscriberDob ? [] : [{
        slot: 'primary',
        key: 'subscriberDob',
        label: 'subscriber birth date',
        patient: false
      }];
      data = {
        checks: json('checks', []),
        readiness: [{
          slot: 'primary',
          fields
        }],
        blockers: []
      };
    } else if (url.endsWith('/documentation-readiness')) data = {
      evidence: {
        uploadedFiles: 0,
        signedForms: 0,
        paperwork: []
      }
    };
    else if (url.endsWith('/settings')) data = {
      responsibleParty: {
        kind: 'account',
        userId: 19,
        contact: {
          fullName: 'Riley Example',
          address: '12 Fiction Lane',
          city: 'Example City',
          state: 'CO',
          postalCode: '00000'
        }
      },
      accounts: [{
        id: 19,
        name: 'Riley Example',
        address: '12 Fiction Lane'
      }]
    };
    return {
      data
    };
  },
  async post(url, body) {
    if (url === '/auth/identify') return {
      data: {
        matched: true,
        login: {
          method: 'password'
        },
        normalizedUsername: body.username
      }
    };
    if (url === '/auth/login') {
      if (!['guardian@example.invalid', 'reviewer@example.invalid', 'restricted@example.invalid'].includes(body.username) || body.password !== 'fictional-pass') throw Error('Invalid fixture login');
      const guardian = body.username.startsWith('guardian');
      save('role', guardian ? 'guardian' : body.username.split('@')[0]);
      return {
        data: {
          user: {
            id: guardian ? 711 : 901,
            role: guardian ? 'client_guardian' : 'support',
            first_name: guardian ? 'Robin' : 'Test',
            last_name: 'Example',
            billingAgencyIds: guardian ? [] : [47]
          },
          token: 'local-fixture-only',
          sessionId: 'local-fixture',
          agencies: [agency]
        }
      };
    }
    if (url.includes('/read/')) return {
      data: {
        fields: {
          groupNumber: 'FICTIONAL-GROUP'
        }
      }
    };
    if (url.endsWith('/upload')) {
      if (json('replacement', {}).slots?.includes(body.get('slot'))) {
        sessionStorage.removeItem('replacement');
        save('state', 'review');
      }
      const file = body.get('file');
      save(body.get('slot'), {
        bytes: btoa(String.fromCharCode(...new Uint8Array(await file.arrayBuffer()))),
        mime: file.type
      });
    } else if (url.endsWith('/action')) {
      if (body.action === 'replace') save('replacement', {
        slots: body.slots,
        reason: body.reason
      });
      save('state', body.action === 'complete' ? 'complete' : 'missing');
    } else if (url.endsWith('/check')) {
      const status = json('nextResult', 'active_reported');
      const checks = json('checks', []),
        id = 73 + checks.length;
      const row = {
        id,
        policy_slot: body.slot,
        created_at: '2026-12-11T12:00:00Z',
        status: status === 'unavailable' ? 'error' : 'returned',
        evidence: status === 'unavailable' ? {
          failure: {
            message: 'Fictional payer unavailable'
          }
        } : {
          summary: {
            status
          }
        }
      };
      save('checks', [row, ...checks]);
      if (status === 'unavailable') throw {
        response: {
          data: {
            error: {
              message: 'Fictional payer unavailable',
              coverageCheckId: id
            }
          }
        }
      };
    }
    return {
      data: {}
    };
  },
  async put(url, body) {
    if (!url.endsWith('/insurance')) throw Error('Unexpected fixture write');
    if (sessionStorage.getItem('failSave')) {
      sessionStorage.removeItem('failSave');
      throw {
        response: {
          data: {
            error: {
              message: 'Fictional save interrupted'
            }
          }
        }
      };
    }
    save('policy', body);
    return {
      data: {
        insurance: json('policy', {}),
        missingClaimFields: []
      }
    };
  }
};