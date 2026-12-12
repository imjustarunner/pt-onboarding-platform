import {
  nluHeroes
} from '../../frontend/src/constants/nluWebsite.js';
import {
  ITSCO_PUBLIC_SECTIONS
} from '../../frontend/src/utils/publicDomainRouting.js';
import {
  pages as auricwell
} from '../../frontend/src/auricwell/website/render.mjs';
import {
  pages as michael
} from '../../frontend/src/michael/site.mjs';
import {
  pages as sstc
} from '../../frontend/src/sstc/website/render.mjs';
import {
  plotlinePages
} from '../../frontend/src/content/plotlineWebsite.js';
import {
  plotlineLegalPages
} from '../../frontend/src/content/plotlineLegal.js';
import {
  fundthredPages
} from '../../frontend/src/content/fundthredWebsite.js';
import {
  skillBuildersPages,
  skillBuildersPath
} from '../../frontend/src/content/skillBuildersWebsite.js';
import {
  tenantLegalProfiles,
  tenantLegalLinks
} from '../../frontend/src/content/tenantLegalProfiles.js';
export const tenantSurfaces = [{
  slug: 'itsco',
  careers: true,
  providers: true
}, {
  slug: 'nlu',
  careers: true,
  providers: true
}, {
  slug: 'tisi',
  careers: true,
  providers: true
}, {
  slug: 'mh4kidz',
  careers: true,
  providers: false
}, {
  slug: 'kimi',
  careers: true,
  providers: false
}];
export const sitePages = {
  'https://www.itsco.health': [...ITSCO_PUBLIC_SECTIONS, 'careers', ...Object.keys(skillBuildersPages)
    .map(k => skillBuildersPath(k).replace(/^\//, ''))
  ],
  'https://nextleveluplcc.com': ['', 'about', 'services', 'tutoring', 'counseling', 'therapy-tutoring',
    'learning-center', 'providers', 'how-it-works', 'resources', 'contact', 'enroll',
    'make-a-referral', 'careers'
  ],
  'https://theinnerstrengthinstitute.com': ['', 'men', 'boys', 'athletes', 'providers', 'resources',
    'contact', 'enroll', 'make-a-referral', 'careers'
  ],
  'https://risereviveco.com': ['', 'about', 'services', 'approach', 'resources', 'join', 'contact',
    'enroll', 'make-a-referral'
  ],
  'https://mh4kidz.org': ['', 'about', 'join', 'programs', 'volunteer', 'involved', 'impact',
    'resources', 'contact', 'donate', 'unplugged', 'enroll', 'make-a-referral'
  ],
  'https://kimicain.com': ['', 'about', 'services', 'packages', 'counseling', 'resources', 'contact',
    'enroll', 'make-a-referral'
  ],
  'https://mentalrange.org': ['', 'about', 'network', 'providers', 'impact', 'involved', 'contact',
    'resources', 'referral-network'
  ],
  'https://plottwistco.com': ['', 'about', 'services', 'contact', 'careers',
    'services/medical-billing', 'services/credentialing', 'services/people-operations'
  ],
  'https://plotlinepo.com': Object.keys({
    ...plotlinePages,
    ...plotlineLegalPages
  }).map(k => k === 'home' ? '' : k),
  'https://auricwell.com': [...Object.keys(auricwell), 'demo', 'itscoreferrals', 'nlureferrals',
    'innerstrengthreferrals'
  ],
  'https://fundthred.com': Object.keys(fundthredPages).map(k => k === 'home' ? '' : k),
  'https://michaelvmendez.com': Object.keys(michael),
  'https://summitstatstc.com': Object.keys(sstc),
  'https://schoolcarebridge.org': ['', 'for-schools', 'for-agencies', 'for-families', 'how-it-works',
    'partners', 'programs', 'resources', 'about', 'security', 'pricing', 'contact', 'demo', 'terms',
    'privacypolicy', 'platformhipaa', 'messaging'
  ],
  'https://familycommandcenterhub.com': [''],
  'https://kiosk.auricwell.com': [''],
  'https://kiosk.plottwisthq.com': [''],
  'https://437.plottwisthq.com': [''],
  'https://office1.plottwisthq.com': ['']
};
sitePages['https://nextleveluplcc.com'].push(...Object.keys(nluHeroes).map(k => k === 'home' ? '' : k));
for (const p of Object.values(tenantLegalProfiles)) {
  if (sitePages[p.origin]) sitePages[p.origin].push(...tenantLegalLinks(p).map(l => l.path.replace(/^\//,
    '')));
}
export function catalog() {
  const rows = new Map();

  function add(url, kind = 'public-page', critical = false) {
    rows.set(url, {
      url,
      kind,
      critical: critical || rows.get(url)?.critical || false
    });
  }
  for (const [origin, paths] of Object.entries(sitePages))
    for (const p of paths) add(new URL('/' + p, origin).href, 'public-page', p === '' && [
      'https://www.itsco.health', 'https://auricwell.com', 'https://plotlinepo.com'
    ].includes(origin));
  for (const t of tenantSurfaces) {
    if (t.careers) add(`https://plotlinepo.com/${t.slug}`, 'tenant-careers', true);
    if (t.providers) add(`https://auricwell.com/${t.slug}/providers`, 'tenant-providers', true);
    add(`https://app.itsco.health/careers/${t.slug}`, 'retained-careers-alias');
  }
  add('https://www.itsco.health/careers', 'tenant-careers', true);
  return [...rows.values()].sort((a, b) => a.url.localeCompare(b.url));
}
export const allowedOrigins = new Set(catalog().map(r => new URL(r.url).origin));
export function permittedUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && allowedOrigins.has(u.origin) && !u.username && !u.password && !u
      .search && !
      /\/(?:admin|guardian|clients|sign|intake|secure-message|interview|onboarding|api)(?:\/|$)/.test(u
        .pathname);
  } catch {
    return false;
  }
}

