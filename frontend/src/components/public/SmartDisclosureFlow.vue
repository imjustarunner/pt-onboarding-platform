<template>
  <div class="smart-disclosure-flow">
    <nav v-if="previewOnly" class="form-preview-nav" aria-label="Form steps">
      <button type="button" :disabled="stageIndex === 0" @click="stageIndex--">Previous step</button>
      <span>Step {{ stageIndex + 1 }} of {{ stageOrder.length - 1 }}</span>
      <button type="button" :disabled="stageIndex >= stageOrder.length - 2" @click="stageIndex++">Next step</button>
    </nav>
    <div class="flow-stages" :inert="previewOnly">
    <div v-if="error" class="error">{{ error }}</div>

    <div v-if="stage === 'intro'" class="smart-disclosure-card">
      <div v-if="!isEmbeddedMode" class="progress-label">{{ tr('Step 1 of', 'Paso 1 de') }} {{ totalSteps }}</div>
      <header class="disclosure-brand">
        <ClientAgencyLogo v-if="disclosureContext?.agency?.name" :agency="disclosureContext.agency" class="disclosure-brand__logo" />
        <div>
          <h3>{{ copy.title || tr('Provider Disclosure Statement', 'Declaración de divulgación del proveedor') }}</h3>
          <p v-if="disclosureContext?.school?.name">{{ [disclosureContext.school.name, disclosureContext.school.city].filter(Boolean).join(' · ') }}</p>
        </div>
      </header>

      <div :class="isEmbeddedMode ? 'disclosure-scroll' : 'disclosure-full'">
      <section
        v-for="section in htmlSections"
        :key="section.id"
        class="disclosure-section"
      >
        <h4 v-if="section.title">{{ section.title }}</h4>
        <div class="disclosure-html" v-html="section.html" />
      </section>

      <section v-if="businessEntityBlock" class="disclosure-section">
        <h4>{{ tr('Business entity', 'Entidad comercial') }}</h4>
        <div v-if="businessEntityBlock.html" class="disclosure-html" v-html="businessEntityBlock.html" />
        <div v-else class="entity-block">
          <p v-if="businessEntityBlock.name"><strong>{{ businessEntityBlock.name }}</strong></p>
          <p v-if="businessEntityBlock.address">{{ businessEntityBlock.address }}</p>
          <p v-if="businessEntityBlock.phone">{{ businessEntityBlock.phone }}</p>
          <p v-if="businessEntityBlock.email">{{ businessEntityBlock.email }}</p>
          <div v-if="businessEntityBlock.text" class="disclosure-html" v-html="businessEntityBlock.text" />
        </div>
      </section>

      <section v-for="scope in providerScopes" :key="scope.key" class="disclosure-section">
        <h4>{{ scope.label }}</h4>
        <p v-if="!scope.groups.length">{{ tr('No current providers were found for this disclosure.', 'No se encontraron proveedores actuales para esta divulgación.') }}</p>
        <div v-for="group in scope.groups" :key="group.key" class="provider-group">
          <h5 class="provider-group__title">{{ group.label }}</h5>
          <div class="disclosure-provider-grid">
            <div
              v-for="provider in group.providers"
              :key="provider.id || provider.userId || provider.fullName"
              class="provider-row"
            >
              <div class="provider-row__name">
                {{ providerDisplayName(provider) }}
                <span v-if="provider.title || provider.serviceProvider" class="provider-row__title">
                  {{ provider.title || provider.serviceProvider }}
                </span>
              </div>
              <div class="provider-row__meta">
                <div v-if="provider.credential">
                  <span class="meta-label">{{ tr('Credential', 'Credencial') }}:</span>
                  {{ provider.credential }}
                </div>
                <div v-if="licenseLine(provider)">
                  <span class="meta-label">{{ tr('License or registration number', 'Número de licencia o registro') }}:</span>
                  {{ licenseLine(provider) }}
                </div>
                <div v-if="provider.education">
                  <span class="meta-label">{{ tr('Education', 'Educación') }}:</span>
                  {{ provider.education }}
                </div>
                <div v-for="(sup, idx) in supervisorLines(provider)" :key="`${provider.id || provider.fullName}-sup-${idx}`">
                  <span class="meta-label">{{ sup.label }}:</span>
                  {{ sup.value }}
                </div>
                <div v-if="provider.regulatoryBoard || provider.specificRegulatoryBoard">
                  <span class="meta-label">{{ tr('Specific Regulatory Board', 'Junta regulatoria especifica') }}:</span>
                  {{ provider.regulatoryBoard || provider.specificRegulatoryBoard }}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section v-if="rightsHtml" class="disclosure-section">
        <h4>{{ tr('Client rights', 'Derechos del cliente') }}</h4>
        <div class="disclosure-html" v-html="rightsHtml" />
      </section>

      <section v-if="levelsHtml" class="disclosure-section">
        <h4>{{ tr('Levels of regulation', 'Niveles de regulacion') }}</h4>
        <div class="disclosure-html" v-html="levelsHtml" />
      </section>

      <label v-if="isEmbeddedMode" class="ack-checkbox" :class="{ 'required-highlight': !acknowledged }">
        <input v-model="acknowledged" type="checkbox" />
        <span>
          {{ tr(
            'I acknowledge that I have reviewed this disclosure and the parties listed.',
            'Reconozco que he revisado esta divulgación y las partes listadas.'
          ) }}
        </span>
      </label>
      </div>

      <div class="actions">
        <button type="button" class="btn btn-secondary" @click="goBackOrEmit">{{ tr('Back', 'Atrás') }}</button>
        <button v-if="!hideIntroContinue || isEmbeddedMode" type="button" class="btn btn-primary" :disabled="isEmbeddedMode && !acknowledged" @click="goNext">
          {{ isEmbeddedMode ? tr('Continue to signature', 'Continuar a la firma') : tr('Continue', 'Continuar') }}
        </button>
      </div>
    </div>

    <div v-else-if="stage === 'acknowledge'" class="smart-disclosure-card">
      <div class="progress-label">{{ tr('Step', 'Paso') }} {{ stepNumber }} {{ tr('of', 'de') }} {{ totalSteps }}</div>
      <h3>{{ tr('Acknowledgment', 'Reconocimiento') }}</h3>
      <div v-if="acknowledgmentText" class="ack-body" v-html="acknowledgmentText" />
      <p v-else>
        {{ tr(
          'I have read and understand this disclosure statement, including the credentials and regulatory status of the providers listed.',
          'He leído y entiendo esta declaración de divulgación, incluidas las credenciales y el estado regulatorio de los proveedores listados.'
        ) }}
      </p>
      <div v-if="!isEmbeddedMode" class="signer-fields">
        <label>
          {{ tr('Your first name', 'Su nombre') }}
          <input v-model="signerFirstName" type="text" autocomplete="given-name" required />
        </label>
        <label>
          {{ tr('Your last name', 'Su apellido') }}
          <input v-model="signerLastName" type="text" autocomplete="family-name" required />
        </label>
        <label>
          {{ tr('Your email', 'Su correo') }}
          <input v-model="signerEmail" type="email" autocomplete="email" required />
        </label>
      </div>
      <label class="ack-checkbox" :class="{ 'required-highlight': !acknowledged }">
        <input v-model="acknowledged" type="checkbox" />
        <span>
          {{ tr(
            'I acknowledge that I have reviewed this disclosure and the parties listed.',
            'Reconozco que he revisado esta divulgación y las partes listadas.'
          ) }}
        </span>
      </label>
      <div class="actions">
        <button type="button" class="btn btn-secondary" @click="goBack">{{ tr('Back', 'Atrás') }}</button>
        <button type="button" class="btn btn-primary" :disabled="!canContinueFromAcknowledge" @click="goNext">
          {{ tr('Continue', 'Continuar') }}
        </button>
      </div>
    </div>

    <div v-else-if="stage === 'sign'" class="smart-disclosure-card">
      <div v-if="!isEmbeddedMode" class="progress-label">{{ tr('Step', 'Paso') }} {{ stepNumber }} {{ tr('of', 'de') }} {{ totalSteps }}</div>
      <h3>{{ tr('Electronic signature', 'Firma electrónica') }}</h3>
      <p>
        {{ tr(
          'Apply your saved signature to complete this disclosure, or draw a new one.',
          'Aplique su firma guardada para completar esta divulgación, o dibuje una nueva.'
        ) }}
      </p>

      <div v-if="!isEmbeddedMode" class="signer-fields">
        <label>
          {{ tr('Your first name', 'Su nombre') }}
          <input v-model="signerFirstName" type="text" autocomplete="given-name" required />
        </label>
        <label>
          {{ tr('Your last name', 'Su apellido') }}
          <input v-model="signerLastName" type="text" autocomplete="family-name" required />
        </label>
        <label>
          {{ tr('Your email', 'Su correo') }}
          <input v-model="signerEmail" type="email" autocomplete="email" required />
        </label>
      </div>

      <div v-if="signatureData && !forceResign" class="applied-sig">
        <div class="applied-sig-check">✓ {{ tr('Signature saved', 'Firma guardada') }}</div>
        <img :src="signatureData" alt="Saved signature" class="applied-sig-img" />
        <button type="button" class="btn btn-secondary btn-sm" @click="resign">
          {{ tr('Sign again', 'Firmar de nuevo') }}
        </button>
      </div>

      <template v-else>
        <div v-if="sessionSavedSignature" class="saved-sig-preview">
          <p class="muted small">{{ tr('Signature saved', 'Firma guardada') }}</p>
          <button type="button" class="saved-sig-thumb" @click="applySessionSignature">
            <img :src="sessionSavedSignature" alt="Saved signature preview" />
            <span>{{ tr('Apply my signature', 'Aplicar mi firma') }}</span>
          </button>
          <button type="button" class="btn btn-secondary btn-sm" @click="forceResign = true">
            {{ tr('Use a new signature', 'Usar una firma nueva') }}
          </button>
        </div>
        <div v-if="!sessionSavedSignature || forceResign" class="review-block">
          <SignaturePad
            compact
            :locale="resolvedLocale"
            :initial-value="''"
            @signed="onSigned"
          />
        </div>
      </template>

      <div class="actions">
        <button type="button" class="btn btn-secondary" @click="goBack">{{ tr('Back', 'Atrás') }}</button>
        <button
          type="button"
          class="btn btn-primary"
          :disabled="submitting || enrollmentSubmitting || !signatureData || !acknowledged"
          @click="submitDisclosure"
        >
          {{
            submitting
              ? tr('Submitting...', 'Enviando...')
              : (isEmbeddedMode
                ? (finalEnrollmentStep ? tr('Sign and submit enrollment', 'Firmar y enviar inscripción') : tr('Continue', 'Continuar'))
                : tr('Complete disclosure', 'Completar divulgación'))
          }}
        </button>
      </div>
    </div>

    <div v-else-if="stage === 'complete'" class="smart-disclosure-card">
      <h3>{{ tr('Disclosure completed', 'Divulgacion completada') }}</h3>
      <p>
        {{ tr(
          'The smart disclosure was signed successfully.',
          'La divulgación inteligente se firmó correctamente.'
        ) }}
      </p>
      <div class="actions">
        <a
          v-if="downloadUrl"
          class="btn btn-primary"
          :href="downloadUrl"
          target="_blank"
          rel="noopener"
        >
          {{ tr('Download signed disclosure', 'Descargar divulgación firmada') }}
        </a>
      </div>
    </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import api from '../../services/api';
