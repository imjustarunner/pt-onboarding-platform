import { describeEnrollmentOpening } from './enrollmentOpeningPreference.service.js';
import {withoutQuickProviderSelection} from '../utils/intakeProviderPreference.js';
import {resolveLearningInquiry} from './learningEnrollment.service.js';
import pool from '../config/database.js';
import * as ClientExchange from './clientExchange.service.js';
import {
  buildPublicFormBranding,
  requestBaseUrl
} from './publicFormBranding.service.js';
import { notifyNewProspectiveInquiry } from './clientNotifications.service.js';
import User from '../models/User.model.js';
import ClientGuardian from '../models/ClientGuardian.model.js';
import Agency from '../models/Agency.model.js';
import ClientNotes from '../models/ClientNotes.model.js';
import EmailService from './email.service.js';
import { sendGuardianNotificationEmail } from './guardianNotificationEmail.service.js';
import { pickTenantWelcomeUrl } from '../content/tenantBrandAssets.js';
import {
  SELF_QUICK_CONCERN_OPTIONS,
  DEPENDENT_QUICK_CONCERN_OPTIONS,
  COUPLE_QUICK_CONCERN_OPTIONS,
  FAMILY_QUICK_CONCERN_OPTIONS
} from '../constants/adaptiveQuickConcerns.js';
import { applyDevFillAfterIntakeCreate, resolveDevFillContext } from './devFill.service.js';
import TherapyEnrollmentUnit from '../models/TherapyEnrollmentUnit.model.js';

function parseJson(value, fallback = null) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

const INTAKE_SERVICE_TYPES = new Set(['counseling', 'tutoring', 'coaching', 'consulting', 'evaluation']);

const ENROLLMENT_SUBJECT_KEYS = ['myself', 'dependent', 'representative', 'couple', 'family'];

export function defaultEnrollmentSubjects() {
  return { myself: true, dependent: true, representative: true, couple: true, family: true };
}

export function normalizeEnrollmentSubjects(raw) {
  const base = defaultEnrollmentSubjects();
  if (!raw || typeof raw !== 'object') return { ...base };
  const next = { ...base };
  for (const key of ENROLLMENT_SUBJECT_KEYS) {
    if (Object.prototype.hasOwnProperty.call(raw, key)) {
      const v = raw[key];
      next[key] = v === true || v === 1 || v === '1' || v === 'true';
    }
  }
  if (!ENROLLMENT_SUBJECT_KEYS.some((k) => next[k])) next.myself = true;
  return next;
}

export function isEnrollmentSubjectEnabled(subjects, whoFor) {
  const normalized = normalizeEnrollmentSubjects(subjects);
  const key = String(whoFor || '').trim().toLowerCase();
  if (key === 'self' || key === 'myself') return !!normalized.myself;
  if (key === 'dependent' || key === 'child' || key === 'legal') return !!normalized.dependent;
  if (key === 'representative' || key === 'adult_representative' || key === 'adult-rep') {
    return !!normalized.representative;
  }
  if (key === 'couple' || key === 'couples') return !!normalized.couple;
  if (key === 'family') return !!normalized.family;
  return true;
}

function defaultDisplayNameForServiceType(serviceType) {
  const st = String(serviceType || '').toLowerCase();
  if (st === 'counseling') return 'Counseling';
  if (st === 'tutoring') return 'Tutoring';
  if (st === 'coaching') return 'Life Coaching';
  if (st === 'consulting') return 'Consulting';
  if (st === 'evaluation') return 'Testing / evaluation';
  return st ? st.charAt(0).toUpperCase() + st.slice(1) : 'Services';
}

function defaultIntroBlurbForServiceType(serviceType) {
  const st = String(serviceType || '').toLowerCase();
  if (st === 'counseling') {
    return 'Start an intake for counseling and behavioral health services.';
  }
  if (st === 'tutoring') {
    return 'Start an intake for tutoring and academic support.';
  }
  if (st === 'coaching') {
    return 'Start an intake for coaching services.';
  }
  if (st === 'consulting') {
    return 'Start an intake for consulting services.';
  }
  return 'Start your intake.';
}

async function listIntakeServices(agencyRow) {
  try {
    const [rows] = await pool.execute(
      `SELECT service_type, display_name, intro_blurb, sort_order
       FROM agency_public_service_types
       WHERE agency_id = ? AND is_enabled = 1
       ORDER BY sort_order ASC, service_type ASC`,
      [Number(agencyRow.id)]
    );
    const mapped = (rows || [])
      .filter((r) => INTAKE_SERVICE_TYPES.has(String(r.service_type || '').toLowerCase()))
      .map((r) => ({
        serviceType: String(r.service_type || '').toLowerCase(),
        displayName: r.display_name || defaultDisplayNameForServiceType(r.service_type),
        introBlurb: r.intro_blurb || defaultIntroBlurbForServiceType(r.service_type),
        sortOrder: Number(r.sort_order) || 0
      }));
    if (mapped.length) return mapped;
  } catch {
    /* table may not exist in older envs */
  }

  const orgType = String(agencyRow.organization_type || 'agency').toLowerCase();
  if (orgType === 'tutoring' || orgType === 'learning') {
    return [
      {
        serviceType: 'tutoring',
        displayName: 'Tutoring',
        introBlurb: defaultIntroBlurbForServiceType('tutoring'),
        sortOrder: 0
      }
    ];
  }
  if (orgType === 'life_coach') {
    return [
      {
        serviceType: 'coaching',
        displayName: 'Life Coaching',
        introBlurb: defaultIntroBlurbForServiceType('coaching'),
        sortOrder: 0
      }
    ];
  }
  if (orgType === 'consultant') {
    return [
      {
        serviceType: 'consulting',
        displayName: 'Consulting',
        introBlurb: defaultIntroBlurbForServiceType('consulting'),
        sortOrder: 0
      }
    ];
  }
  return [
    {
      serviceType: 'counseling',
      displayName: 'Counseling',
      introBlurb: defaultIntroBlurbForServiceType('counseling'),
      sortOrder: 0
    }
  ];
}

function verticalFromServiceType(serviceType, organizationType) {
  const st = String(serviceType || '').toLowerCase();
  if (st === 'counseling') return 'clinical';
  if (['tutoring','evaluation'].includes(st)) return 'tutoring';
  if (st === 'coaching') return 'life_coach';
  if (st === 'consulting') return 'consultant';
  return verticalFromOrgType(organizationType);
}

async function resolveAgency(agencySlugOrId) {
  return ClientExchange.getPublicOfficeIntakeAgency(agencySlugOrId);
}

async function loadAgencyRow(agencySlugOrId) {
  const slug = String(agencySlugOrId || '').trim();
  if (!slug) return null;
  const cols = `id, name, slug, portal_url, organization_type, logo_url, logo_path, color_palette, feature_flags, public_booking_settings, careers_page_json, theme_settings, phone_number, phone_extension, onboarding_team_email, support_team_email`;
  if (/^\d+$/.test(slug)) {
    const [rows] = await pool.execute(
      `SELECT ${cols}
       FROM agencies WHERE id = ? AND is_active = 1 LIMIT 1`,
      [Number(slug)]
    );
    return rows[0] || null;
  }
  const [rows] = await pool.execute(
    `SELECT ${cols}
     FROM agencies
     WHERE (slug = ? OR portal_url = ?) AND is_active = 1
     LIMIT 1`,
    [slug, slug]
  );
  return rows[0] || null;
}

async function loadPathwayTemplate(verticalKey) {
  try {
    const [rows] = await pool.execute(
      `SELECT vertical_key, name, description, fields_json
       FROM adaptive_intake_pathway_templates
       WHERE vertical_key = ?
       LIMIT 1`,
      [verticalKey]
    );
    if (!rows[0]) return null;
    return {
      verticalKey: rows[0].vertical_key,
      name: rows[0].name,
      description: rows[0].description,
      fields: parseJson(rows[0].fields_json, [])
    };
  } catch {
    return null;
  }
}

function verticalFromOrgType(organizationType) {
  const t = String(organizationType || 'agency').toLowerCase();
  if (t === 'life_coach') return 'life_coach';
  if (t === 'consultant') return 'consultant';
  if (t === 'tutoring' || t === 'learning') return 'tutoring';
  return 'clinical';
}

