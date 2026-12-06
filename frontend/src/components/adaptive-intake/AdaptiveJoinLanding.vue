<template>
  <div class="ajl" :class="[`ajl--${presentation.device}`, `ajl--footer-${view.footerStyle}`, { 'ajl--serene': serene, 'ajl--design': designMode, 'ajl--rail-first': view.railPlacement === 'before' }]" :style="themeVars" @click.capture="selectFromCanvas" @keydown="selectWithKeyboard">
    <link rel="stylesheet" :href="JOIN_FONT_HREF" />
    <div class="ajl-bg" :style="backgroundStyle" aria-hidden="true" />
    <header v-if="serene" class="ajl-masthead">
      <router-link v-if="!designMode" class="ajl-back" :to="publicWebsitePath(agencySlug)"><PublicEntryIcon name="arrow-left" />{{ isSpanish ? 'Volver al sitio web' : 'Back to website' }}</router-link>
      <div class="ajl-masthead-brand">
        <div v-if="!view.hidden.logo" v-bind="elementAttrs('logo')"><img v-if="headerLogoUrl" class="ajl-header-logo" :src="headerLogoUrl" :alt="agencyName" width="310" height="46" /><strong v-else class="ajl-agency-name">{{ agencyName }}</strong></div>
        <p v-if="!view.hidden.tagline" class="ajl-masthead-tagline" v-bind="elementAttrs('tagline')">{{ copy.sidebarTagline }}</p>
        <p v-if="!view.hidden.values" class="ajl-masthead-values" v-bind="elementAttrs('values')"><span v-for="value in mastheadValues" :key="value">{{ value }}</span></p>
      </div>
      <div v-if="platforms.length" class="ajl-platforms"><div v-for="platform in platforms" :key="platform.name" class="ajl-platform-brand" translate="no"><small>{{ platform.role }}</small><span><img v-if="platform.icon" :src="platform.icon" alt="" />{{ platform.name }}</span></div></div>
    </header>
    <aside v-if="!serene" class="ajl-rail" aria-label="Organization and support">
      <router-link v-if="!designMode && publicWebsitePath(agencySlug)" class="ajl-back" :to="publicWebsitePath(agencySlug)">← Back to website</router-link>
      <template v-for="key in view.order.rail" :key="key">
        <section v-if="!view.hidden[key]" class="ajl-block" :class="[`ajl-block--${key}`, { 'ajl-block--selected': designMode && selectedElement === key }]" :style="blockStyle(key)" v-bind="elementAttrs(key)">
          <JoinCustomElement v-if="elementFor(key)?.type" :element="elementFor(key)" :copy="copy" />
          <template v-else-if="key === 'logo'">
            <img v-if="logoUrl" class="ajl-logo" :src="logoUrl" :alt="agencyName" />
            <span v-else class="ajl-logo-fallback">{{ agencyName.charAt(0) }}</span>
          </template>
          <p v-else-if="key === 'tagline'" class="ajl-tagline">{{ copy.sidebarTagline }}</p>
          <p v-else-if="key === 'script'" class="ajl-script">{{ copy.sidebarScript }}</p>
          <ul v-else-if="key === 'values'" class="ajl-values"><li v-for="(value, index) in [copy.value1, copy.value2, copy.value3].filter(Boolean)" :key="index"><span aria-hidden="true">{{ ['♡', '◇', '❧'][index] }}</span>{{ value }}</li></ul>
          <div v-else-if="key === 'help'" class="ajl-help">
            <h2>{{ copy.helpTitle }}</h2><p>{{ copy.helpBody }}</p>
            <a v-if="contactTel" class="ajl-help-line" :href="`tel:${contactTel}`">{{ contactPhone }}</a>
            <a v-if="contactEmail" class="ajl-help-line" :href="`mailto:${contactEmail}`">{{ contactEmail }}</a>
            <button v-if="copy.sendMessage" type="button" class="ajl-help-btn" @click="continueAction('contact-support')">{{ copy.sendMessage }}</button>
          </div>
        </section>
      </template>
    </aside>
    <main class="ajl-main">
      <h1 v-if="view.hidden.welcome" class="ajl-sr-only">{{ agencyName }} enrollment</h1>
      <div v-if="canEdit && !designMode" class="ajl-editbar"><button ref="editButton" type="button" class="ajl-edit-btn" @click="designerOpen = true">Edit this page</button><span v-if="savedNotice" role="status">{{ savedNotice }}</span></div>
      <template v-for="key in view.order.main" :key="key">
        <section v-if="!view.hidden[key]" class="ajl-block" :class="[`ajl-block--${key}`, { 'ajl-block--selected': designMode && selectedElement === key }]" :style="blockStyle(key)" v-bind="elementAttrs(key)">
          <JoinCustomElement v-if="elementFor(key)?.type" :element="elementFor(key)" :copy="copy" />
          <template v-else-if="key === 'welcome' && copy.welcomeTitle">
            <h1 class="ajl-welcome"><template v-if="serene && welcomeParts"><span>{{ welcomeParts[1] }}</span> <strong>{{ welcomeParts[2] }}</strong></template><template v-else>{{ copy.welcomeTitle }}</template></h1>
            <p v-if="serene && !view.hidden.script && copy.sidebarScript" class="ajl-reassurance" v-bind="elementAttrs('script')">{{ copy.sidebarScript }}</p>
          </template>
          <p v-else-if="key === 'glad' && copy.welcomeGlad" class="ajl-glad">{{ copy.welcomeGlad }}</p>
          <p v-else-if="key === 'lead' && copy.welcomeLead" class="ajl-lead">{{ copy.welcomeLead }}</p>
          <div v-else-if="key === 'cards'" class="ajl-cards">
            <template v-for="cardKey in view.order.cards" :key="cardKey">
              <article v-if="!view.hidden[cardKey]" class="ajl-card" :class="[`ajl-card--${cardKey}`, { 'ajl-card--disabled': cardKey === 'full' && !full.enabled, 'ajl-block--selected': designMode && selectedElement === cardKey }]" :style="{ textAlign: view.align[cardKey] || 'left' }" v-bind="elementAttrs(cardKey)">
                <div class="ajl-card-band"><strong>{{ choiceLabels[cardKey] }}</strong><span class="ajl-card-time"><PublicEntryIcon name="clock" />{{ cards[cardKey].duration || (cardKey === 'quick' ? '1–5 min' : '10–20 min') }}</span></div>
                <div class="ajl-card-top"><span class="ajl-card-icon"><PublicEntryIcon :name="cardKey === 'quick' ? (serene ? 'leaf' : 'bolt') : 'document'" /></span></div>
                <h2>{{ cards[cardKey].title }}</h2><p class="ajl-card-tag">{{ cards[cardKey].tagline }}</p><p class="ajl-card-desc">{{ cards[cardKey].description }}</p>
                <ul v-if="cards[cardKey].bullets?.length"><li v-for="(bullet, i) in cards[cardKey].bullets" :key="i"><PublicEntryIcon v-if="serene" name="check" />{{ bullet }}</li></ul>
                <div class="ajl-card-fit" translate="no"><span v-if="serene" class="ajl-fit-icon"><PublicEntryIcon :name="cardKey === 'quick' ? 'people' : 'person'" /></span><div><strong>{{ isSpanish ? 'Ideal para ti si…' : 'Best for you if…' }}</strong><p>{{ choiceHelp[cardKey] }}</p></div></div>
                <button type="button" class="ajl-cta" :style="{color: contrastTextColor(themeVars[cardKey === 'full' ? '--ajl-secondary-color' : '--ajl-primary-color'])}" :disabled="!designMode && cardKey === 'full' && !full.enabled" @click="continueAction('continue', cardKey)">{{ cardKey === 'full' && !full.enabled ? (full.disabledReason || 'Not available yet') : cards[cardKey].cta }}</button>
                <p v-if="!serene" class="ajl-card-foot">{{ cards[cardKey].footer }}</p>
              </article>
            </template>
          </div>
        </section>
      </template>
    </main>
    <div v-if="serene" class="ajl-support-region">
      <section v-if="!view.hidden.help" class="ajl-support-bar" v-bind="elementAttrs('help')">
        <div class="ajl-support-intro"><span class="ajl-support-icon"><PublicEntryIcon name="headset" /></span><div><p>{{ copy.helpTitle }}</p><h2>{{ copy.helpBody }}</h2></div></div>
        <a v-if="contactTel" class="ajl-support-link" :href="`tel:${contactTel}`"><PublicEntryIcon name="phone" /><span>{{ contactPhone }}</span></a>
        <a v-if="contactEmail" class="ajl-support-link" :href="`mailto:${contactEmail}`"><PublicEntryIcon name="mail" /><span>{{ contactEmail }}</span></a>
        <button v-if="copy.sendMessage" type="button" class="ajl-help-btn" @click="continueAction('contact-support')"><PublicEntryIcon name="message" />{{ copy.sendMessage }}</button>
      </section>
      <section v-for="element in customRailElements" :key="element.id" class="ajl-block" :style="blockStyle(element.id)" v-bind="elementAttrs(element.id)"><JoinCustomElement :element="element" :copy="copy" /></section>
    </div>
    <footer v-if="view.footerStyle !== 'hidden' && !view.hidden.footer" class="ajl-footer" translate="no" :style="{ textAlign: view.align.footer, justifyContent: view.align.footer === 'right' ? 'flex-end' : view.align.footer === 'center' ? 'center' : 'flex-start' }" :class="{ 'ajl-block--selected': designMode && selectedElement === 'footer' }" v-bind="elementAttrs('footer')">
      <span v-for="item in footerTrust" :key="item.icon"><PublicEntryIcon :name="item.icon" /><span><b>{{ item.label }}</b><small v-if="serene">{{ item.detail }}</small></span></span><strong v-if="!serene">{{ copy.slogan }}</strong>
    </footer>
    <PublicEntryLegalFooter :language="isSpanish ? 'es' : 'en'" :organization-slug="agencySlug" />
  </div>
  <JoinPageDesigner v-if="designerOpen && canEdit" :config="config" :agency-slug="agencySlug" :service-type="serviceType" :quick="quick" :full="full" :contact-phone="contactPhone" :contact-tel="contactTel" :contact-email="contactEmail" @close="closeDesigner" @saved="onSaved" />