import SignaturePad from '../SignaturePad.vue';
import ClientAgencyLogo from '../clients/ClientAgencyLogo.vue';

const CATEGORY_ORDER = ['FULLY_LICENSED', 'PRE_LICENSED', 'UNLICENSED', 'UNVERIFIED'];
const CATEGORY_LABELS = {
  FULLY_LICENSED: { en: 'FULLY LICENSED', es: 'COMPLETAMENTE LICENCIADO' },
  PRE_LICENSED: { en: 'PRE-LICENSED', es: 'PRE-LICENCIADO' },
  UNLICENSED: { en: 'UNLICENSED', es: 'SIN LICENCIA' },
  UNVERIFIED: { en: 'Credential status needs review', es: 'El estado de la credencial requiere revisión' }
};

const props = defineProps({
  finalEnrollmentStep: Boolean,
  enrollmentSubmitting: Boolean,
  previewOnly: Boolean,
  disclosureContext: {
    type: Object,
    default: null
  },
  publicKey: {
    type: String,
    required: true
  },
  submissionId: {
    type: [Number, String],
    default: null
  },
  sessionToken: {
    type: String,
    default: ''
  },
  mode: {
    type: String,
    default: 'standalone'
  },
  locale: {
    type: String,
    default: 'en'
  },
  link: {
    type: Object,
    default: null
  },
  boundClient: {
    type: Object,
    default: null
  },
  hideIntroContinue: {
    type: Boolean,
    default: false
  },
  savedCapture: {
    type: Object,
    default: null
  },
  sessionSavedSignature: {
    type: String,
    default: ''
  }
});

