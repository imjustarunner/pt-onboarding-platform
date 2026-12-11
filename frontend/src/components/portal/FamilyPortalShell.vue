<template>
  <div class="family-portal" :class="{'family-mobile':familyNavigation}" :style="theme">
    <a class="portal-skip" :href="`#${idPrefix}-content`">{{ ft("Skip to content") }}</a>
    <header ref="stickyHeader" class="portal-sticky-header">
      <div class="portal-brand-row">
        <button v-if="!familyNavigation || !isPhone" ref="menuTrigger" class="portal-menu" type="button" :aria-expanded="menuOpen" :aria-controls="`${idPrefix}-nav`" @click="menuOpen = !menuOpen"><span aria-hidden="true">☰</span><span>{{ menuOpen ? ft('Close') : ft('Menu') }}</span></button>
        <div class="portal-brand" :class="{ 'portal-brand--symbol': logoIsSymbol }">
          <img v-if="logoUrl && !logoFailed" :src="logoUrl" :alt="logoIsSymbol ? '' : `${brandName} logo`" @error="logoFailed = true" />
          <div><strong>{{ brandName || ft('Your portal') }}</strong><small v-if="brandSubtitle">{{ brandSubtitle }}</small></div>
        </div>
        <slot name="header-tools" />
        <span v-if="testEnvironment" class="portal-test-badge" role="status">{{ ft("QA test environment") }}</span>
        <div v-if="agencyName" class="portal-agency-mark"><img v-if="agencyLogo" :src="agencyLogo" alt=""/><span>{{ agencyName }}</span></div>
      </div>
    </header>
    <div class="portal-context"><slot name="context" /></div>
    <Teleport to="body" :disabled="!isPhone">
    <button v-if="menuOpen" class="portal-menu-backdrop" aria-label="Close menu" @click="menuOpen=false" />
    <aside v-if="!isPhone || menuOpen" ref="menuPanel" :style="theme" :role="isPhone ? 'dialog' : undefined" :aria-modal="isPhone ? true : undefined" :aria-label="isPhone ? ft('Your portal') : undefined" class="portal-sidebar" @keydown="menuKey" :class="{ 'portal-sidebar--open': menuOpen }">
      <button v-if="isPhone" class="portal-drawer-close" type="button" @click="menuOpen=false">{{ ft('Close menu') }}</button>
      <div :id="`${idPrefix}-nav`" class="portal-nav-wrap" :class="{ expanded: menuOpen }" @keydown.esc="menuOpen = false">
        <nav :aria-label="ft('Your portal')">
          <template v-for="(item,index) in primaryNavigation" :key="item.key"><h2 v-if="item.group && item.group !== primaryNavigation[index-1]?.group" class="portal-nav-group">{{ item.group }}</h2>
          <button type="button" :class="{ selected: active === item.key }" :aria-current="active === item.key ? 'page' : undefined" @click="navigate(item.key)">
            <PortalIcon :name="item.icon || item.key" /><span>{{ item.label }}</span><span v-if="item.count > 0" class="portal-count">{{ item.count }}</span>
          </button></template>
          <details v-if="secondaryNavigation.length" class="portal-more-navigation"><summary>{{ ft('More options') }}</summary><button v-for="item in secondaryNavigation" :key="item.key" type="button" @click="navigate(item.key)"><PortalIcon :name="item.icon || item.key"/><span>{{ item.label }}</span></button></details>
        </nav>
        <div class="portal-support">
          <div class="portal-support-art" aria-hidden="true"><PortalIcon name="support" /></div>
          <h2>{{ ft("We’re here for you.") }}</h2><p>{{ ft(learning ? "Questions about tutoring, learning, or your account? Your team can help." : "Questions about your care, services, or account? Your team can help.") }}</p>
          <button type="button" @click="navigate(supportKey)">{{ ft("Contact your team") }} <PortalIcon name="arrow" /></button>
        </div>
      </div>
    </aside>
    </Teleport>
    <component :is="embedded ? 'section' : 'main'" :id="`${idPrefix}-content`" class="portal-main" tabindex="-1" :aria-labelledby="`${idPrefix}-title`">
      <header class="portal-topbar">
        <div><p v-if="eyebrow" class="portal-eyebrow">{{ eyebrow }}</p><h1 :id="`${idPrefix}-title`">{{ title }}</h1><p v-if="subtitle" class="portal-subtitle">{{ subtitle }}</p></div>
        <button v-if="userName" class="portal-user" type="button" @click="navigate(accountKey)"><span class="portal-avatar">{{ initials(userName) }}</span><span>{{ userName }}</span><span aria-hidden="true">⌄</span></button>
      </header>
      <slot name="toolbar" />
      <slot />
      <slot name="footer" />
    </component>
    <nav v-if="familyNavigation && isPhone" class="family-bottom-nav" :aria-label="ft('Family navigation')">
      <button v-for="tab in phoneTabs" :key="tab.key" type="button" :aria-current="active === tab.key ? 'page' : undefined" @click="navigate(tab.key)">
        <PortalIcon :name="tab.icon" />{{ ft(tab.label) }}
      </button>
      <button ref="moreTrigger" type="button" :aria-expanded="menuOpen" :aria-controls="`${idPrefix}-nav`" @click="menuOpen=true">
        <PortalIcon name="more" />{{ ft('More') }}
      </button>
    </nav>
  </div>