</template>
<script setup>
import {contrastTextColor} from '../../utils/colorContrast.js';
import { enrollmentPlatforms } from '../../utils/enrollmentPlatform';
import { i18n } from '../../i18n.js';
import PublicEntryIcon from '../digital-form/PublicEntryIcon.vue';
import PublicEntryLegalFooter from '../digital-form/PublicEntryLegalFooter.vue';
import {publicWebsitePath} from '../../utils/publicWebsitePath';
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { JOIN_FONT_HREF, fontFamilyById, writeJoinLandingCache } from '../../utils/joinLandingTemplate';
import { joinDesignElements, joinCards, resolveJoinPresentation, safeJoinImage } from '../../utils/joinPageDesign';
import JoinCustomElement from './JoinCustomElement.vue';
import { publicEntryBackground } from '../../utils/tenantBrandAssets';
const JoinPageDesigner = defineAsyncComponent(() => import('./JoinPageDesigner.vue'));
const props = defineProps({
  config: { type: Object, default: null }, agencySlug: { type: String, default: '' }, serviceType: { type: String, default: '' },
  quick: { type: Object, required: true }, full: { type: Object, required: true },
  contactPhone: { type: String, default: '' }, contactTel: { type: String, default: '' }, contactEmail: { type: String, default: '' },
  canEdit: { type: Boolean, default: false }, designMode: { type: Boolean, default: false }, selectedElement: { type: String, default: '' }
});
const emit = defineEmits(['continue', 'contact-support', 'tenant-updated', 'select-element']);
const viewportWidth = ref(typeof window === 'undefined' ? 1440 : window.innerWidth);
const designerOpen = ref(false); const savedNotice = ref(''); const editButton = ref(null);
const presentation = computed(() => resolveJoinPresentation(props.config, viewportWidth.value, props.agencySlug || props.config?.agency?.slug));
const serene = computed(() => true);
const view = computed(() => presentation.value.view); const copy = computed(() => presentation.value.copy);
const elements = computed(() => joinDesignElements(presentation.value.design));
const customRailElements = computed(() => view.value.order.rail.map(id => elements.value.find(e => e.id === id && e.type && !view.value.hidden[id])).filter(Boolean));
const welcomeParts = computed(() => String(copy.value.welcomeTitle || '').match(/^(Welcome to|Bienvenid[oa]s? a) (.+?)[!.]?$/));
const elementFor = key => elements.value.find(e => e.id === key);
const cards = computed(() => {
  const result = joinCards(copy.value, props.quick, props.full);
  // Program identity must remain accurate even when a saved page design has
  // the generic tutoring title from another learning program.
  if (props.full.programTitle) result.full.title = props.full.programTitle;
  return result;
});
const agencyName = computed(() => props.config?.agency?.name || 'Welcome');
const platforms = computed(() => enrollmentPlatforms(props.config?.branding, isSpanish.value ? 'es' : 'en'));
const logoUrl = computed(() => safeJoinImage(props.config?.branding?.logoUrl || props.config?.branding?.agencyLogoUrl || props.config?.branding?.organizationLogoUrl || props.config?.agency?.logo_url || props.config?.agency?.logoUrl || (props.agencySlug === 'itsco' ? '/assets/provider-action/itsco-logo.png' : '')));
const headerLogoUrl = computed(() => props.agencySlug === 'itsco' && (!logoUrl.value || logoUrl.value.startsWith('/assets/itsco/logo.png')) ? '/assets/provider-action/itsco-logo.png' : logoUrl.value);
const brandColor = computed(() => props.config?.branding?.colorPalette?.primary || props.config?.branding?.color_palette?.primary || props.config?.branding?.colors?.primary || view.value.primaryColor);
const backgroundStyle = computed(() => {
  const chosen = view.value.backgroundUrl || presentation.value.design.backgroundUrl;
  const background = serene.value && (!chosen || /\/assets\/(?:intake-themes|WelcomeImages\/ITSCO)/i.test(chosen)) ? '/assets/WelcomeImages/scenic/regular2.webp' : publicEntryBackground(chosen, props.agencySlug || props.config?.agency?.slug);
  return { backgroundImage: `url(${JSON.stringify(background)})`, backgroundPosition: `${view.value.backgroundX}% ${view.value.backgroundY}%` };
});
const themeVars = computed(() => ({
  '--ajl-brand': brandColor.value, '--ajl-body-font': fontFamilyById(view.value.fonts.body), '--ajl-welcome-font': fontFamilyById(view.value.fonts.welcome), '--ajl-script-font': fontFamilyById(view.value.fonts.script), '--ajl-card-font': fontFamilyById(view.value.fonts.cardTitle),
  '--ajl-script-size': `${view.value.sizes.script}rem`, '--ajl-logo-width': `${view.value.sizes.logoWidth}px`, '--ajl-welcome-size': `${view.value.sizes.welcome}rem`, '--ajl-glad-size': `${view.value.sizes.glad}rem`, '--ajl-lead-size': `${view.value.sizes.lead}rem`, '--ajl-card-size': `${view.value.sizes.cardTitle}rem`,
  '--ajl-background-wash': view.value.backgroundWash / 100, '--ajl-heading-color': view.value.headingColor, '--ajl-primary-color': props.config?.copy?.layout?.design?.views?.[presentation.value.device]?.primaryColor || brandColor.value, '--ajl-secondary-color': view.value.secondaryColor, '--ajl-surface-color': view.value.surfaceColor,
  '--ajl-padding': `${view.value.padding}px`, '--ajl-gap': `${view.value.gap}px`
}));
const isSpanish = computed(() => i18n.global.locale.value === 'es');
const mastheadValues = computed(() => {
  const shortLabels = { 'Supportive & Welcoming': 'Support', 'Personalized to Your Needs': 'Growth', 'Focused on Growth & Well-Being': 'Well-being', 'Apoyo y bienvenida': 'Apoyo', 'Personalizado a sus necesidades': 'Crecimiento', 'Enfocado en el crecimiento y el bienestar': 'Bienestar' };
  return [copy.value.value1, copy.value.value2, copy.value.value3].filter(Boolean).map(value => shortLabels[value] || value);
});
const choiceLabels = computed(() => isSpanish.value ? {quick:'Opción breve',full:'Inscripción completa'} : {quick:serene.value?'Quick start':'Brief option',full:'Full enrollment'});
const choiceHelp = computed(() => isSpanish.value ? {
  quick:'Quieres compartir tus datos básicos y que nuestro equipo se comunique contigo. Puedes completar la inscripción después.',
  full:'Estás listo para proporcionar información detallada y completar los documentos de inscripción.'
} : {
  quick:'You want to share the basics and have our team follow up. You can complete enrollment later.',
  full:'You are ready to provide detailed information and complete your enrollment paperwork.'
});
const footerTrust = computed(() => {
  const es = isSpanish.value;
  const clinical = (props.serviceType || props.config?.activeService?.serviceType || 'counseling') === 'counseling';
  return [
    {icon:'shield',label:es?'Su información está segura':'Your Information Is Secure',detail:es?'Tomamos en serio su privacidad.':'We take your privacy seriously.'},
    ...(clinical ? [{icon:'lock',label:es?'Protegido por HIPAA':'HIPAA Protected',detail:es?'Su información de salud está protegida.':'Your health information is protected.'}] : []),
    {icon:'clock',label:es?'Solo toma unos minutos':'Only Takes a Few Minutes',detail:es?'Empiece a su propio ritmo.':'Get started at your own pace.'},
    {icon:'people',label:es?'Personas reales. Apoyo real.':'Real People. Real Support.',detail:es?'Un equipo que se preocupa por usted.':'A caring team is here to help.'}
  ];
});
function blockStyle(key) {
  const sizes = view.value.sizes; const position = view.value.positions[key] || { x: 0, y: 0 };
  const align = view.value.align[key] || 'left';
  const free = '(100cqw - 100%)';
  const minX = align === 'center' ? 'calc((100% - 100cqw) / 2)' : align === 'right' ? 'calc(100% - 100cqw)' : '0px';
  const maxX = align === 'center' ? `calc(${free} / 2)` : align === 'right' ? '0px' : `calc${free}`;
  const style = { textAlign: align, alignSelf: align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start', transform: `translate(clamp(${minX}, ${position.x}px, ${maxX}), max(calc(-1 * var(--ajl-padding) / 2), ${position.y}px))` };
  if (['tagline', 'script', 'values'].includes(key)) style.fontSize = `${sizes[key]}rem`;
  const element = elementFor(key);
  if (element?.type === 'image') style.width = `${sizes[element.size]}px`;
  if (key === 'logo') style.width = `${sizes.logoWidth}px`;
  if (key === 'help' && sizes.helpWidth) style.width = `${sizes.helpWidth}px`;
  if (key === 'cards') { style.width = `${sizes.cardsWidth}px`; style.alignSelf = view.value.align.cards === 'center' ? 'center' : view.value.align.cards === 'right' ? 'flex-end' : 'flex-start'; }
  return style;
}
function elementAttrs(key) { return { 'data-design-element': key, ...(props.designMode ? { tabindex: 0, 'aria-label': elementFor(key)?.label, class: props.selectedElement === key ? 'ajl-block--selected' : undefined } : {}) }; }
function selectFromCanvas(event) {
  if (!props.designMode) return;
  const element = event.target.closest('[data-design-element]');
  if (element) { event.preventDefault(); event.stopPropagation(); emit('select-element', element.dataset.designElement); }
}
function selectWithKeyboard(event) { if (props.designMode && ['Enter', ' '].includes(event.key)) selectFromCanvas(event); }
function continueAction(event, pathway) { if (!props.designMode) emit(event, pathway); }
function resize() { viewportWidth.value = window.innerWidth; }
onMounted(() => window.addEventListener('resize', resize));
onBeforeUnmount(() => window.removeEventListener('resize', resize));
async function closeDesigner() { designerOpen.value = false; await nextTick(); editButton.value?.focus(); }
function onSaved(data) {
  if (props.config) {
    if (data.copy) props.config.copy = data.copy;
    if (data.branding) props.config.branding = data.branding;
    if (data.supportContact) props.config.supportContact = data.supportContact;
    writeJoinLandingCache(props.agencySlug, props.serviceType || props.config.activeService?.serviceType || 'default', props.config);
  }
  emit('tenant-updated', data); savedNotice.value = 'Page saved.';
}
</script>
<style scoped>
.ajl-back{font-size:14px;color:#12473f;font-weight:700;text-decoration:underline;align-self:flex-start;margin-bottom:12px}

.ajl { width:100%; max-width:none; min-width:0; align-self:stretch; box-sizing:border-box; min-height: 100vh; display: grid; grid-template-columns: clamp(230px, 24vw, 320px) minmax(0, 1fr); grid-template-rows: 1fr auto auto; position: relative; color: #16324a; font-family: var(--ajl-body-font), sans-serif; overflow-x: clip; }
.ajl *, .ajl *::before, .ajl *::after { box-sizing: border-box; }
.ajl-bg { position: absolute; inset: 0; background-size: cover; background-repeat: no-repeat; background-color: #e9f2ef; z-index: 0; }
.ajl-bg::after { content: ''; position: absolute; inset: 0; background: #fff; opacity: var(--ajl-background-wash); }
.ajl-sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.ajl-rail, .ajl-main, .ajl-footer { position: relative; z-index: 1; min-width: 0; }
.ajl-rail { background:color-mix(in srgb,var(--ajl-brand) 14%,#fff);border-inline-start:8px solid var(--ajl-brand); backdrop-filter:blur(12px); -webkit-backdrop-filter:blur(12px); container-type: inline-size; grid-column: 1; grid-row: 1; padding: var(--ajl-padding); display: flex; flex-direction: column; gap: 14px; }
.ajl-main { isolation:isolate; container-type: inline-size; grid-column: 2; grid-row: 1; padding: var(--ajl-padding); display: flex; flex-direction: column; gap: var(--ajl-gap); }
.ajl-main::before { content:''; position:absolute; inset:0; z-index:-1; pointer-events:none; background:rgba(249,251,248,.88); backdrop-filter:blur(8px); -webkit-backdrop-filter:blur(8px); mask-image:linear-gradient(#000 0,#000 220px,transparent 480px); -webkit-mask-image:linear-gradient(#000 0,#000 220px,transparent 480px); }
.ajl-block { position: relative; max-width: 100%; min-width: 0; }
.ajl-block--help { margin-top: auto; }
.ajl-logo { display: block; width: 100%; height: auto; object-fit: contain; }
.ajl-logo-fallback { display: grid; place-items: center; width: 60px; height: 60px; background: #d9e9e5; border-radius: 50%; font-size: 30px; }
.ajl-tagline { margin: 0; font: inherit; font-weight: 700; letter-spacing: .1em; color: #173044; }
.ajl-script { margin: 0; font-family: var(--ajl-script-font); font-size: inherit; line-height: 1.15; }
.ajl-values { list-style: none; padding: 0; margin: 0; display: grid; gap: 10px; font-size: inherit; }
.ajl-values li { display: flex; gap: 10px; align-items: start; }
.ajl-help { border: 1px solid #16324a25; background: #ffffffea; border-radius: 16px; padding: 18px; box-shadow: 0 8px 24px #152d4210; }
.ajl-help h2 { margin: 0 0 6px; font-size: 1.1rem; color: inherit; }
.ajl-help p { margin: 0 0 10px; font-size: .95rem; }
.ajl-help-line { display: block; color: #16324a; margin: 6px 0; font-size: .95rem; overflow-wrap: anywhere; }
.ajl-help-btn, .ajl-edit-btn { border: 0; border-radius: 8px; min-height: 44px; padding: 10px 16px; background: var(--ajl-secondary-color); color: white; cursor: pointer; font-weight: 700; }
.ajl-help-btn { width: 100%; margin-top: 10px; }
.ajl-editbar { display: flex; gap: 14px; align-items: center; }
.ajl-welcome { font-family: var(--ajl-welcome-font); font-size: var(--ajl-welcome-size); line-height: 1.1; margin: 0; color: var(--ajl-heading-color); font-weight: 400; }
.ajl-glad { font-size: var(--ajl-glad-size); margin: 0; font-weight: 700; color: #16324a; }
.ajl-lead { font-size: var(--ajl-lead-size); line-height: 1.6; margin: 0; max-width: 740px; color: #243b36; }
.ajl-cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; }
.ajl-card { min-width: 0; display: flex; flex-direction: column; border: 1px solid #16324a22; border-radius: 18px; padding: 26px; --card-padding:26px; background: var(--ajl-surface-color); box-shadow: 0 12px 32px #10231f12; }
.ajl-card-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 16px; }
.ajl-card-icon { font-size: 25px; color: #28644b; background: #e5f2e9; width: 46px; height: 46px; display: grid; place-items: center; border-radius: 12px; }
.ajl-card-band { margin:calc(-1 * var(--card-padding)) calc(-1 * var(--card-padding)) 22px; padding:16px var(--card-padding); border-radius:17px 17px 0 0; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; background:#176446; color:#fff; text-transform:uppercase; letter-spacing:.06em; font-size:.9rem; }
.ajl-card--full .ajl-card-band { background:#184e8d; }
.ajl-card-time { display:inline-flex; align-items:center; gap:8px; color:inherit; font-size:.85rem; white-space:nowrap; }
.ajl-card-fit { padding:16px; border-radius:12px; margin:0 0 18px; background:#eaf5ee; color:#17483d; line-height:1.5; }
.ajl-card-fit p { margin:5px 0 0; font-size:.9rem; }
.ajl-card--full .ajl-card-fit { background:#edf4fd; color:#184e8d; }
.ajl-card--full .ajl-card-icon { background:#edf4fd; color:#184e8d; }
.ajl-footer > span { display:inline-flex; align-items:center; gap:10px; }
.ajl-card h2 { font-family: var(--ajl-card-font); font-size: var(--ajl-card-size); line-height: 1.25; margin: 0 0 10px; color: #17483d; }
.ajl-card--full h2 { color: #1d4d8c; }
.ajl-card-tag { margin: 0 0 12px; font-weight: 700; }
.ajl-card-desc { margin: 0; line-height: 1.5; color: #49605f; }
.ajl-card ul { padding-left: 20px; line-height: 1.65; margin: 18px 0 24px; }
.ajl-cta { margin-top: auto; border: 0; border-radius: 8px; padding: 13px 18px; min-height: 48px; background: var(--ajl-primary-color); color: white; font: inherit; font-weight: 700; cursor: pointer; }
.ajl-card--full .ajl-cta { background: var(--ajl-secondary-color); }
.ajl-cta:disabled { background: #526574; cursor: default; }
.ajl-card-foot { margin: 12px 0 0; font-size: .85rem; color: #49605f; line-height: 1.4; }
.ajl-footer { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 16px 32px; justify-content: center; padding: 20px; background: color-mix(in srgb,var(--ajl-brand) 35%,#102738); color: white; font-size: .85rem; }
.ajl--footer-dark .ajl-footer { background: color-mix(in srgb,var(--ajl-brand) 35%,#102738); color: white; }
.ajl--footer-white .ajl-footer { background: white; color: #173044; }
.ajl--footer-clear .ajl-footer { background: transparent; color: #173044; }
.ajl--footer-frost .ajl-footer { backdrop-filter: blur(10px); }
.ajl p, .ajl h1, .ajl h2, .ajl li, .ajl button { overflow-wrap: anywhere; }
.ajl :is(button, a, [tabindex]):focus-visible { outline: 3px solid #2867d7; outline-offset: 4px; }
.ajl--design [data-design-element] { cursor: pointer; min-height: 24px; }
.ajl--design [data-design-element]:hover { outline: 1px dashed #2867d7; outline-offset: 3px; }
.ajl--design .ajl-block--selected { outline: 3px solid #2867d7; outline-offset: 4px; }
@media (max-width: 1100px) { .ajl-cards { grid-template-columns: 1fr; } }
@media (max-width: 860px) {
  .ajl { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto auto; }
  .ajl-main { container-type: inline-size; grid-column: 1; grid-row: 1; }
  .ajl-rail { container-type: inline-size; grid-column: 1; grid-row: 2; }
  .ajl--rail-first .ajl-rail { grid-row: 1; }
  .ajl--rail-first .ajl-main { grid-row: 2; }
  .ajl-block--help { margin-top: 10px; }
  .ajl-card { padding: 22px; --card-padding:22px; }
}
</style>
<style scoped src="./sereneJoinWelcome.css"></style>