const emit = defineEmits(['completed', 'captured', 'back']);

const stageIndex = ref(0);
const localSubmissionId = ref(props.submissionId || null);
const signatureData = ref('');
const forceResign = ref(false);
const acknowledged = ref(false);
const submitting = ref(false);
const error = ref('');
const downloadUrl = ref('');
const signerFirstName = ref('');
const signerLastName = ref('');
const signerEmail = ref('');

watch(
  () => props.disclosureContext?.signerPrefill,
  (prefill) => {
    if (!prefill || typeof prefill !== 'object') return;
    if (!signerFirstName.value && prefill.firstName) signerFirstName.value = String(prefill.firstName);
    if (!signerLastName.value && prefill.lastName) signerLastName.value = String(prefill.lastName);
    if (!signerEmail.value && prefill.email) signerEmail.value = String(prefill.email);
  },
  { immediate: true }
);

const canContinueFromAcknowledge = computed(() => {
  if (!acknowledged.value) return false;
  if (isEmbeddedMode.value) return true;
  return !!String(signerFirstName.value || '').trim()
    && !!String(signerLastName.value || '').trim()
    && String(signerEmail.value || '').includes('@');
});

const buildDisclosurePayload = () => ({
  acknowledged: !!acknowledged.value,
  signatureData: signatureData.value || null,
  locale: props.disclosureContext?.locale || resolvedLocale.value,
  contentHash: props.disclosureContext?.contentHash || props.disclosureContext?.content_hash || null,
  signerName: [signerFirstName.value, signerLastName.value].filter(Boolean).join(' ').trim() || null,
  signerEmail: String(signerEmail.value || '').trim() || null,
  providers: providers.value.map((p) => ({
    id: p.id || p.userId || p.user_id || null,
    fullName: providerDisplayName(p),
    category: normalizeCategory(p.category || p.licenseCategory || p.credentialCategory),
    credentialFingerprint: p.credentialFingerprint || p.credential_fingerprint || null,
    licenseNumber: p.licenseNumber || p.license_number || null,
    education: p.education || null,
    regulatoryBoard: p.regulatoryBoard || p.specificRegulatoryBoard || null
  })),
  businessEntity: businessEntityBlock.value
    ? {
        name: businessEntityBlock.value.name || null,
        address: businessEntityBlock.value.address || null
      }
    : null
});