export async function findFullIntakePublicKey(agencyId, { serviceType = '' } = {}) {
  try {
    const AgencyOfficeIntakeMaster = (await import('../models/AgencyOfficeIntakeMaster.model.js')).default;
    const AgencyChannelIntakeMaster = (await import('../models/AgencyChannelIntakeMaster.model.js')).default;
    const IntakeLink = (await import('../models/IntakeLink.model.js')).default;
    const { isTutoringMasterServiceType } = await import('../constants/masterFormChannels.js');

    if (serviceType === 'bridge') {
      const [rows] = await pool.execute(`SELECT public_key, title, form_type FROM intake_links
        WHERE organization_id = ? AND master_channel = 'bridge' AND language_code = 'en'
          AND inherits_office_master = 1 AND is_active = 1 LIMIT 1`, [agencyId]);
      const link = rows[0];
      return link ? { publicKey: link.public_key, title: link.title, formType: link.form_type } : null;
    }
    if (isTutoringMasterServiceType(serviceType)) {
      const tutoringMaster = await AgencyChannelIntakeMaster.getOrCreateForAgency(agencyId, {
        channel: 'tutoring',
        languageCode: 'en'
      });
      const wanted = ['assessment', 'evaluation'].includes(String(serviceType).toLowerCase())
        ? String(serviceType).toLowerCase()
        : 'intake';
      const shellId = AgencyChannelIntakeMaster.publishedPublicKeyFor(tutoringMaster, wanted);
      if (shellId) {
        const shell = await IntakeLink.findById(shellId);
        if (shell?.is_active && shell.public_key && (wanted === 'intake' || shell.form_type === wanted)) {
          return {
            publicKey: shell.public_key,
            title: shell.title,
            formType: shell.form_type || wanted
          };
        }
      }
      return null; // A learning inquiry must never fall through to a counseling packet.
    }

    // Prefer (and lazily create) the Master Office published shell for Join In-Depth.
    let officeMaster = null;
    try {
      officeMaster = await AgencyOfficeIntakeMaster.getOrCreateForAgency(agencyId, {
        languageCode: 'en'
      });
    } catch {
      officeMaster = await AgencyOfficeIntakeMaster.findByAgencyLanguage(agencyId, 'en');
    }
    if (officeMaster?.published_intake_link_id) {
      const shell = await IntakeLink.findById(officeMaster.published_intake_link_id);
      if (shell?.is_active && shell.public_key) {
        return {
          publicKey: shell.public_key,
          title: shell.title,
          formType: shell.form_type || 'intake'
        };
      }
    }
    // intake_links has no agency_id — organization_id is the tenant for agency-scoped links.
    const [rows] = await pool.execute(
      `SELECT public_key, title, form_type
       FROM intake_links
       WHERE organization_id = ?
         AND scope_type = 'agency'
         AND is_active = 1
         AND COALESCE(master_channel, '') <> 'bridge'
         AND (form_type IS NULL OR form_type IN ('intake', 'public_form', ''))
       ORDER BY updated_at DESC, id DESC
       LIMIT 1`,
      [agencyId]
    );
    return rows[0]
      ? { publicKey: rows[0].public_key, title: rows[0].title, formType: rows[0].form_type }
      : null;
  } catch {
    return null;
  }
}

async function listProviderPreview(agencyId, { limit = 6 } = {}) {
  try {
    const [rows] = await pool.execute(
      `SELECT u.id, u.first_name, u.last_name, u.title, u.service_focus,
              u.provider_accepting_new_clients, u.profile_image_url
       FROM users u
       INNER JOIN user_agencies ua ON ua.user_id = u.id AND ua.agency_id = ?
       WHERE u.is_active = 1
         AND (u.role IN ('provider', 'counselor', 'therapist', 'coach', 'tutor', 'consultant', 'employee')
              OR ua.role IN ('provider', 'counselor', 'coach', 'tutor'))
         AND (u.provider_accepting_new_clients IS NULL OR u.provider_accepting_new_clients = 1)
       ORDER BY u.last_name ASC, u.first_name ASC
       LIMIT ${Math.min(Number(limit) || 6, 12)}`,
      [agencyId]
    );
    return rows.map((r) => ({
      id: r.id,
      displayName: `${r.first_name || ''} ${r.last_name || ''}`.trim(),
      name: `${r.first_name || ''} ${r.last_name || ''}`.trim(),
      credentials: r.title || null,
      specialties: r.service_focus
        ? String(r.service_focus)
            .split(/[,;|]/)
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 4)
        : [],
      photoUrl: r.profile_image_url || null,
      modality: null,
      nextAvailable: null
    }));
  } catch {
    return [];
  }
}

// Address assistance uses the same active organization and enabled service list
// as the public join form, without loading people, answers or full intake links.
export async function getAdaptiveAddressEditContext(agencySlugOrId, serviceType) {
  const requested = String(serviceType || '').trim().toLowerCase();
  if (!INTAKE_SERVICE_TYPES.has(requested)) return null;
  const agencyRow = await loadAgencyRow(agencySlugOrId);
  if (!agencyRow) return null;
  const services = await listIntakeServices(agencyRow);
  if (!services.some(service => service.serviceType === requested)) return null;
  return { agencyId: Number(agencyRow.id), serviceType: requested };
}

// Website entry pages need only the agency's published service paths. Do not
// provision intake masters/links or load provider records during this read.
export async function getPublicCareEnrollmentCatalog(agencySlug) {
  const agency = await loadAgencyRow(agencySlug);
  if (!agency) return null;
  return { agency, intakeServices: await listIntakeServices(agency) };
}

export async function getAdaptiveIntakeConfig(agencySlugOrId, req, options = {}) {
  const agencyRow = await loadAgencyRow(agencySlugOrId);
  if (!agencyRow) return null;

  const intakeServices = await listIntakeServices(agencyRow);
  const requestedServiceType = String(options.serviceType || req?.query?.serviceType || '').trim().toLowerCase();
  const activeService =
    intakeServices.find((s) => s.serviceType === requestedServiceType) ||
    (intakeServices.length === 1 ? intakeServices[0] : null);

  const vertical = activeService
    ? verticalFromServiceType(activeService.serviceType, agencyRow.organization_type)
    : verticalFromOrgType(agencyRow.organization_type);
  const bridge = activeService?.serviceType === 'tutoring' && req?.query?.program === 'bridge';
  const [practitionerTemplate, fullIntake, providers] = await Promise.all([
    vertical === 'clinical' ? null : loadPathwayTemplate(vertical),
    findFullIntakePublicKey(agencyRow.id, { serviceType: bridge ? 'bridge' : requestedServiceType || activeService?.serviceType }),
    ['false', false].includes(req?.query?.includeProviderPreview) ? [] : listProviderPreview(agencyRow.id)
  ]);

  let branding = null;
  try {
    branding = await buildPublicFormBranding({
      enrollmentChannel: activeService?.serviceType,
      organization: agencyRow,
      agency: agencyRow,
      baseUrl: requestBaseUrl(req)
    });
  } catch {
    branding = null;
  }

  const concernOptions =
    vertical === 'clinical'
      ? SELF_QUICK_CONCERN_OPTIONS
      : [
          { value: 'goals', label: 'Goals & growth' },
          { value: 'stress', label: 'Stress / overwhelm' },
          { value: 'career', label: 'Career / performance' },
          { value: 'relationships', label: 'Relationships' },
          { value: 'skills', label: 'Skill building' },
          { value: 'other', label: 'Other' }
        ];

  const careersPage = parseJson(agencyRow.careers_page_json, null);
  const decorHero = careersPage
    ? {
        heroImageUrl: careersPage.heroImageUrl || null,
        heroImageAlt: careersPage.heroImageAlt || null,
        heroFrameStyle: careersPage.heroFrameStyle || null,
        heroImagePosition: careersPage.heroImagePosition || null
      }
    : null;

  return {
    agency: {
      id: agencyRow.id,
      name: agencyRow.name,
      slug: agencyRow.slug || agencyRow.portal_url,
      organizationType: agencyRow.organization_type || 'agency'
    },
    branding,
    decorHero,
    intakeServices,
    activeService: activeService
      ? {
          serviceType: activeService.serviceType,
          displayName: activeService.displayName,
          introBlurb: activeService.introBlurb
        }
      : null,
    vertical,
    pathways: {
      quick: { enabled: true },
      full: {
        enabled: !!fullIntake?.publicKey,
        publicKey: fullIntake?.publicKey || null,
        title: fullIntake?.title || null,
        disabledReason: fullIntake?.publicKey
          ? null
          : 'A full intake packet has not been published yet. Use Quick Prospective or contact the organization.'
      }
    },
    exchangeEssentialsRequired: vertical === 'clinical' && ['itsco','auricwell-qa-demo'].includes(agencySlugKey(agencyRow)),
    concernOptions,
    selfConcernOptions: vertical === 'clinical' ? SELF_QUICK_CONCERN_OPTIONS : concernOptions,
    dependentConcernOptions: vertical === 'clinical' ? DEPENDENT_QUICK_CONCERN_OPTIONS : concernOptions,
    coupleConcernOptions: vertical === 'clinical' ? COUPLE_QUICK_CONCERN_OPTIONS : concernOptions,
    familyConcernOptions: vertical === 'clinical' ? FAMILY_QUICK_CONCERN_OPTIONS : concernOptions,
    practitionerFrame: practitionerTemplate,
    providerPreview: providers,
    copy: mergeJoinLandingCopy(vertical, agencyRow, activeService),
    themeImageUrl: resolveJoinThemeImage(agencyRow, activeService),
    supportContact: await resolveClientFacingSupport(agencyRow)
  };
}

