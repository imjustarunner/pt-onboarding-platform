<script setup>
import { computed, ref, watch } from 'vue';
import {groupCommunicationAudit} from '../../utils/clientCommunicationPages.js';
import api from '../../services/api';
const props = defineProps({ clientId: { type: [Number, String], required: true }, guardian: Boolean, language:{type:String,default:'en'} });
const emit = defineEmits(['view-email']);
function emailCommId(item) {
  if (props.guardian || item?.channel !== 'email') return null;
  const m = String(item?.id || '').match(/^email-(\d+)$/);
  return m ? Number(m[1]) : null;
}
function openEmail(item) {
  const id = emailCommId(item);
  if (!id) return;
  emit('view-email', {
    id,
    channel: 'email',
    templateType: item.type,
    subject: kindLabel(item.type),
    recipientAddress: item.recipient || '',
    deliveryStatus: item.status || '',
    sentAt: item.occurredAt || null
  });
}
const es=computed(()=>props.language==='es');
const words=(en,spanish)=>es.value?spanish:en;
function timeLabel(value){const date=new Date(value);return Number.isNaN(date.getTime())?'':new Intl.DateTimeFormat(es.value?'es-US':'en-US',{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(date);}
function kindLabel(value){return ({appointment_scheduled:words('Appointment scheduled','Cita programada'),appointment_rescheduled:words('Appointment rescheduled','Cita reprogramada'),appointment_updated:words('Appointment details updated','Detalles de cita actualizados'),appointment_canceled:words('Appointment canceled','Cita cancelada'),appointment_missed:words('Missed appointment notice','Aviso de cita perdida'),appointment_schedule_updated:words('Appointment schedule updated','Calendario de citas actualizado'),session_change:words('Appointment notification','Notificación de cita'),internal_schedule_record:words('Internal scheduling record','Registro interno de programación'),guardian_enrollment_invitation:words('Guardian enrollment invitation','Invitación de inscripción del tutor'),guardian_enrollment_reminder:words('Guardian enrollment reminder','Recordatorio de inscripción del tutor')})[value]||String(value||words('Notification','Notificación')).replaceAll('_',' ');}
function statusLabel(item){const raw=typeof item==='string'?item:item?.status;const status=String(raw||'').toLowerCase();const occurred=new Date(item?.occurredAt||0).getTime();const stale=Number.isFinite(occurred)&&occurred>0&&Date.now()-occurred>15*60*1000;const value=(['delivered','sent'].includes(status)&&item&&typeof item==='object'&&!item.recipient)||((status==='pending'||status==='sending'||status==='queued')&&stale)?'unknown':status;return ({internal:words('Internal record only','Solo registro interno'),sent:words('Sent','Enviada'),delivered:words('Delivered','Entregada'),failed:words('Failed','Fallida'),pending:words('Pending','Pendiente'),sending:words('Sending','Enviando'),bounced:words('Bounced','Rechazada'),skipped:words('Not sent (skipped)','No enviada (omitida)'),suppressed:words('Not sent (stopped)','No enviada (detenida)'),superseded:words('Replaced by a later update','Reemplazada por una actualización posterior'),held:words('On hold','En espera'),review:words('Delivery needs review','La entrega necesita revisión'),flagged:words('Delivery needs review','La entrega necesita revisión'),unknown:words('Delivery not recorded','Entrega no registrada')})[value]||words('Delivery not recorded','Entrega no registrada');}
const notifications = ref([]);
const showInternal = ref(false);
const internalCount = computed(() => notifications.value.filter(item => item.type === 'internal_schedule_record').length);
const visibleNotifications = computed(() => {
 const sent=notifications.value.filter(item=>item.type!=='internal_schedule_record');
 if(props.guardian || !showInternal.value)return sent;
 const internal=groupCommunicationAudit(notifications.value.filter(item=>item.type==='internal_schedule_record').map(item=>({...item,sentAt:item.occurredAt,agencyId:item.organization})));
 return [...sent,...internal].sort((a,b)=>new Date(b.occurredAt || 0)-new Date(a.occurredAt || 0));
});
const channelLabel = channel => ({in_app:words('Portal','Portal'),sms:words('Text','Texto'),email:words('Email','Correo')})[channel] || channel;
const loading = ref(false);
const error = ref('');
const hasMore = ref(false);
let nextOffset = 0;
let request = 0;
async function load(more = false) {
  const current = ++request;
  if (!props.clientId) { notifications.value = [];hasMore.value=false;loading.value=false; return; }
  loading.value = true; error.value = '';
  try {
    const base = props.guardian ? '/guardian-portal/clients' : '/clients';
    const { data } = await api.get(`${base}/${props.clientId}/notification-history`, { params: { offset: more ? nextOffset : 0 }, skipGlobalLoading: true });
    if (current === request) { notifications.value = more ? [...notifications.value, ...(data.notifications || [])] : data.notifications || []; hasMore.value = !!data.hasMore; nextOffset = data.nextOffset || 0; }
  } catch { if (current === request) error.value = words('Communication history could not be loaded.','No se pudo cargar el historial de comunicaciones.'); }
  finally { if (current === request) loading.value = false; }
}
watch(() => props.clientId, () => { notifications.value = [];hasMore.value=false;nextOffset=0; load(); }, { immediate: true });
</script>
<template>
  <section class="shared-notifications">
    <header><h3>{{ words('Communication history','Historial de comunicaciones') }}</h3><button type="button" :disabled="loading" @click="load(false)">{{ words('Refresh','Actualizar') }}</button></header>
    <p>{{ words('Emails, texts, invitations, reminders and portal notifications recorded for this dependent. Guardians with account access can see delivery progress. Private message contents, enrollment answers and personal links remain private.','Correos, textos, invitaciones, recordatorios y notificaciones del portal registrados para este dependiente. Los tutores con acceso pueden ver el progreso de entrega. El contenido privado, las respuestas de inscripción y los enlaces personales siguen siendo privados.') }}</p>
    <p>{{ words('Sent means the message was sent by our delivery service; it does not confirm that someone read it. An entry without a recorded delivery result does not confirm a message was sent.','Enviada significa que nuestro servicio envió el mensaje; no confirma que alguien lo haya leído. Una entrada sin un resultado de entrega registrado no confirma que se haya enviado un mensaje.') }}</p>
    <details v-if="!guardian && internalCount"><summary>{{ internalCount }} internal scheduling records in this history page</summary><p>These are scheduling logs, not messages to the family. They do not confirm that someone changed an appointment or that a notification was sent.</p><label><input v-model="showInternal" type="checkbox" /> Show internal records</label></details>
    <p v-if="loading" role="status">{{ words('Loading communications…','Cargando comunicaciones…') }}</p><p v-else-if="error" role="alert">{{ error }}</p>
    <p v-else-if="!visibleNotifications.length">{{ hasMore ? words('No messages on this page. Load older communications below.','No hay mensajes en esta página. Cargue comunicaciones anteriores a continuación.') : words('No communications have been recorded for this dependent yet.','Aún no se han registrado comunicaciones para este dependiente.') }}</p>
    <ol v-else><li v-for="item in visibleNotifications" :key="item.id"><div><strong>{{item.type==='internal_schedule_record'?'Internal scheduling decision':kindLabel(item.type)}}<template v-if="item.recordCount"> · {{item.recordCount}} records</template></strong><span>{{ item.organization || words('Your organization','Su organización') }} · {{item.type==='internal_schedule_record'?'Audit':channelLabel(item.channel)}} · {{ statusLabel(item) }}</span></div><div><span>{{ item.recipient ? `${words('To','Para')} ${item.recipient}` : item.type === 'internal_schedule_record' ? words('No message recipient','Sin destinatario de mensaje') : words('Recipient not recorded','Destinatario no registrado') }}</span><time>{{ timeLabel(item.occurredAt) }}</time><span v-if="item.actorId">Recorded by staff #{{item.actorId}}</span><span v-if="item.reason">{{item.reason}}</span><span v-if="item.grouping==='recorded_minute'">Grouped by recorded minute; operation not identified.</span><button v-if="emailCommId(item)" type="button" class="view-email-btn" @click="openEmail(item)">{{ words('View email','Ver correo') }}</button></div></li></ol>
    <button v-if="hasMore" type="button" :disabled="loading" @click="load(true)">{{ words('Load older communications','Cargar comunicaciones anteriores') }}</button>
  </section>
</template>
<style scoped>
.shared-notifications { padding: 20px; margin: 20px 0; border: 1px solid var(--conversa-border, #dce5f0); border-radius: 12px; background: var(--conversa-surface, #fff); color: var(--conversa-ink, #172d50); }
header { display: flex; align-items: center; justify-content: space-between; gap: 12px; } h3 { margin: 0; font-size: 17px; } p { font-size: 13px; line-height: 1.6; color: var(--conversa-muted, #627087); }
button { padding: 7px 12px; border: 1px solid var(--conversa-border, #dce5f0); border-radius: 7px; background: transparent; color: inherit; cursor: pointer; } ol { list-style: none; padding: 0; max-height: 440px; overflow: auto; } li { display: flex; justify-content: space-between; gap: 20px; padding: 12px 0; border-top: 1px solid var(--conversa-border, #dce5f0); font-size: 12px; overflow-wrap: anywhere; } li strong { text-transform: capitalize; } li span, time { display: block; margin-top: 4px; color: var(--conversa-muted, #627087); }
@media(max-width:600px) { li { flex-direction: column; gap: 4px; } }
</style>