const buildSubmissionPayload = () => {
  const client = props.disclosureContext?.client || props.boundClient || {};
  const clientId = client.id || client.client_id || null;
  const clientFullName = client.fullName || client.full_name || '';
  const firstName = String(signerFirstName.value || '').trim();
  const lastName = String(signerLastName.value || '').trim();
  const email = String(signerEmail.value || '').trim();
  const signerName = [firstName, lastName].filter(Boolean).join(' ').trim();
  return {
    sessionToken: props.sessionToken || null,
    signerName: signerName || null,
    signerEmail: email || null,
    guardian: {
      firstName: firstName || null,
      lastName: lastName || null,
      email: email || null
    },
    intakeData: {
      smartDisclosure: buildDisclosurePayload(),
      clients: clientId || clientFullName
        ? [{ id: clientId, fullName: clientFullName || null }]
        : []
    }
  };
};
const resolvedLocale = computed(() => {
  const code = String(
    props.locale
    || props.disclosureContext?.locale
    || props.link?.language_code
    || 'en'
  ).trim().toLowerCase();
  return code.startsWith('es') ? 'es' : 'en';
});
const tr = (english, spanish) => (resolvedLocale.value === 'es' ? spanish : english);

const copy = computed(() => {
  const ctx = props.disclosureContext || {};
  return (ctx.copy && typeof ctx.copy === 'object') ? ctx.copy : {};
});