function agencySlugKey(agencyRow = {}) {
  return String(agencyRow.slug || agencyRow.portal_url || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '');
}

function formatUsPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  if (digits.length === 11 && digits.startsWith('1')) {
    return `${digits.slice(1, 4)}-${digits.slice(4, 7)}-${digits.slice(7)}`;
  }
  return String(raw || '').trim();
}

/** Client-facing support from the tenant config (never invent fake @slug.health for other tenants). */
export async function resolveClientFacingSupport(agencyRow = {}) {
  const slug = agencySlugKey(agencyRow);
  let email = String(
    agencyRow.support_team_email ||
      agencyRow.supportTeamEmail ||
      agencyRow.supportEmail ||
      ''
  ).trim();

  if (!email && agencyRow.id) {
    try {
      const { default: EmailSenderIdentity } = await import('../models/EmailSenderIdentity.model.js');
      const supportIdentity = await EmailSenderIdentity.findByAgencyAndIdentityKey(
        agencyRow.id,
        'support'
      );
      email = String(supportIdentity?.from_email || '').trim();
    } catch {
      /* ignore */
    }
  }

  if (!email) {
    email = String(agencyRow.onboarding_team_email || '').trim();
  }

  // ITSCO historically uses support@itsco.health when nothing else is configured
  if (!email && slug === 'itsco') {
    email = 'support@itsco.health';
  }

  const rawPhone = agencyRow.phone_number || agencyRow.phone || '';
  const digits = String(rawPhone).replace(/\D/g, '');
  const isTollFree = digits === '8334448726' || digits === '18334448726';
  const extRaw = String(agencyRow.phone_extension || agencyRow.phoneExtension || '').trim();
  // Keep phone and extension separate so public UIs can format once (avoids "Ext 0 Ext 0").
  if (slug === 'itsco' || isTollFree || !digits) {
    return {
      email: email || 'support@itsco.health',
      phone: '719-657-7444',
      phoneExtension: extRaw || '0',
      tel: '+17196577444,0'
    };
  }
  const formatted = formatUsPhone(rawPhone);
  const extDigits = extRaw.replace(/\D/g, '');
  return {
    email: email || null,
    phone: formatted,
    phoneExtension: extRaw || null,
    tel: `+1${digits}${extDigits ? `,${extDigits}` : ''}`
  };
}

export function resolveJoinThemeImage(agencyRow = {}, activeService = null) {
  const slug = agencySlugKey(agencyRow);
  const seasonal = pickTenantWelcomeUrl(slug);
  if (seasonal) return seasonal;
  const serviceType = String(activeService?.serviceType || '').toLowerCase();
  const hay = `${slug} ${agencyRow.name || ''}`.toLowerCase();
  const isNlu = hay.includes('nlu') || hay.includes('new life') || hay.includes('newlife');
  if (serviceType === 'tutoring' || (isNlu && serviceType === 'tutoring')) {
    return '/assets/intake-themes/bluetutoringtheme.jpg';
  }
  if (isNlu) return '/assets/intake-themes/blueintakethemecounseling.jpg';
  return '/assets/intake-themes/greenintakethemecounseling.jpg';
}

function defaultJoinLanding(vertical, agencyName) {
  const org = agencyName || 'our team';
  const base = {
    welcomeTitle: `Welcome to ${org}!`,
    welcomeGlad: "We're so glad you're here.",
    welcomeLead: `Let's find the right place to start. Choose the type of enrollment that works best for you with ${org}. You can always add more details later or reach out if you need help.`,
    sidebarScript: "You're Not Alone.",
    sidebarTagline: 'HEAL • GROW • THRIVE',
    value1: 'Supportive & Welcoming',
    value2: 'Personalized to Your Needs',
    value3: 'Focused on Growth & Well-Being',
    helpTitle: 'Need Help?',
    helpBody: "We're here for you.",
    sendMessage: 'Send Us a Message',
    slogan: 'Better Days Start Here.',
    welcomeSubtitle: `Choose the type of enrollment that works best for you with ${org}. You can always add more details later.`,
    quickTitle: 'Initial Interest Form',
    quickTagline: 'A short form to get you started.',
    quickDescription: 'Perfect if you are exploring services and want our team to follow up.',
    quickDuration: '1–5 min',
    quickBullets: ['Basic contact information', 'Reason for seeking support', 'Preferred communication method'],
    quickCta: 'Start Form →',
    quickFooter: 'You will complete the full client enrollment packet at a later time.',
    fullTitle: 'Client Enrollment Packet',
    fullTagline: 'A comprehensive enrollment experience.',
    fullDescription: 'Best when you are ready to provide full information for personalized care.',
    fullDuration: '10–20 min',
    fullBullets: ['All basic information', 'Detailed history & concerns', 'Documents & signatures'],
    fullCta: 'Start Full Enrollment Packet →',
    fullFooter: 'Following the completion, you will be ready to begin services with a provider.'
  };
  if (vertical === 'life_coach') {
    return {
      ...base,
      welcomeSubtitle: `Choose how you’d like to connect with ${org}. You can start light and add details later.`,
      quickTitle: 'Quick Interest Form',
      fullTitle: 'Coaching Enrollment'
    };
  }
  if (vertical === 'consultant') {
    return {
      ...base,
      welcomeSubtitle: `Tell us a little about your needs, or complete a full enrollment for ${org}.`,
      quickTitle: 'Quick Inquiry',
      fullTitle: 'Consulting Enrollment'
    };
  }
  if (vertical === 'tutoring') {
    return {
      ...base,
      welcomeSubtitle: `Start with a short interest form or a full tutoring enrollment for ${org}.`,
      sidebarTagline: 'LEARN • GROW • THRIVE',
      value3: 'Focused on Learning & Confidence',
      quickTitle: 'Quick Interest Form',
      fullTitle: 'Tutoring Enrollment'
    };
  }
  return base;
}

function isJoinLandingFlat(value) {
  if (!value || typeof value !== 'object') return false;
  return !!(
    value.layout
    || value.intakeStartLayout
    || value.quickTitle
    || value.welcomeLead
    || Object.prototype.hasOwnProperty.call(value, 'welcomeTitle')
    || Object.prototype.hasOwnProperty.call(value, 'welcomeGlad')
  );
}

function pickJoinLandingScoped(saved, serviceKey) {
  if (!saved || typeof saved !== 'object') return {};
  const nested = saved[serviceKey];
  if (isJoinLandingFlat(nested)) return nested;
  if (isJoinLandingFlat(saved.default)) return saved.default;
  if (isJoinLandingFlat(saved)) return saved;
  return {};
}

export function mergeJoinLandingCopy(vertical, agencyRow, activeService) {
  const defaults = defaultJoinLanding(vertical, agencyRow?.name);
  const theme = parseJson(agencyRow?.theme_settings, {}) || {};
  const saved = theme.joinLanding && typeof theme.joinLanding === 'object' ? theme.joinLanding : {};
  const serviceKey = String(activeService?.serviceType || 'default');
  const scoped = pickJoinLandingScoped(saved, serviceKey);
  const merged = { ...defaults };
  for (const [key, value] of Object.entries(scoped)) {
    if (key === 'quickBullets' || key === 'fullBullets') {
      if (Array.isArray(value)) merged[key] = value.map((v) => String(v || '').trim()).filter(Boolean);
      continue;
    }
    if (key === 'layout' && value && typeof value === 'object') {
      merged.layout = value;
      continue;
    }
    if (key === 'intakeStartLayout' && value && typeof value === 'object') {
      merged.intakeStartLayout = value;
      continue;
    }
    if (key === 'quickSidebarSteps' && Array.isArray(value) && value.length) {
      merged.quickSidebarSteps = value
        .map((step) => ({
          id: String(step?.id || '').trim(),
          label: String(step?.label || '').trim()
        }))
        .filter((step) => step.label);
      continue;
    }
    if (key === 'showChooseProvider' || key === 'showProviderDirectory') {
      merged.showChooseProvider = value === true || value === 1 || value === '1' || value === 'true';
      continue;
    }
    if (key === 'enrollmentSubjects' && value && typeof value === 'object') {
      merged.enrollmentSubjects = normalizeEnrollmentSubjects(value);
      continue;
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      merged[key] = trimmed;
    }
  }
  if (merged.showChooseProvider == null) merged.showChooseProvider = false;
  merged.enrollmentSubjects = normalizeEnrollmentSubjects(merged.enrollmentSubjects);
  if (/non-?judgmental/i.test(String(merged.value1 || ''))) {
    merged.value1 = 'Supportive & Welcoming';
  }
  // Office pathway card copy refresh (keep custom agency wording if they changed these).
  const pathwayCopyRefresh = {
    quickTitle: [['Quick Prospective', 'Initial Interest Form']],
    quickDuration: [['5–10 min', '1–5 min'], ['5-10 min', '1–5 min'], ['~ 5–10 min', '1–5 min']],
    quickCta: [['Start Quick Intake →', 'Start Form →'], ['Start Quick Intake ->', 'Start Form →']],
    quickFooter: [['You can add more details later.', 'You will complete the full client enrollment packet at a later time.']],
    fullTitle: [['In-Depth Intake Packet', 'Client Enrollment Packet'], ['Full Tutoring Intake', 'Tutoring Enrollment'], ['Full Coaching Intake', 'Coaching Enrollment'], ['Full Consulting Intake', 'Consulting Enrollment']],
    fullCta: [
      ['Start Full Intake →', 'Start Full Enrollment Packet →'],
      ['Start Full Intake ->', 'Start Full Enrollment Packet →']
    ],
    fullDuration: [['25–35 min', '10–20 min'], ['25-35 min', '10–20 min'], ['~ 25–35 min', '10–20 min']],
    fullFooter: [['More complete = better personalized care.', 'Following the completion, you will be ready to begin services with a provider.']]
  };
  for (const [field, pairs] of Object.entries(pathwayCopyRefresh)) {
    const current = String(merged[field] || '').trim();
    for (const [from, to] of pairs) {
      if (current === from) {
        merged[field] = to;
        break;
      }
    }
  }
  return merged;
}

