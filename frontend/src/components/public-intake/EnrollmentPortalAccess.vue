<template>
  <section class="enrollment-portal" aria-labelledby="enrollment-portal-title">
    <h3 id="enrollment-portal-title">{{ optional ? (es ? 'Acceso opcional al portal' : 'Optional portal setup') : (es ? 'Su portal' : 'Your portal') }}</h3>
    <p v-if="optional">{{ es ? 'Su inscripción está completa. Si desea usar el portal, solicite un enlace seguro para crear su contraseña. Puede hacerlo ahora o esperar una invitación de su equipo. No es necesario para recibir servicios.' : 'Your enrollment is complete. If you would like to use the portal, request a secure link to create your password. You can do this now or wait for an invitation from your care team. Portal setup is not required to receive services.' }}</p>
    <p v-else>{{ es ? 'Si ya tiene una cuenta, inicie sesión. Si necesita una contraseña, solicite un enlace seguro.' : 'Sign in if you already have an account. If you need a password, request a secure setup link.' }}</p>
    <p v-if="details?.username || accountEmail"><strong>{{ es ? 'Correo de la cuenta:' : 'Account email:' }}</strong> {{ details?.username || accountEmail }}</p>
    <div class="portal-actions" v-if="optional || details || agency?.slug">
      <a v-if="loginUrl" class="btn btn-primary" :href="loginUrl">{{ es ? 'Abrir mi portal' : 'Open my portal' }} →</a>
      <button class="btn btn-secondary" type="button" :disabled="sending || loading || cooldown || !submissionId || !sessionToken" @click="load(true)">{{ sending ? (es ? 'Enviando…' : 'Sending…') : (es ? 'Enviarme un enlace para crear contraseña' : 'Email me a password setup link') }}</button>
    </div>
    <p v-if="!setupRequested && !sending">{{ es ? '¿Necesita una contraseña? Use el botón de arriba para solicitar un correo de acceso. Su inscripción ya está guardada.' : 'Need a password? Use the button above to request a setup email. Your enrollment is already saved.' }}</p>
    <p v-if="loading">{{ es ? 'Preparando el acceso…' : 'Preparing portal access…' }}</p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="error" role="alert">{{ error }} <button type="button" @click="load(setupRequested)">{{ es ? 'Volver a intentar' : 'Try again' }}</button></p>
    <small>{{ es ? 'Después de solicitar el enlace, revise su bandeja de entrada y correo no deseado. Puede solicitar otro desde el inicio de sesión.' : 'After requesting a link, check your inbox and spam folder. You can request another from the portal sign-in page.' }}</small>
  </section>
</template>
<script setup>
import { computed, watch, onBeforeUnmount, ref } from 'vue';
import api from '../../services/api';
import { buildPublicPortalLoginUrl } from '../../utils/publicPortalUrl.js';
const props = defineProps({ publicKey: String, submissionId: [String, Number], sessionToken: String, language: String, optional: Boolean, agency: Object, accountEmail: String });
const loginUrl = computed(() => details.value?.portalLoginUrl || (props.agency?.slug ? buildPublicPortalLoginUrl(props.agency) : ''));
const es = computed(() => props.language === 'es');
const details = ref(null), error = ref(''), notice = ref(''), loading = ref(false), sending = ref(false), cooldown = ref(false), setupRequested = ref(false);
let timer, controller, generation = 0;
async function load(sendSetupEmail = false) {
  if (sending.value || loading.value || !props.submissionId || !props.sessionToken) return;
  if (sendSetupEmail) setupRequested.value = true;
  const request = ++generation;
  controller = new AbortController();
  error.value = ''; sending.value = sendSetupEmail; loading.value = !sendSetupEmail;
  try {
    const { data } = await api.post(`/public-intake/${encodeURIComponent(props.publicKey)}/${props.submissionId}/portal-credentials`, { sessionToken: props.sessionToken, sendSetupEmail }, { skipGlobalLoading: true, timeout: 12000, signal: controller.signal });
    if (request !== generation) return;
    details.value = data;
    if (sendSetupEmail) {
      const sent = data.deliveryStatus === 'sent';
      notice.value = sent ? (es.value ? 'Enlace enviado. Revise su correo para crear la contraseña.' : 'Setup link sent. Check your email to choose your password.') : (es.value ? 'No pudimos confirmar el envío. Use la recuperación de contraseña en el portal o contacte a su agencia.' : 'We could not confirm delivery. Use password recovery on the portal sign-in page or contact your agency.');
      cooldown.value = true; timer = setTimeout(() => { cooldown.value = false; }, 60000);
    }
  } catch (e) {
    if (request !== generation) return;
    error.value = es.value ? 'No pudimos preparar el acceso al portal. Contacte a su agencia si el problema continúa.' : 'We could not prepare portal access. Contact your agency if this continues.';
  } finally { if (request === generation) { loading.value = false; sending.value = false; } }
}
watch(() => [props.publicKey, props.submissionId, props.sessionToken, props.optional, props.agency?.slug], () => {
  generation++; controller?.abort(); clearTimeout(timer);
  details.value = null; setupRequested.value = false; notice.value = ''; error.value = ''; loading.value = false; sending.value = false; cooldown.value = false;
  if (!props.optional && !props.agency?.slug) void load(false);
}, { immediate: true });
onBeforeUnmount(() => { generation++; controller?.abort(); clearTimeout(timer); });
</script>
<style scoped>
.enrollment-portal{padding:22px;border:1px solid #cbded5;border-radius:14px;background:#f5faf7;text-align:left;margin:20px 0;color:#203e34}.enrollment-portal h3{margin:0 0 10px}.enrollment-portal p{line-height:1.5;overflow-wrap:anywhere}.portal-actions{display:flex;gap:12px;flex-wrap:wrap;margin:16px 0}.portal-actions .btn{white-space:normal;display:inline-flex;align-items:center;justify-content:center;padding:11px 16px;border:1px solid #245b49;border-radius:8px;font:inherit;font-weight:600;text-decoration:none;cursor:pointer;background:#245b49;color:#fff}.portal-actions .btn-secondary{background:#fff;color:#245b49}.portal-actions .btn:disabled{opacity:.55;cursor:wait}.portal-actions .btn:focus-visible{outline:3px solid #93bbde;outline-offset:3px}.enrollment-portal small{display:block;line-height:1.5}
</style>