const htmlSections = computed(() => {
  const ctx = props.disclosureContext || {};
  if (Array.isArray(ctx.sections) && ctx.sections.length) {
    return ctx.sections
      .map((section, idx) => ({
        id: section.id || `section_${idx}`,
        title: section.id === 'intro' ? '' : section.title || '',
        html: String(section.html || section.body || section.content || '')
      }))
      .filter((section) => section.html && section.id !== 'levels');
  }
  const fromCopy = [];
  const pairs = [
    ['intro', copy.value.introTitle || tr('Introduction', 'Introduccion'), copy.value.introHtml || copy.value.intro],
    ['dora', copy.value.doraTitle || 'DORA', copy.value.doraHtml || copy.value.dora],
    ['levels', null, null] // rendered separately
  ];
  for (const [id, title, html] of pairs) {
    if (id === 'levels') continue;
    if (html) fromCopy.push({ id, title, html: String(html) });
  }
  return fromCopy;
});

const businessEntityBlock = computed(() => {
  const ctx = props.disclosureContext || {};
  const entity = ctx.businessEntity || ctx.business_entity || copy.value.businessEntity || null;
  const html = copy.value.businessEntityHtml || copy.value.business_entity_html || entity?.html || '';
  const text = copy.value.businessEntityText || entity?.text || '';
  if (!entity && !html && !text) return null;
  return {
    name: entity?.name || entity?.legalName || '',
    address: entity?.address || '',
    phone: entity?.phone || '',
    email: entity?.email || '',
    html: html || '',
    text: text || ''
  };
});

const rightsHtml = computed(() =>
  String(copy.value.rightsHtml || copy.value.clientRightsHtml || copy.value.rights || '').trim()
);
const levelsHtml = computed(() =>
  String(copy.value.levelsHtml || copy.value.levelsOfRegulationHtml || copy.value.levelsOfRegulation || '').trim()
);
const acknowledgmentText = computed(() =>
  String(copy.value.acknowledgmentHtml || copy.value.acknowledgmentText || copy.value.acknowledgment || '').trim()
);

const normalizeCategory = (raw) => {
  const value = String(raw || '').trim().toUpperCase().replace(/\s+/g, '_').replace(/-/g, '_');
  if (value.includes('FULLY') || value === 'LICENSED') return 'FULLY_LICENSED';
  if (value.includes('PRE')) return 'PRE_LICENSED';
  if (value.includes('UNLICENSED') || value === 'UNLICENSED') return 'UNLICENSED';
  return 'UNVERIFIED';
};

const providers = computed(() => {
  const list = props.disclosureContext?.providers;
  return Array.isArray(list) ? list : [];
});

const categoryLabel = (key) => {
  const fromCopy = {
    FULLY_LICENSED: copy.value.fullyLicensedHeading || copy.value.fully_licensed_heading,
    PRE_LICENSED: copy.value.preLicensedHeading || copy.value.pre_licensed_heading,
    UNLICENSED: copy.value.unlicensedHeading || copy.value.unlicensed_heading
  }[key];
  if (fromCopy) return String(fromCopy);
  const labels = CATEGORY_LABELS[key] || CATEGORY_LABELS.UNLICENSED;
  return resolvedLocale.value === 'es' ? labels.es : labels.en;
};

const providerScopes = computed(() => {
  const context = props.disclosureContext || {};
  const groupByCategory = (list) => CATEGORY_ORDER.map(key => ({
    key,
    label: categoryLabel(key),
    providers: list.filter(provider => normalizeCategory(provider.category || provider.licenseCategory || provider.credentialCategory) === key)
  })).filter(group => group.providers.length);
  if (context.school && !context.assignedTeamOnly) {
    const schoolTeam = providers.value.filter(provider => provider.schoolAssigned);
    const otherProviders = providers.value.filter(provider => !provider.schoolAssigned);
    return [
      { key: 'school', label: tr('Assigned to this school', 'Asignados a esta escuela'), groups: groupByCategory(schoolTeam) },
      ...(otherProviders.length ? [{
        key: 'city',
        label: [tr('Other school providers', 'Otros proveedores escolares'), context.school.city].filter(Boolean).join(' · '),
        groups: groupByCategory(otherProviders)
      }] : [])
    ];
  }
  const label = context.assignedTeamOnly ? tr('Assigned care team', 'Equipo de atención asignado')
    : tr('Current providers', 'Proveedores actuales');
  return [{ key: 'current', label, groups: groupByCategory(providers.value) }];
});