function stripEmbeddedPhoneExtension(phone) {
  return String(phone || '')
    .replace(/\s*(?:ext\.?|x)\s*\S+\s*$/i, '')
    .trim();
}

/**
 * Persist join-landing copy plus optional tenant logo / public support contact.
 * Logo and contact live on the agency row (same fields as Company Profile → Branding / Contact).
 */
export async function updateJoinLandingCopy({
  agencySlugOrId,
  serviceType,
  copy = {},
  supportContact = null,
  logoPath = undefined,
  logoUrl = undefined,
  req = null
}) {
  const agencyRow = await loadAgencyRow(agencySlugOrId);
  if (!agencyRow) throw new Error('Organization not found');
  const theme = parseJson(agencyRow.theme_settings, {}) || {};
  const existing = theme.joinLanding && typeof theme.joinLanding === 'object' ? { ...theme.joinLanding } : {};
  const key = String(serviceType || '').trim().toLowerCase() || 'default';
  const prev = existing[key] && typeof existing[key] === 'object' ? existing[key] : {};
  const next = { ...prev };
  for (const [field, value] of Object.entries(copy || {})) {
    if (field === 'quickBullets' || field === 'fullBullets') {
      next[field] = Array.isArray(value) ? value.map((v) => String(v || '').trim()).filter(Boolean) : prev[field];
      continue;
    }
    if ((field === 'layout' || field === 'intakeStartLayout') && value && typeof value === 'object') {
      next[field] = value;
      continue;
    }
    if (field === 'showChooseProvider' || field === 'showProviderDirectory') {
      next.showChooseProvider = value === true || value === 1 || value === '1' || value === 'true';
      continue;
    }
    if (field === 'enrollmentSubjects' && value && typeof value === 'object') {
      next.enrollmentSubjects = normalizeEnrollmentSubjects(value);
      continue;
    }
    if (typeof value === 'boolean') {
      next[field] = value;
      continue;
    }
    if (typeof value === 'string') next[field] = value;
  }
  existing[key] = next;
  theme.joinLanding = existing;

  const agencyPatch = { themeSettings: theme };
  if (logoPath !== undefined) {
    const path = logoPath ? String(logoPath).trim().slice(0, 500) : null;
    agencyPatch.logoPath = path;
    if (path) agencyPatch.logoUrl = null;
  }
  if (logoUrl !== undefined && logoPath === undefined) {
    const url = logoUrl ? String(logoUrl).trim().slice(0, 1000) : null;
    agencyPatch.logoUrl = url;
    if (url) agencyPatch.logoPath = null;
  }
  if (supportContact && typeof supportContact === 'object') {
    if (supportContact.phone !== undefined) {
      agencyPatch.phoneNumber = stripEmbeddedPhoneExtension(supportContact.phone).slice(0, 40) || null;
    }
    if (supportContact.phoneExtension !== undefined) {
      agencyPatch.phoneExtension = String(supportContact.phoneExtension || '').trim().slice(0, 20) || null;
    }
    if (supportContact.email !== undefined) {
      const email = String(supportContact.email || '').trim().slice(0, 255) || null;
      agencyPatch.supportTeamEmail = email;
      // Keep public /support page in sync (it reads onboarding_team_email).
      agencyPatch.onboardingTeamEmail = email;
    }
  }

  await Agency.update(agencyRow.id, agencyPatch);
  const refreshed = await loadAgencyRow(agencyRow.id);
  const row = refreshed || { ...agencyRow, theme_settings: theme };
  let branding = null;
  try {
    branding = await buildPublicFormBranding({
      organization: row,
      agency: row,
      enrollmentChannel: key,
      baseUrl: requestBaseUrl(req)
    });
  } catch {
    branding = null;
  }
  return {
    copy: mergeJoinLandingCopy(
      verticalFromServiceType(key, row.organization_type),
      row,
      { serviceType: key }
    ),
    branding,
    supportContact: await resolveClientFacingSupport(row)
  };
}

function normalizeBirthdate(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

function humanizeToken(value) {
  return String(value || '')
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

const MODALITY_LABELS = {
  in_person: 'In person',
  virtual: 'Virtual',
  either: 'No preference'
};

const TIME_OF_DAY_LABELS = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  flexible: 'Flexible'
};

function labelModality(value) {
  return MODALITY_LABELS[String(value || '').trim()] || humanizeToken(value);
}

function labelTimeOfDay(value) {
  return TIME_OF_DAY_LABELS[String(value || '').trim()] || humanizeToken(value);
}

function formatStructuredAddress(address, fallback) {
  if (address && typeof address === 'object') {
    const line1 = [address.street, address.apt].map((v) => String(v || '').trim()).filter(Boolean).join(', ');
    const line2 = [address.city, address.state, address.zip].map((v) => String(v || '').trim()).filter(Boolean).join(', ');
    const formatted = [line1, line2].filter(Boolean).join(', ');
    if (formatted) return { formatted, ...address };
  }
  const raw = String(fallback || '').trim();
  return { formatted: raw || null, street: raw || null, apt: '', city: '', state: '', zip: '' };
}

async function ensureUserAgencyAffiliation(userId, agencyId) {
  const uid = Number(userId || 0) || null;
  const aid = Number(agencyId || 0) || null;
  if (!uid || !aid) return;
  try {
    await pool.execute(
      `INSERT INTO user_agencies (user_id, agency_id)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE user_id = user_id`,
      [uid, aid]
    );
  } catch (err) {
    console.warn('Quick prospective user_agencies affiliation failed:', err?.message || err);
  }
}

function portalPathForAgency(agencyRow) {
  const slug = String(agencyRow?.slug || agencyRow?.portal_url || '').trim();
  return slug ? `/${encodeURIComponent(slug)}/guardian` : '/guardian';
}

export async function provisionQuickProspectiveAccess({
  email,
  firstName,
  lastName,
  phone,
  clientId,
  whoFor,
  agencyId,
  agencyRow
}) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail || !clientId) return null;
  const portalPath = portalPathForAgency(agencyRow);
  try {
    const linkGuardian = async (userId) => {
      await ensureUserAgencyAffiliation(userId, agencyId);
      const isSelfLike = whoFor === 'myself' || whoFor === 'couple';
      await ClientGuardian.upsertLink({
        clientId,
        guardianUserId: userId,
        relationshipType: isSelfLike ? 'self' : 'guardian',
        relationshipTitle: isSelfLike
          ? (whoFor === 'couple' ? 'Partner' : 'Self')
          : (whoFor === 'family' ? 'Primary contact' : 'Guardian'),
        accessEnabled: true
      }).catch(() => null);
    };

    const existing = await User.findByEmail(normalizedEmail);
    if (existing?.id) {
      await linkGuardian(existing.id);
      // A public interest form must never reset or disclose an existing login.
      return { existingAccount: true, email: normalizedEmail, userId: existing.id, portalPath };
    }

    const user = await User.create({
      email: normalizedEmail,
      role: 'client_guardian',
      firstName: String(firstName || '').trim() || 'Guest',
      lastName: String(lastName || '').trim() || 'Account',
      phoneNumber: phone || null,
      status: 'active'
    });
    if (!user?.id) return null;
    // No password is created here. The existing verified-email setup flow sets it.
    await linkGuardian(user.id);
    return {
      existingAccount: false,
      email: normalizedEmail,
      userId: user.id,
      portalPath
    };
  } catch (err) {
    console.warn('Quick prospective portal account skipped:', err?.message || err);
    return null;
  }
}