</template>
<script setup>
import { useFamilyLocale } from '../../composables/useFamilyLocale';
const { ft, locale: familyLocale } = useFamilyLocale();
import { computed, inject, ref, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import PortalIcon from './PortalIcon.vue';
import { portalTheme } from '../../utils/familyPortalTheme';
const props = defineProps({ embedded: Boolean, idPrefix: {type:String, default:'family-portal'}, agencyName: String, agencyLogo: String, brandName: String, brandSubtitle: String, logoUrl: String, logoIsSymbol: Boolean, learning: Boolean, testEnvironment: Boolean, primaryColor: String, title: String, subtitle: String, eyebrow: String, userName: String, familyNavigation: Boolean, navigation: { type: Array, default: () => [] }, active: String, supportKey: { type: String, default: 'messages' }, accountKey: { type: String, default: 'account' } });
const moreTrigger = ref(null);
const phoneTabs = computed(() => [
  {key:'family',label:'Home',icon:'dashboard'},
  {key:'appointments',label:'Visits',icon:'sessions'},
  {key:'family_messages',label:'Messages',icon:'messages'}
].filter(tab => props.navigation.some(item => item.key === tab.key)));
const emit = defineEmits(['navigate']);
const menuOpen = ref(false), logoFailed = ref(false),isPhone=ref(typeof window!=='undefined' && window.innerWidth<=760),menuTrigger=ref(null),menuPanel=ref(null);
const contentLocked = inject('familyPortalContentLocked', ref(false));
watch(contentLocked, locked => { if (locked) menuOpen.value = false; }, {flush:'sync'});
let previousOverflow=null;
function resizePortal(){isPhone.value=window.innerWidth<=760;if(!isPhone.value)menuOpen.value=false;}
function unlockBody(){if(previousOverflow!==null){document.body.style.overflow=previousOverflow;previousOverflow=null;}}
function menuKey(event){if(!isPhone.value)return;if(event.key==='Escape'){event.preventDefault();menuOpen.value=false;return;}if(event.key!=='Tab')return;const nodes=[...menuPanel.value.querySelectorAll('button:not([disabled]),a[href],input,select,summary,[tabindex="0"]')].filter(node=>{const closed=node.closest('details:not([open])');if(closed&&node!==closed.querySelector('summary'))return false;for(let parent=node;parent&&parent!==menuPanel.value;parent=parent.parentElement){if(parent.hidden||getComputedStyle(parent).display==='none')return false;}return true;});const first=nodes[0],last=nodes.at(-1);if(event.shiftKey && document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey && document.activeElement===last){event.preventDefault();first?.focus();}}
watch([menuOpen,isPhone],async([open,phone],[wasOpen,wasPhone])=>{if(open&&phone){if(previousOverflow===null)previousOverflow=document.body.style.overflow;document.body.style.overflow='hidden';await nextTick();menuPanel.value?.querySelector('button')?.focus();}else{unlockBody();if(wasOpen&&wasPhone&&!contentLocked.value){await nextTick();(moreTrigger.value || menuTrigger.value)?.focus({preventScroll:true});}}});
onMounted(()=>window.addEventListener('resize',resizePortal));onBeforeUnmount(()=>{window.removeEventListener('resize',resizePortal);unlockBody();});
const headerHeight=ref(150),stickyHeader=ref(null);let headerObserver;
const theme = computed(() => ({...portalTheme(props.primaryColor),'--family-header-height':`${headerHeight.value}px`}));
onMounted(()=>{if(typeof ResizeObserver==='undefined')return;headerObserver=new ResizeObserver(()=>{headerHeight.value=stickyHeader.value?.offsetHeight||150});if(stickyHeader.value)headerObserver.observe(stickyHeader.value);});onBeforeUnmount(()=>headerObserver?.disconnect());
const initials = name => name.trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase();
const primaryNavigation=computed(()=>props.navigation.filter(item=>!item.secondary||item.key===props.active));
const secondaryNavigation=computed(()=>props.navigation.filter(item=>item.secondary&&item.key!==props.active));
function navigate(key) { menuOpen.value = false; emit('navigate', key); }
watch(() => props.logoUrl, () => { logoFailed.value = false; });
</script>
<style scoped>
.portal-more-navigation{margin:8px 0}.portal-more-navigation summary{padding:12px 14px;cursor:pointer;color:#2e4261;font-weight:600}.portal-test-badge{margin-left:auto;padding:5px 9px;border:1px solid #bfd1e3;border-radius:6px;background:#f2f7fc;color:#35516c;font-size:12px}.portal-menu-backdrop{display:none}.portal-nav-group{font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:#5c6f85;margin:20px 12px 4px;line-height:1.5}@media(max-width:760px){.portal-menu-backdrop{display:block;position:fixed;inset:var(--family-header-height) 0 0;border:0;background:#142e4c50;z-index:109;width:100%;height:auto;cursor:pointer}}

.portal-sticky-header{grid-column:1/-1;position:sticky;top:0;z-index:110;background:white;border-bottom:1px solid #dce5ef;padding:12px 22px;box-shadow:0 3px 15px #18345208}.portal-brand-row{display:flex;align-items:center;gap:16px;min-width:0}.portal-brand-row .portal-brand{display:flex;align-items:center;gap:10px;min-width:0;padding:0}.portal-brand-row .portal-brand img{width:38px;height:38px;object-fit:contain;margin:0}.portal-brand-row .portal-brand strong{display:block;font-size:19px;line-height:1.2;color:#173451}.portal-brand small{display:block;color:#526784;font-size:12px}.portal-agency-mark{margin-left:auto;display:flex;align-items:center;gap:8px;color:#29415d;font-size:13px;font-weight:600}.portal-agency-mark img{width:42px;height:38px;object-fit:contain}

.family-portal{display:grid;grid-template-columns:244px minmax(0,1fr);grid-template-rows:auto auto 1fr;min-height:100vh;background:var(--portal-bg);color:#172746;font-family:var(--font-family,Inter,'Segoe UI',sans-serif);font-size:14px;line-height:1.55;--primary:var(--portal-accent);--primary-color:var(--portal-accent);--primary-hover:var(--portal-accent);--text-primary:#172746;--text-secondary:#52627b;--border:#dfe7f1;--bg:#fff;--bg-muted:var(--portal-tint)}
.family-portal *{box-sizing:border-box}.portal-sidebar{background:#fff;border-right:1px solid #e2eaf3;padding:28px 18px;position:sticky;top:var(--family-header-height);height:calc(100vh - var(--family-header-height));overflow-y:auto}.portal-brand img{display:block;width:100%;max-height:82px;object-fit:contain;object-position:left center}.portal-brand-name{font-size:25px;font-weight:750;line-height:1.15;letter-spacing:-.7px;color:#152947;overflow-wrap:anywhere}.portal-brand p{font-size:12px;color:#596b85;margin:10px 0 0}.portal-nav-wrap nav{display:grid;gap:5px;margin-top:34px}.portal-nav-wrap nav button{display:flex;align-items:center;gap:14px;width:100%;padding:12px 14px;color:#2e4261;text-align:left;background:transparent;border:0;border-radius:9px;font:inherit;cursor:pointer}.portal-nav-wrap nav button:hover{background:var(--portal-tint)}.portal-nav-wrap nav button.selected{background:var(--portal-tint);color:var(--portal-accent);font-weight:650}.portal-nav-wrap svg{width:22px;height:22px;flex-shrink:0}.portal-count{margin-left:auto;background:var(--portal-accent);color:var(--portal-on-accent);border-radius:20px;padding:1px 7px;font-size:12px}.portal-support{margin-top:38px;background:linear-gradient(145deg,var(--portal-tint),#f8fafc);border-radius:15px;padding:20px}.portal-support-art{height:65px;display:flex;align-items:center;color:var(--portal-accent)}.portal-support-art svg{width:46px;height:46px}.portal-support h2{font-size:18px;line-height:1.35;margin:8px 0}.portal-support p{font-size:13px;color:#52627b;margin:0 0 18px}.portal-support button{border:0;border-radius:8px;padding:11px 12px;background:var(--portal-accent);color:var(--portal-on-accent);font:inherit;display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;cursor:pointer}.portal-main{scroll-margin-top:calc(var(--family-header-height) + 16px);min-width:0;width:100%;max-width:1630px;margin:0 auto;padding:28px 28px 48px;outline:none}.portal-topbar{display:flex;align-items:flex-start;justify-content:space-between;gap:24px;margin-bottom:25px}.portal-topbar h1{font-size:clamp(25px,2.35vw,36px);line-height:1.22;letter-spacing:-1px;margin:0;font-weight:720;color:#132546}.portal-subtitle{margin:7px 0 0;color:#596d8e;font-size:16px}.portal-eyebrow{margin:0 0 6px;text-transform:uppercase;letter-spacing:1.8px;font-size:10px;font-weight:700;color:var(--portal-accent)}.portal-user{display:flex;align-items:center;gap:12px;flex-shrink:0;border:0;background:transparent;font:inherit;color:#233855;padding:0;cursor:pointer}.portal-avatar{display:grid;place-items:center;width:43px;height:43px;border-radius:50%;background:var(--portal-tint);color:var(--portal-accent);font-weight:700}.portal-menu{display:none}.portal-skip{position:fixed;top:-60px;left:16px;z-index:500;background:#fff;padding:12px;color:var(--portal-accent)}.portal-skip:focus{top:10px}.family-portal :deep(button:focus-visible),.family-portal :deep(a:focus-visible),.family-portal :deep(input:focus-visible),.family-portal :deep(select:focus-visible){outline:3px solid var(--portal-accent);outline-offset:3px}.family-portal :deep(button){touch-action:manipulation}.family-portal :deep(a){color:var(--portal-accent)}
.portal-brand--symbol img{width:56px;height:56px;margin-bottom:10px}
@media(min-width:1650px){.family-portal{grid-template-columns:270px minmax(0,1fr)}}
@media(max-width:1080px){.family-portal{grid-template-columns:205px minmax(0,1fr)}.portal-sidebar{padding:24px 12px}.portal-main{padding:24px 20px}.portal-user>span:not(.portal-avatar){display:none}.portal-support{padding:16px}}
@media(max-width:760px){.family-portal{display:block}.portal-sticky-header{padding:12px 14px}.portal-brand-row{gap:10px}.portal-brand-row .portal-menu{display:flex;align-items:center;gap:6px;position:static;background:white;border:1px solid #c7d6e6;border-radius:8px;padding:10px;color:#173451;font:600 13px system-ui;flex-shrink:0}.portal-brand-row .portal-brand strong{font-size:16px}.portal-brand-row .portal-brand img{width:30px;height:30px}.portal-agency-mark span{display:none}.portal-agency-mark img{width:38px}.portal-sidebar{display:none;position:fixed;inset:var(--family-header-height) auto 0 0;height:auto;width:min(310px,88vw);padding:16px;background:white;z-index:111;box-shadow:10px 8px 40px #19334a30;overflow:auto}.portal-sidebar--open{display:block}.portal-nav-wrap{display:block}.portal-nav-wrap nav{margin-top:0;grid-template-columns:1fr}.portal-nav-wrap nav button{padding:13px 10px;font-size:14px;gap:10px}.portal-support{display:none}.portal-main{padding:20px 16px}.portal-topbar{gap:12px;margin-bottom:18px}.portal-topbar h1{font-size:24px}.portal-subtitle{font-size:14px}.portal-avatar{width:36px;height:36px}.portal-user{padding-top:3px}}
@media(prefers-reduced-motion:reduce){.family-portal :deep(*){scroll-behavior:auto!important;transition:none!important}}
</style>

<style scoped>
.portal-context{grid-column:1/-1;padding:10px 22px 14px;min-width:0;max-width:100%;box-sizing:border-box;border-bottom:1px solid #e3eaf3;background:white}
@media(max-width:760px){.family-portal{width:100%;max-width:100%;box-sizing:border-box}.portal-sticky-header{box-sizing:border-box;width:100%}.portal-context{padding:8px 14px 12px}.portal-sidebar{inset:0 auto 0 0!important;height:100dvh;max-height:100dvh;width:min(340px,92vw);box-sizing:border-box;z-index:3001;padding:calc(14px + env(safe-area-inset-top,0px)) 14px calc(20px + env(safe-area-inset-bottom,0px));overscroll-behavior:contain}.portal-menu-backdrop{inset:0!important;z-index:3000;height:100dvh}.portal-drawer-close{display:block;margin:0 0 16px auto;padding:10px 14px;border:1px solid #c7d6e6;border-radius:9px;background:#fff;color:#173451;font:600 16px system-ui;min-height:44px}.portal-main{box-sizing:border-box}.portal-brand{flex:1;min-width:0}.portal-brand small{font-size:11px}.portal-topbar h1{overflow-wrap:anywhere}}
</style>

<style scoped>
.family-bottom-nav{position:fixed;bottom:0;inset-inline:0;display:flex;z-index:100;background:#fff;border-top:1px solid #d5e0ec;padding:3px 6px calc(3px + env(safe-area-inset-bottom,0px))}
.family-bottom-nav button{flex:1;display:grid;justify-items:center;align-content:center;gap:2px;min-height:52px;border:0;border-radius:7px;background:transparent;color:#40546b;font:600 13px system-ui}
.family-bottom-nav button[aria-current=page]{color:var(--portal-accent);background:var(--portal-tint)}
.family-bottom-nav svg{width:21px;height:21px}
@media(max-width:760px){
  .family-mobile{padding-bottom:calc(64px + env(safe-area-inset-bottom,0px))}
  .family-mobile .portal-main{padding:12px 14px 24px}
  .family-mobile .portal-sticky-header{padding:7px 14px}
  .family-mobile .portal-topbar{margin-bottom:10px}
  .family-mobile .portal-context{position:sticky;top:var(--family-header-height);z-index:105;padding:4px 14px 6px}
}
@media(max-height:520px){.family-mobile .portal-context{position:static}}
.portal-support{margin-top:16px;padding:10px}.portal-support-art,.portal-support h2,.portal-support p{display:none}.portal-support button{padding:10px 12px}.portal-nav-wrap nav button{padding-top:10px;padding-bottom:10px}
</style>