const isEmbeddedMode = computed(() => String(props.mode || '').toLowerCase() === 'embedded');
const stageOrder = computed(() => (
  isEmbeddedMode.value ? ['intro', 'sign', 'complete'] : ['intro', 'acknowledge', 'sign', 'complete']
));
const stage = computed(() => stageOrder.value[stageIndex.value] || 'intro');
const totalSteps = computed(() => Math.max(stageOrder.value.length - 1, 1));
const stepNumber = computed(() => Math.min(stageIndex.value + 1, totalSteps.value));

watch(
  () => props.submissionId,
  (next) => {
    if (next != null && next !== '') localSubmissionId.value = next;
  }
);

const providerDisplayName = (provider) => {
  const name = String(provider.fullName || provider.full_name || '').trim();
  if (name) return name;
  return [provider.firstName || provider.first_name, provider.lastName || provider.last_name]
    .filter(Boolean)
    .join(' ')
    .trim() || '—';
};

const licenseLine = (provider) => {
  const number = String(provider.licenseNumber || provider.license_number || provider.licenseOrServiceProvider || '');
  return /\d/.test(number) ? number : '';
};

const supervisorLines = (provider) => {
  const lines = [];
  const supervisors = Array.isArray(provider.supervisors) ? provider.supervisors : [];
  for (const sup of supervisors) {
    const name = String(sup.fullName || sup.name || '').trim();
    if (!name) continue;
    const kind = String(sup.type || sup.kind || '').toLowerCase();
    const labels = {
      billing: tr('Billing supervisor', 'Supervisor de facturación'),
      clinical: tr('Clinical supervisor', 'Supervisor clínico'),
      management: tr('Management', 'Dirección')
    };
    const label = labels[kind] || String(sup.type || sup.kind || tr('Supervisor', 'Supervisor'));
    const credential = String(sup.credential || '').trim();
    lines.push({ label, value: credential ? `${name}, ${credential}` : name });
  }
  if (!lines.length) {
    if (provider.clinicalSupervisor) {
      lines.push({
        label: tr('Clinical supervisor', 'Supervisor clinico'),
        value: String(provider.clinicalSupervisor)
      });
    }
    if (provider.billingSupervisor) {
      lines.push({
        label: tr('Billing supervisor', 'Supervisor de facturacion'),
        value: String(provider.billingSupervisor)
      });
    }
  }
  return lines;
};

const goNext = () => {
  error.value = '';
  if (!providers.value.length) {
    error.value = tr('The provider disclosure is not ready. Please contact your care team before continuing.', 'La declaración del proveedor aún no está lista. Comuníquese con su equipo de atención antes de continuar.');
    return;
  }
  if (stage.value === 'complete') {
    emit('captured', { smartDisclosure: buildDisclosurePayload() });
    return;
  }
  if ((stage.value === 'acknowledge' || (isEmbeddedMode.value && stage.value === 'intro')) && !acknowledged.value) {
    error.value = tr('Please acknowledge the disclosure to continue.', 'Reconozca la divulgación para continuar.');
    return;
  }
  if (stage.value === 'acknowledge' && !isEmbeddedMode.value && !canContinueFromAcknowledge.value) {
    error.value = tr(
      'Please enter your name and email to continue.',
      'Ingrese su nombre y correo para continuar.'
    );
    return;
  }
  if (stage.value === 'sign') {
    submitDisclosure();
    return;
  }
  if (stageIndex.value < stageOrder.value.length - 1) {
    stageIndex.value += 1;
  }
};

const goBack = () => {
  error.value = '';
  if (stageIndex.value > 0) stageIndex.value -= 1;
};

const goBackOrEmit = () => {
  if (stageIndex.value > 0) {
    goBack();
    return;
  }
  emit('back');
};

defineExpose({ goNext, goBack });

const onSigned = (dataUrl) => {
  signatureData.value = dataUrl || '';
  forceResign.value = false;
  error.value = '';
};

function applySessionSignature() {
  const sig = String(props.sessionSavedSignature || '').trim();
  if (!sig) return;
  signatureData.value = sig;
  forceResign.value = false;
  error.value = '';
}

// Reaching the signing page or acknowledging text must not silently apply a
// signature from another section. The signer uses Apply my signature explicitly.