export async function submitQuickProspective({ agencySlugOrId, payload = {}, req }) {
  payload=withoutQuickProviderSelection(payload);
  const agencyRow = await loadAgencyRow(agencySlugOrId);
  if (!agencyRow) throw new Error('Organization not found');

  const intakeServices = await listIntakeServices(agencyRow);
  const requestedServiceType = String(payload.serviceType || '').trim().toLowerCase();
  const activeService =
    intakeServices.find((s) => s.serviceType === requestedServiceType) ||
    (intakeServices.length === 1 ? intakeServices[0] : null);
  if (intakeServices.length > 1 && !activeService) {
    throw new Error('Please choose a service before submitting.');
  }

  // Brief enrollment never selects a clinician or consumes a time reservation.
  const requestedOpening = null;

  const vertical = activeService
    ? verticalFromServiceType(activeService.serviceType, agencyRow.organization_type)
    : verticalFromOrgType(agencyRow.organization_type);
  const whoFor = String(payload.whoFor || 'myself').trim();
  const joinCopy = mergeJoinLandingCopy(vertical, agencyRow, activeService);
  if (!isEnrollmentSubjectEnabled(joinCopy.enrollmentSubjects, whoFor)) {
    throw new Error('This organization does not currently offer enrollment for that option.');
  }
  const respondent = payload.respondent || {};
  const clientInfo = payload.client || {};
  const concerns = Array.isArray(payload.concerns) ? payload.concerns : [];
  const preferences = payload.preferences || {};
  const learningProviderId = payload.preferredProviderUserId || preferences.preferredProviderUserId;
  const learning = activeService?.serviceType==='tutoring' ? await resolveLearningInquiry(agencyRow.id,preferences.learning || {program:'tutoring'},learningProviderId) : null;
  const extraLearning = new Map();
  if (learning) for (const person of (Array.isArray(payload.additionalDependents) ? payload.additionalDependents : [])) extraLearning.set(person, await resolveLearningInquiry(agencyRow.id, person.learning || {program: learning.program}, learningProviderId));
  const accomplishGoal = String(payload.accomplishGoal || payload.goals || '').trim() || null;
  const addressInfo = formatStructuredAddress(
    payload.address,
    payload.homeAddress || clientInfo.homeAddress
  );
  const homeAddress = addressInfo.formatted;
  const birthdate = normalizeBirthdate(
    payload.birthdate || clientInfo.birthdate || clientInfo.dateOfBirth || clientInfo.ageOrDob
  );

  const clientFirst =
    String(clientInfo.firstName || respondent.firstName || payload.firstName || '').trim();
  const clientMiddle =
    String(clientInfo.middleName || respondent.middleName || payload.middleName || '').trim();
  const clientLast =
    String(clientInfo.lastName || respondent.lastName || payload.lastName || '').trim();

  const clientType =
    vertical === 'tutoring'
      ? 'learning'
      : vertical === 'life_coach' || vertical === 'consultant'
        ? 'basic_nonclinical'
        : whoFor === 'myself'
          ? 'clinical'
          : 'clinical';

  const { client } = await ClientExchange.createPublicOfficeIntakeClient({
    agencySlugOrId: agencyRow.id,
    payload: {
      firstName: clientFirst,
      middleName: clientMiddle,
      lastName: clientLast,
      fullName: [clientFirst, clientMiddle, clientLast].filter(Boolean).join(' '),
      contactPhone: respondent.phone || payload.contactPhone || payload.phone,
      dateOfBirth: birthdate,
      homeAddress,
      addressStreet: addressInfo.street || homeAddress,
      addressApt: addressInfo.apt || null,
      addressCity: addressInfo.city || null,
      addressState: addressInfo.state || null,
      addressZip: addressInfo.zip || null,
      presentingConcern:
        accomplishGoal ||
        payload.presentingConcern ||
        (concerns.length ? concerns.join(', ') : null) ||
        payload.notes ||
        null,
      preferredDays: preferences.preferredDays || payload.preferredDays,
      preferredTimeOfDay: preferences.preferredTimeOfDay || payload.preferredTimeOfDay,
      preferredModality: preferences.preferredModality || payload.preferredModality,
      preferredLocation: preferences.preferredLocation || payload.preferredLocation,
      exchangeSchedule: preferences.exchangeSchedule || payload.exchangeSchedule,
      insuranceOrPayment: preferences.insuranceOrPayment || payload.insuranceOrPayment,
      clientType
    }
  });

  const meta = {
    requestedOpening,
    pathway: 'quick_prospective',
    vertical,
    serviceType: activeService?.serviceType || null,
    whoFor,
    respondent: {
      firstName: respondent.firstName || null,
      middleName: respondent.middleName || null,
      lastName: respondent.lastName || null,
      email: respondent.email || payload.email || null,
      phone: respondent.phone || payload.contactPhone || payload.phone || null,
      preferredContactMethod: respondent.preferredContactMethod || preferences.preferredContactMethod || null,
      relationship: respondent.relationship
        || (whoFor === 'myself' || whoFor === 'couple'
          ? 'self'
          : whoFor === 'family'
            ? (payload.familyRole || 'primary_contact')
            : 'guardian')
    },
    client: {
      firstName: clientFirst || null,
      middleName: clientMiddle || null,
      lastName: clientLast || null
    },
    familyRole: payload.familyRole || null,
    notifyPartner: payload.notifyPartner || null,
    partnersSameAddress: payload.partnersSameAddress || payload.sameAddress || null,
    sameHousehold: payload.sameHousehold || null,
    householdsInvolved: payload.householdsInvolved || null,
    concerns,
    accomplishGoal,
    homeAddress,
    address: addressInfo,
    birthdate,
    notes: payload.notes || null,
    preferredProviderUserId: requestedOpening?.providerId || null,
    learning,
    source: 'ADAPTIVE_QUICK_PROSPECTIVE',
    conversionStatus: 'not_converted',
    linkedIntakePublicKey: null,
    linkedIntakeSubmissionId: null,
    submittedAt: new Date().toISOString()
  };

  try {
    await pool.execute(`UPDATE clients SET adaptive_intake_meta_json = ?, source = ? WHERE id = ?`, [
      JSON.stringify(meta),
      'ADAPTIVE_QUICK_PROSPECTIVE',
      client.id
    ]);
  } catch (err) {
    // Column may not exist until migration runs — still succeed with preferences already saved.
    if (!/Unknown column|adaptive_intake_meta/i.test(String(err?.message || ''))) {
      throw err;
    }
  }

  // Enrich preferences JSON with adaptive fields
  try {
    const [rows] = await pool.execute(`SELECT intake_preferences_json FROM clients WHERE id = ? LIMIT 1`, [
      client.id
    ]);
    const prefs = parseJson(rows[0]?.intake_preferences_json, {}) || {};
    const nextPrefs = {
      ...prefs,
      requestedOpening,
      learning,
      pathway: 'quick_prospective',
      whoFor,
      concerns,
      accomplishGoal,
      homeAddress,
      birthdate,
      respondentEmail: meta.respondent.email,
      preferredProviderUserId: meta.preferredProviderUserId,
      vertical,
      serviceType: activeService?.serviceType || null
    };
    await pool.execute(`UPDATE clients SET intake_preferences_json = ? WHERE id = ?`, [
      JSON.stringify(nextPrefs),
      client.id
    ]);
  } catch {
    /* non-fatal */
  }

  try {
    await notifyNewProspectiveInquiry({
      agencyId: agencyRow.id,
      clientId: client.id,
      clientName: client.full_name || `${clientFirst} ${clientLast}`.trim(),
      pathway: 'quick_prospective',
      vertical
    });
  } catch {
    /* non-fatal */
  }

  const isCouple = whoFor === 'couple';
  const isFamily = whoFor === 'family';
  const isMultiPersonUnit = isCouple || isFamily;

  const extraDependents = whoFor === 'myself' || isMultiPersonUnit
    ? []
    : (Array.isArray(payload.additionalDependents) ? payload.additionalDependents : []);
  const unitParticipants = isCouple
    ? (Array.isArray(payload.partners) ? payload.partners : [])
    : isFamily
      ? (Array.isArray(payload.familyMembers) ? payload.familyMembers : [])
      : [];
  const extraCreated = [];

  async function createLinkedParticipant(person, { role, participationStatus, relationshipToPrimary, notifyAboutRequest, sameAddress, sortOrder, notes }) {
    const extraFirst = String(person?.firstName || '').trim();
    const extraMiddle = String(person?.middleName || '').trim();
    const extraLast = String(person?.lastName || '').trim();
    if (!extraFirst || !extraLast) return null;
    const extraDob = normalizeBirthdate(person.dateOfBirth || person.birthdate);
    const personAddress = sameAddress
      ? addressInfo
      : formatStructuredAddress(person.address, person.homeAddress || null);
    const { client: extraClient } = await ClientExchange.createPublicOfficeIntakeClient({
      agencySlugOrId: agencyRow.id,
      payload: {
        firstName: extraFirst,
        middleName: extraMiddle,
        lastName: extraLast,
        fullName: [extraFirst, extraMiddle, extraLast].filter(Boolean).join(' '),
        contactPhone: person.phone || respondent.phone || payload.contactPhone || payload.phone,
        dateOfBirth: extraDob,
        homeAddress: personAddress.formatted || homeAddress,
        addressStreet: personAddress.street || addressInfo.street || homeAddress,
        addressApt: personAddress.apt || addressInfo.apt || null,
        addressCity: personAddress.city || addressInfo.city || null,
        addressState: personAddress.state || addressInfo.state || null,
        addressZip: personAddress.zip || addressInfo.zip || null,
        presentingConcern: String(person.notes || notes || accomplishGoal || '').trim() || payload.notes || null,
        preferredDays: preferences.preferredDays || payload.preferredDays,
        preferredTimeOfDay: preferences.preferredTimeOfDay || payload.preferredTimeOfDay,
        preferredModality: preferences.preferredModality || payload.preferredModality,
        preferredLocation: preferences.preferredLocation || payload.preferredLocation,
      exchangeSchedule: preferences.exchangeSchedule || payload.exchangeSchedule,
        insuranceOrPayment: preferences.insuranceOrPayment || payload.insuranceOrPayment,
        clientType
      }
    });
    const row = {
      client: extraClient,
      firstName: extraFirst,
      middleName: extraMiddle,
      lastName: extraLast,
      dateOfBirth: extraDob,
      role,
      participationStatus,
      relationshipToPrimary,
      notifyAboutRequest,
      sameAddress: !!sameAddress,
      sortOrder,
      email: person.email || null,
      phone: person.phone || null
    };
    extraCreated.push(row);
    const extraMeta = {
      ...meta,
      learning: learning ? extraLearning.get(person) || {version:1,program:learning.program} : null,
      preferredProviderUserId: learning ? null : meta.preferredProviderUserId,
      therapyUnitRole: role,
      linkedPrimaryClientId: client.id,
      birthdate: extraDob,
      notes: person.notes || payload.notes || null,
      participationStatus: participationStatus || null,
      notifyAboutRequest: notifyAboutRequest == null ? null : !!notifyAboutRequest
    };
    try {
      await pool.execute(`UPDATE clients SET adaptive_intake_meta_json = ?, source = ? WHERE id = ?`, [
        JSON.stringify(extraMeta),
        'ADAPTIVE_QUICK_PROSPECTIVE',
        extraClient.id
      ]);
    } catch (err) {
      if (!/Unknown column|adaptive_intake_meta/i.test(String(err?.message || ''))) throw err;
    }
    try {
      await notifyNewProspectiveInquiry({
        agencyId: agencyRow.id,
        clientId: extraClient.id,
        clientName: extraClient.full_name || `${extraFirst} ${extraLast}`.trim(),
        pathway: 'quick_prospective',
        vertical
      });
    } catch {
      /* non-fatal */
    }
    return row;
  }

  for (const dep of extraDependents) {
    try {
      await createLinkedParticipant(dep, {
        role: 'additional_dependent',
        participationStatus: 'participating',
        relationshipToPrimary: null,
        notifyAboutRequest: null,
        sameAddress: true,
        sortOrder: extraCreated.length + 1,
        notes: dep.notes
      });
    } catch (err) {
      console.warn('Quick prospective additional dependent skipped:', err?.message || err);
    }
  }

  if (isCouple) {
    // Primary client is partner 1 (respondent). Create partner 2 from payload.partner / partners[0].
    const partner =
      payload.partner
      || unitParticipants.find((p) => p && (p.firstName || p.lastName))
      || null;
    const sameAddress = String(payload.partnersSameAddress || payload.sameAddress || 'yes').toLowerCase() !== 'no';
    const notifyPartner = String(payload.notifyPartner || 'not_yet').toLowerCase() === 'yes';
    if (partner) {
      try {
        await createLinkedParticipant(partner, {
          role: 'partner_2',
          participationStatus: 'participating',
          relationshipToPrimary: 'partner',
          notifyAboutRequest: notifyPartner,
          sameAddress,
          sortOrder: 2,
          notes: null
        });
      } catch (err) {
        console.warn('Quick prospective partner skipped:', err?.message || err);
      }
    }
  }

  if (isFamily) {
    let sort = 1;
    for (const member of unitParticipants) {
      try {
        await createLinkedParticipant(member, {
          role: String(member.role || 'family_member'),
          participationStatus: member.participationStatus || 'participating',
          relationshipToPrimary: member.relationshipToPrimary || member.relationship || null,
          notifyAboutRequest: null,
          sameAddress: String(payload.sameHousehold || 'yes').toLowerCase() !== 'no',
          sortOrder: sort++,
          notes: member.notes
        });
      } catch (err) {
        console.warn('Quick prospective family member skipped:', err?.message || err);
      }
    }
  }

  let therapyUnit = null;
  if (isMultiPersonUnit) {
    try {
      therapyUnit = await TherapyEnrollmentUnit.create({
        agencyId: agencyRow.id,
        unitType: isCouple ? 'couple' : 'family',
        pathway: 'quick_prospective',
        primaryContactClientId: client.id,
        status: 'prospective',
        meta: {
          whoFor,
          concerns,
          accomplishGoal,
          familyRole: payload.familyRole || null,
          notifyPartner: payload.notifyPartner || null,
          partnersSameAddress: payload.partnersSameAddress || payload.sameAddress || null,
          sameHousehold: payload.sameHousehold || null,
          householdsInvolved: payload.householdsInvolved || null,
          preferredProviderUserId: meta.preferredProviderUserId
        }
      });
      await TherapyEnrollmentUnit.addMember({
        unitId: therapyUnit.id,
        clientId: client.id,
        memberRole: isCouple ? 'partner_1' : 'primary_contact',
        participationStatus: 'participating',
        relationshipToPrimary: isCouple ? 'self' : (payload.familyRole || 'primary_contact'),
        notifyAboutRequest: true,
        sameAddressAsPrimary: true,
        sortOrder: 0
      });
      for (const extra of extraCreated) {
        await TherapyEnrollmentUnit.addMember({
          unitId: therapyUnit.id,
          clientId: extra.client.id,
          memberRole: extra.role || 'participant',
          participationStatus: extra.participationStatus || 'participating',
          relationshipToPrimary: extra.relationshipToPrimary,
          notifyAboutRequest: extra.notifyAboutRequest,
          sameAddressAsPrimary: extra.sameAddress !== false,
          sortOrder: extra.sortOrder || 0
        });
      }
      meta.therapyEnrollmentUnitId = therapyUnit.id;
      meta.therapyUnitType = isCouple ? 'couple' : 'family';
      try {
        await pool.execute(`UPDATE clients SET adaptive_intake_meta_json = ? WHERE id = ?`, [
          JSON.stringify(meta),
          client.id
        ]);
      } catch {
        /* non-fatal */
      }
    } catch (err) {
      console.warn('Therapy enrollment unit create skipped:', err?.message || err);
    }
  }

  const acknowledgments = Array.isArray(payload.acknowledgments)
    ? payload.acknowledgments.map((line) => String(line || '').trim()).filter(Boolean)
    : [];
  const temporaryAccess = await provisionQuickProspectiveAccess({
    email: meta.respondent.email,
    firstName: respondent.firstName,
    lastName: respondent.lastName,
    phone: meta.respondent.phone,
    clientId: client.id,
    whoFor,
    agencyId: agencyRow.id,
    agencyRow
  });

  if (temporaryAccess?.userId && extraCreated.length) {
    for (const extra of extraCreated) {
      const relType = whoFor === 'couple' ? 'proxy' : 'guardian';
      const relTitle = whoFor === 'couple'
        ? 'Partner'
        : whoFor === 'family'
          ? (extra.relationshipToPrimary || 'Family member')
          : 'Guardian';
      await ClientGuardian.upsertLink({
        clientId: extra.client.id,
        guardianUserId: temporaryAccess.userId,
        relationshipType: relType,
        relationshipTitle: relTitle,
        accessEnabled: true
      }).catch(() => null);
    }
  }

  const devFillContext = await resolveDevFillContext({
    req,
    agencyId: agencyRow.id,
    payload
  });
  if (devFillContext.enabled) {
    const guardianUser = temporaryAccess?.userId ? await User.findById(temporaryAccess.userId) : null;
    await applyDevFillAfterIntakeCreate({
      devFillContext,
      clients: [client, ...extraCreated.map((extra) => extra.client)],
      guardianUser,
      source: 'ADAPTIVE_QUICK_PROSPECTIVE'
    });
  }

  function packetClientRow(rowClient, firstName, middleName, lastName, dob) {
    const initials = [firstName, middleName, lastName]
      .filter(Boolean)
      .map((part) => String(part)[0].toUpperCase())
      .join('');
    return {
      clientId: rowClient.id,
      identifierCode: rowClient.identifier_code,
      initials,
      dateOfBirth: dob || null,
      clientName: [firstName, middleName, lastName].filter(Boolean).join(' ')
    };
  }

  const packetClients = [
    packetClientRow(client, clientFirst, clientMiddle, clientLast, birthdate),
    ...extraCreated.map((extra) =>
      packetClientRow(extra.client, extra.firstName, extra.middleName, extra.lastName, extra.dateOfBirth)
    )
  ];

  let coGuardianInvite = null;
  if (['child','legal'].includes(whoFor) && payload.otherGuardian) {
    const other = payload.otherGuardian;
    try {
      const { maybeCreateFromIntakeGuardian } = await import('./coGuardianInvite.service.js');
      coGuardianInvite = await maybeCreateFromIntakeGuardian({ agencyId: agencyRow.id,
        invitedByUserId: temporaryAccess?.userId || null, enrollmentChannel: activeService?.serviceType || null,
        clientIds: packetClients.map(row => row.clientId), source: 'quick', intakeData: { guardian: {
          other_guardian_has_legal_rights: other.hasLegalRights || other.legalAuthority,
          other_guardian_first_name: other.firstName, other_guardian_last_name: other.lastName,
          other_guardian_email: other.email, other_guardian_phone: other.phone,
          other_guardian_relationship: other.relationship, other_guardian_send_intake_link: 'yes'
        } } });
    } catch { coGuardianInvite = { deliveryStatus:'failed', emailed:false }; }
  }

  return {
    client,
    confirmation: {
      coGuardianInvite,
      identifierCode: client.identifier_code,
      clientId: client.id,
      packetClients,
      submittedAt: new Date().toISOString(),
      pathway: 'quick_prospective',
      summary: {
        whoFor,
        whoForLabel:
          whoFor === 'myself'
            ? 'Myself'
            : whoFor === 'child'
              ? 'My child / dependent'
              : whoFor === 'legal'
                ? 'Someone I have legal authority for'
                : whoFor === 'couple'
                  ? 'A couple'
                  : whoFor === 'family'
                    ? 'A family'
                    : humanizeToken(whoFor),
        therapyEnrollmentUnitId: therapyUnit?.id || meta.therapyEnrollmentUnitId || null,
        therapyUnitType: meta.therapyUnitType || null,
        contactName: `${String(respondent.firstName || '').trim()} ${String(respondent.lastName || '').trim()}`.trim(),
        contactEmail: meta.respondent.email,
        contactPhone: meta.respondent.phone,
        clientName: `${clientFirst} ${clientLast}`.trim(),
        birthdate,
        homeAddress,
        concerns: concerns.map(value => [...SELF_QUICK_CONCERN_OPTIONS, ...DEPENDENT_QUICK_CONCERN_OPTIONS, ...COUPLE_QUICK_CONCERN_OPTIONS, ...FAMILY_QUICK_CONCERN_OPTIONS].find(option => option.value === value)?.label || humanizeToken(value)),
        exchangeSchedule: preferences.exchangeSchedule || payload.exchangeSchedule || null,
        preferredLocation: preferences.preferredLocation || null,
        accomplishGoal,
        notes: payload.notes || null,
        preferredModality: labelModality(preferences.preferredModality || payload.preferredModality),
        preferredTimeOfDay: labelTimeOfDay(preferences.preferredTimeOfDay || payload.preferredTimeOfDay),
        preferredDays: Array.isArray(preferences.preferredDays)
          ? preferences.preferredDays
          : preferences.preferredDays
            ? [preferences.preferredDays]
            : [],
        insuranceOrPayment: preferences.insuranceOrPayment || payload.insuranceOrPayment || null,
        serviceType: activeService?.displayName || activeService?.serviceType || null,
        requestedOpeningSummary: describeEnrollmentOpening(requestedOpening),
        preferredProvider: requestedOpening?.providerId
          ? `Selected provider #${requestedOpening.providerId}`
          : 'Let the team choose / first available',
        acknowledgments
      },
      portalAccess: temporaryAccess
        ? { existingAccount: temporaryAccess.existingAccount, email: temporaryAccess.email, portalPath: temporaryAccess.portalPath }
        : null,
      supportContact: await resolveClientFacingSupport(agencyRow)
    },
    conversion: {
      available: true,
      hint: 'Staff can send a full intake link that pre-fills known information.'
    }
  };
}