function resign() {
  signatureData.value = '';
  forceResign.value = true;
}

watch(
  () => [props.savedCapture, props.disclosureContext?.locale, props.disclosureContext?.contentHash],
  ([saved]) => {
    acknowledged.value = false;
    signatureData.value = '';
    stageIndex.value = 0;
    if (!saved?.signatureData || saved.locale !== props.disclosureContext?.locale
      || saved.contentHash !== props.disclosureContext?.contentHash) return;
    acknowledged.value = true;
    signatureData.value = saved.signatureData;
    const signIdx = stageOrder.value.indexOf('sign');
    if (signIdx >= 0) stageIndex.value = signIdx;
  },
  { immediate: true }
);

const withRequestTimeout = (promise, ms = 30000) =>
  Promise.race([
    promise,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error('request_timeout')), ms);
    })
  ]);

const submitDisclosure = async () => {
  if (submitting.value || props.enrollmentSubmitting) return;
  if (props.previewOnly) return;
  if (!providers.value.length) {
    error.value = tr('The provider disclosure is not ready. Please contact your care team before continuing.', 'La declaración del proveedor aún no está lista. Comuníquese con su equipo de atención antes de continuar.');
    return;
  }
  if (!acknowledged.value) {
    error.value = tr('Please acknowledge the disclosure to continue.', 'Reconozca la divulgación para continuar.');
    return;
  }
  if (!isEmbeddedMode.value) {
    const firstName = String(signerFirstName.value || '').trim();
    const lastName = String(signerLastName.value || '').trim();
    const email = String(signerEmail.value || '').trim();
    if (!firstName || !lastName || !email.includes('@')) {
      error.value = tr(
        'Please enter your name and email before completing the disclosure.',
        'Ingrese su nombre y correo antes de completar la divulgación.'
      );
      return;
    }
  }
  if (!signatureData.value) {
    error.value = tr('Please save your signature before submitting.', 'Guarde su firma antes de enviar.');
    return;
  }
  submitting.value = true;
  error.value = '';
  try {
    const payload = buildDisclosurePayload();
    if (isEmbeddedMode.value) {
      emit('captured', { smartDisclosure: payload });
      return;
    }
    if (!localSubmissionId.value) {
      const consentResp = await withRequestTimeout(
        api.post(`/public-intake/${props.publicKey}/consent`, buildSubmissionPayload()),
        45000
      );
      localSubmissionId.value = consentResp.data?.submission?.id || null;
      if (consentResp.data?.alreadyCompleted) {
        downloadUrl.value = consentResp.data?.downloadUrl || '';
        stageIndex.value = stageOrder.value.indexOf('complete');
        emit('completed', {
          submissionId: localSubmissionId.value,
          downloadUrl: downloadUrl.value,
          emailDelivery: consentResp.data?.emailDelivery || null
        });
        return;
      }
    }
    if (!localSubmissionId.value) {
      error.value = tr('Unable to start this signing session.', 'No se pudo iniciar esta sesion de firma.');
      return;
    }
    const finalizeResp = await withRequestTimeout(
      api.post(`/public-intake/${props.publicKey}/${localSubmissionId.value}/finalize`, {
        ...buildSubmissionPayload(),
        submissionId: localSubmissionId.value,
        signatureData: signatureData.value,
        intakeData: {
          smartDisclosure: payload
        }
      }),
      60000
    );
    downloadUrl.value = finalizeResp.data?.downloadUrl || '';
    stageIndex.value = stageOrder.value.indexOf('complete');
    emit('completed', {
      submissionId: localSubmissionId.value,
      downloadUrl: downloadUrl.value,
      emailDelivery: finalizeResp.data?.emailDelivery || null
    });
  } catch (err) {
    if (String(err?.message || '').includes('request_timeout')) {
      error.value = tr(
        'This is taking too long to submit. Please retry in a few seconds.',
        'Esto esta tardando demasiado. Intente de nuevo en unos segundos.'
      );
    } else {
      error.value = err.response?.data?.error?.message
        || tr('Failed to complete the smart disclosure.', 'No se pudo completar la divulgación inteligente.');
    }
  } finally {
    submitting.value = false;
  }
};
</script>

<style scoped>
.disclosure-brand { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
.disclosure-brand h3, .disclosure-brand p { margin: 0; }
.disclosure-brand__logo { width: 44px; height: 44px; object-fit: contain; border-radius: 8px; }
.disclosure-provider-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 250px), 1fr)); gap: 8px; }