export async function convertProspectiveToFullIntake({
  clientId,
  agencyId,
  intakePublicKey = null,
  actingUserId = null,
  sendEmail = false
}) {
  const id = Number(clientId);
  if (!id) throw new Error('clientId is required');

  const [rows] = await pool.execute(
    `SELECT id, agency_id, full_name, date_of_birth,
            intake_preferences_json, adaptive_intake_meta_json, contact_phone,
            address_street, address_apt, address_city, address_state, address_zip
     FROM clients WHERE id = ? LIMIT 1`,
    [id]
  );
  const client = rows[0];
  if (!client) throw new Error('Client not found');
  if (agencyId && Number(client.agency_id) !== Number(agencyId)) {
    throw new Error('Client does not belong to this agency');
  }

  let publicKey = intakePublicKey;
  if (!publicKey) {
    const found = await findFullIntakePublicKey(client.agency_id,{serviceType:parseJson(client.adaptive_intake_meta_json,{})?.serviceType||''});
    publicKey = found?.publicKey || null;
  }
  if (!publicKey) throw new Error('No active full intake link is available for conversion');

  const meta = parseJson(client.adaptive_intake_meta_json, {}) || {};
  const prefs = parseJson(client.intake_preferences_json, {}) || {};
  const whoFor = String(meta.whoFor || prefs.whoFor || 'myself').trim() || 'myself';
  const isSelf = whoFor === 'myself';
  const address = meta.address && typeof meta.address === 'object'
    ? meta.address
    : {
        street: client.address_street || null,
        apt: client.address_apt || null,
        city: client.address_city || null,
        state: client.address_state || null,
        zip: client.address_zip || null,
        formatted: meta.homeAddress || null
      };
  const birthdate = meta.birthdate || prefs.birthdate || client.date_of_birth || null;
  const concerns = prefs.concerns || meta.concerns || [];
  const accomplishGoal = prefs.accomplishGoal || meta.accomplishGoal || prefs.presentingConcern || null;
  const preferredDays = Array.isArray(prefs.preferredDays)
    ? prefs.preferredDays
    : (prefs.preferredDaysRaw ? String(prefs.preferredDaysRaw).split(/[,;]/).map((s) => s.trim()).filter(Boolean) : []);

  const respondent = meta.respondent || {};
  const clientBag = meta.client || {};
  const prefill = {
    learning: meta.learning || prefs.learning || null,
    whoFor,
    intakeForSelf: isSelf,
    guardianFirstName: respondent.firstName || null,
    guardianMiddleName: respondent.middleName || null,
    guardianLastName: respondent.lastName || null,
    guardianEmail: respondent.email || null,
    guardianPhone: respondent.phone || client.contact_phone || null,
    clientFirstName: isSelf
      ? (respondent.firstName || null)
      : (clientBag.firstName || null),
    clientMiddleName: isSelf
      ? (respondent.middleName || null)
      : (clientBag.middleName || null),
    clientLastName: isSelf
      ? (respondent.lastName || null)
      : (clientBag.lastName || null),
    clientFullName: client.full_name || null,
    birthdate,
    address,
    presentingConcern: accomplishGoal,
    accomplishGoal,
    preferredModality: prefs.preferredModality || null,
    preferredTimeOfDay: prefs.preferredTimeOfDay || null,
    preferredDays,
    preferredDaysRaw: prefs.preferredDaysRaw || preferredDays.join(', ') || null,
    insuranceOrPayment: prefs.insuranceOrPayment || null,
    concerns,
    notes: meta.notes || null,
    questionValues: buildConvertQuestionValues({
      whoFor,
      respondent,
      clientInfo: clientBag,
      clientRow: client,
      birthdate,
      address,
      concerns,
      accomplishGoal,
      prefs,
      notes: meta.notes
    })
  };

  const nextMeta = {
    ...meta,
    conversionStatus: 'conversion_link_issued',
    linkedIntakePublicKey: publicKey,
    conversionIssuedAt: new Date().toISOString(),
    conversionIssuedByUserId: actingUserId || null,
    prefill
  };

  try {
    await pool.execute(`UPDATE clients SET adaptive_intake_meta_json = ? WHERE id = ?`, [
      JSON.stringify(nextMeta),
      id
    ]);
  } catch (err) {
    if (!/Unknown column|adaptive_intake_meta/i.test(String(err?.message || ''))) throw err;
  }

  const token = Buffer.from(
    JSON.stringify({
      clientId: id,
      publicKey,
      issuedAt: Date.now()
    })
  ).toString('base64url');

  const intakeUrlPath = `/intake/${publicKey}?convert=${encodeURIComponent(token)}`;
  const frontendBase = String(process.env.FRONTEND_URL || process.env.APP_URL || 'https://plottwisthq.com')
    .replace(/\/$/, '');
  const inviteUrl = `${frontendBase}${intakeUrlPath}`;

  let emailed = false;
  let emailedTo = null;
  let deliveryStatus = 'not_requested';
  if (sendEmail) {
    const to = String(prefill.guardianEmail || '').trim();
    if (!to) throw new Error('No email on file for this inquiry');
    const agency = await Agency.findById(client.agency_id);
    const org = String(agency?.official_name || agency?.name || 'our care team').trim();
    const first = String(prefill.guardianFirstName || '').trim();
    const greeting = first ? `Hi ${first},` : 'Hello,';
    const subject = `${org}: continue your intake`;
    const text = [
      greeting,
      '',
      `Thank you for reaching out to ${org}. When you are ready, use this secure link to complete your full intake.`,
      'Your contact details and preferences from the interest form are already filled in for you.',
      '',
      inviteUrl,
      '',
      'If you have questions, reply to this email or contact the care team.',
      '',
      'This message may contain protected health information. If you received it in error, delete it.'
    ].join('\n');
    const delivery = await sendGuardianNotificationEmail({
      to,
      subject,
      text,
      agencyId: client.agency_id,
      clientId: id,
      source: 'adaptive_full_intake_invite',
      templateType: 'adaptive_full_intake_invite',
      linkUrl: inviteUrl
    });
    emailed = delivery.sent;
    deliveryStatus = delivery.deliveryStatus;
    emailedTo = to;
    if (emailed) nextMeta.conversionEmailSentAt = new Date().toISOString();
    nextMeta.conversionEmailDeliveryStatus = deliveryStatus;
    nextMeta.conversionEmailTo = to;
    try {
      await pool.execute(`UPDATE clients SET adaptive_intake_meta_json = ? WHERE id = ?`, [
        JSON.stringify(nextMeta),
        id
      ]);
    } catch {
      /* non-fatal */
    }
    if (actingUserId) {
      try {
        await ClientNotes.create(
          {
            client_id: id,
            author_id: actingUserId,
            message: `${emailed ? 'Emailed' : 'Prepared'} full intake link to ${to}. Delivery: ${deliveryStatus}.`,
            is_internal_only: true,
            category: 'administrative',
            urgency: 'low'
          },
          { hasAgencyAccess: true, canViewInternalNotes: true }
        );
      } catch (err) {
        console.warn('adaptive convert note skipped:', err?.message || err);
      }
    }
  }

  return {
    clientId: id,
    publicKey,
    intakeUrlPath,
    inviteUrl,
    emailed,
    emailedTo,
    deliveryStatus,
    prefill,
    meta: nextMeta
  };
}

function buildConvertQuestionValues({
  whoFor,
  respondent,
  clientInfo,
  clientRow,
  birthdate,
  address,
  concerns,
  accomplishGoal,
  prefs,
  notes
}) {
  const isSelf = whoFor === 'myself';
  const street = address?.street || address?.formatted || null;
  const zip = address?.zip || null;
  const city = address?.city || null;
  const state = address?.state || null;
  const concernList = Array.isArray(concerns) ? concerns.filter(Boolean) : [];

  if (isSelf) {
    return {
      legal_first_name: respondent.firstName || null,
      legal_last_name: respondent.lastName || null,
      date_of_birth: birthdate || null,
      phone_number: respondent.phone || clientRow.contact_phone || null,
      email_address: respondent.email || null,
      address_street: street,
      address_zip: zip,
      address_city: city,
      address_state: state,
      main_reason_for_therapy: accomplishGoal || null,
      recent_symptoms: concernList,
      know_before_first_session: notes || null
    };
  }

  return {
    guardian_legal_first: respondent.firstName || null,
    guardian_legal_last: respondent.lastName || null,
    guardian_email: respondent.email || null,
    guardian_phone: respondent.phone || clientRow.contact_phone || null,
    child_legal_first: clientInfo.firstName || null,
    child_legal_last: clientInfo.lastName || null,
    child_dob: birthdate || null,
    address_street: street,
    address_zip: zip,
    address_city: city,
    address_state: state,
    main_reason_and_concerns: accomplishGoal || null,
    presenting_concerns: concernList
  };
}