.flow-stages { display: contents; }
.form-preview-nav { display: flex; gap: 12px; align-items: center; margin-bottom: 16px; }
.smart-disclosure-flow {
  display: grid;
  gap: 16px;
}

.smart-disclosure-card {
  background: transparent;
  border: none;
  border-radius: 0;
  padding: 0;
  box-shadow: none;
}

.smart-disclosure-card > h3 {
  color: var(--df-primary, #1e4d3b);
  font-weight: 750;
  letter-spacing: -0.02em;
}

.progress-label {
  color: var(--df-primary, var(--text-secondary));
  font-size: 13px;
  font-weight: 700;
  margin-bottom: 6px;
}

.lead {
  color: var(--text-secondary);
  margin-bottom: 16px;
}

.disclosure-scroll {
  max-height: min(58vh, 640px);
  overflow: auto;
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 8px;
  padding: 12px 14px;
  background: #fafafa;
  margin: 0 0 12px;
}

.disclosure-section {
  margin: 18px 0;
  padding-top: 8px;
  border-top: 1px solid var(--border, #e2e8f0);
}

.disclosure-section > h4,
.provider-group__title {
  margin: 0 0 10px;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.02em;
  color: var(--df-primary, #1e4d3b);
}

.disclosure-html :deep(p) {
  margin: 0 0 10px;
  line-height: 1.55;
}

.disclosure-html :deep(ul),
.disclosure-html :deep(ol) {
  margin: 0 0 10px 1.2rem;
  padding: 0;
}

.entity-block p {
  margin: 0 0 4px;
}

.provider-group__title {
  text-transform: uppercase;
}

.provider-row {
  padding: 10px 12px;
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 8px;
  overflow-wrap: anywhere;
}

.provider-row__name {
  font-weight: 700;
  margin-bottom: 6px;
}

.provider-row__title {
  font-weight: 500;
  color: var(--text-secondary);
  margin-left: 6px;
}

.provider-row__meta {
  display: grid;
  gap: 4px;
  font-size: 13px;
  color: var(--text-secondary);
}

.meta-label {
  font-weight: 600;
  color: var(--text-primary);
  margin-right: 4px;
}

.signer-fields {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin: 14px 0 4px;
}
.signer-fields label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 0.9rem;
  font-weight: 600;
  color: #334155;
}
.signer-fields label:last-child {
  grid-column: 1 / -1;
}
.signer-fields input {
  font: inherit;
  font-weight: 500;
  padding: 10px 12px;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  background: #fff;
}
@media (max-width: 560px) {
  .signer-fields {
    grid-template-columns: 1fr;
  }
  .signer-fields label:last-child {
    grid-column: auto;
  }
}

.ack-checkbox {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  margin: 16px 0;
  padding: 12px 14px;
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 10px;
  background: var(--bg-secondary, #f8fafc);
  cursor: pointer;
}

.ack-checkbox.required-highlight {
  border-color: #f59e0b;
  background: #fffbeb;
}

.ack-checkbox input {
  margin-top: 3px;
}

.ack-body {
  line-height: 1.55;
}

.review-block {
  margin: 16px 0;
}

.saved-sig-preview {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 12px 0;
}
.saved-sig-thumb {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  border: 1px solid #99f6e4;
  background: #f0fdfa;
  border-radius: 10px;
  padding: 10px 12px;
  cursor: pointer;
  max-width: 320px;
  text-align: left;
  font: inherit;
  font-weight: 700;
  color: #0f766e;
}
.saved-sig-thumb img {
  max-width: 240px;
  max-height: 72px;
  object-fit: contain;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 6px;
}
.applied-sig {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 12px 0;
}
.applied-sig-check {
  font-weight: 700;
  color: #166534;
}
.applied-sig-img {
  max-width: 280px;
  border: 1px solid #e5e7eb;
  border-radius: 6px;
  background: #fff;
}

.actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 18px;
}

.error {
  color: #b91c1c;
  background: #fef2f2;
  border: 1px solid #fecaca;
  border-radius: 8px;
  padding: 10px 12px;
}

.muted {
  color: var(--text-secondary, #64748b);
  font-size: 13px;
}
</style>