/** Public resolve of convert token → prefill bag for intake form. */
export async function resolveConvertPrefillToken(token) {
  const raw = String(token || '').trim();
  if (!raw) throw new Error('Convert token is required');
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    throw new Error('Invalid convert token');
  }
  const clientId = Number(parsed?.clientId);
  const publicKey = String(parsed?.publicKey || '').trim();
  if (!clientId || !publicKey) throw new Error('Invalid convert token');

  const [rows] = await pool.execute(
    `SELECT id, agency_id, adaptive_intake_meta_json FROM clients WHERE id = ? LIMIT 1`,
    [clientId]
  );
  const client = rows[0];
  if (!client) throw new Error('Inquiry not found');
  const meta = parseJson(client.adaptive_intake_meta_json, {}) || {};
  if (String(meta.linkedIntakePublicKey || '') !== publicKey) {
    throw new Error('Convert link does not match this intake');
  }
  const issuedAt = Number(parsed.issuedAt || 0);
  // Links older than 90 days still work if meta matches; soft check only.
  if (issuedAt && Date.now() - issuedAt > 1000 * 60 * 60 * 24 * 120) {
    throw new Error('This intake link has expired. Please ask the care team for a new one.');
  }
  return {
    clientId,
    publicKey,
    prefill: meta.prefill || null,
    whoFor: meta.whoFor || meta.prefill?.whoFor || 'myself'
  };
}

export async function submitSupportInquiry({ agencySlugOrId, payload = {} }) {
  const agencyRow = await loadAgencyRow(agencySlugOrId);
  if (!agencyRow) throw new Error('Organization not found');

  const name = String(payload.name || '').trim();
  const email = String(payload.email || '').trim();
  const message = String(payload.message || '').trim();
  if (!name || !email || !message) {
    throw new Error('Name, email, and message are required.');
  }

  const supportEmail = String(agencyRow.onboarding_team_email || '').trim();
  const referenceCode = String(payload.referenceCode || '').trim();
  const clientId = Number(payload.clientId || 0) || null;
  const subject = referenceCode
    ? `Interest form follow-up (${referenceCode})`
    : 'Interest form follow-up question';

  const bodyLines = [
    `Name: ${name}`,
    `Email: ${email}`,
    referenceCode ? `Reference: ${referenceCode}` : null,
    clientId ? `Client ID: ${clientId}` : null,
    '',
    message
  ].filter(Boolean);

  if (supportEmail) {
    try {
      const { sendEmailFromIdentity } = await import('./unifiedEmail/unifiedEmailSender.service.js');
      await sendEmailFromIdentity({
        agencyId: agencyRow.id,
        to: supportEmail,
        subject,
        text: bodyLines.join('\n'),
        source: 'adaptive_intake_support_inquiry',
        replyTo: email
      });
    } catch {
      /* fall through — still acknowledge submission */
    }
  }

  return { ok: true };
}

export async function listProspectiveAdaptiveClients({ agencyId, limit = 50 }) {
  const [rows] = await pool.execute(
    `SELECT c.id, c.full_name, c.contact_phone, c.identifier_code, c.client_type, c.source,
            c.created_at, c.intake_preferences_json, c.adaptive_intake_meta_json, c.provider_id
     FROM clients c
     WHERE c.agency_id = ?
       AND c.provider_id IS NULL
       AND (
         c.source IN ('PUBLIC_OFFICE_INTAKE', 'ADAPTIVE_QUICK_PROSPECTIVE', 'PUBLIC_BOOKING_INQUIRY')
         OR c.adaptive_intake_meta_json IS NOT NULL
       )
     ORDER BY c.created_at DESC
     LIMIT ${Math.min(Number(limit) || 50, 100)}`,
    [agencyId]
  );
  return rows.map((r) => ({
    id: r.id,
    fullName: r.full_name,
    contactPhone: r.contact_phone,
    identifierCode: r.identifier_code,
    clientType: r.client_type,
    source: r.source,
    createdAt: r.created_at,
    intakePreferences: parseJson(r.intake_preferences_json, null),
    adaptiveMeta: parseJson(r.adaptive_intake_meta_json, null),
    pathway: parseJson(r.adaptive_intake_meta_json, null)?.pathway || null
  }));
}

export { resolveAgency, listProviderPreview };
