<template>
  <section class="meeting-settings">
    <div class="settings-heading"><strong>Meeting options</strong><div class="settings-actions"><button type="button" class="btn btn-ghost btn-sm" :disabled="disabled || saving" @click="deselectAll">Deselect all</button><button v-if="canEdit" type="button" class="btn btn-ghost btn-sm" :disabled="disabled || saving" @click="editingDefaults = !editingDefaults">{{ editingDefaults ? 'Back to this meeting' : 'Edit meeting type defaults' }}</button></div></div>
    <p v-if="editingDefaults">Defaults for {{ types.find(t => t.key === type)?.label || type }}. These apply to newly scheduled meetings.</p>
    <template v-if="!editingDefaults">
      <p v-if="['cpa','mentorship'].includes(type)"><strong>{{type==='cpa'?'CPA Meeting · onboarding and staff support':'Mentorship Meeting · ongoing internship support'}}</strong><br>The leader uses their assigned {{type==='cpa'?'Admin Time':'Individual Meeting'}} rate. Eligible attendees use Support Activity; the existing unpaid-intern and salary rules apply.</p>
      <label>Meeting format<select :value="format" :disabled="disabled" @change="change('modality',$event.target.value);emit('format-change',$event.target.value)"><option value="VIRTUAL">Virtual</option><option value="IN_PERSON">In person</option></select></label>
      <label v-if="format==='IN_PERSON'">Where are you meeting?<input :value="current.locationText || ''" :disabled="disabled" maxlength="500" placeholder="Building, address, or meeting point" @input="change('locationText',$event.target.value)" /></label>
      <p v-if="format==='IN_PERSON'">A room reservation is optional and separate. The host confirms actual time and attendees after the meeting; transcription is optional.</p>
      <label>Message with invitation (optional)<textarea :value="current.invitationMessage || ''" :disabled="disabled" maxlength="5000" rows="3" placeholder="Add a welcome, what to bring, or how to prepare. This message goes with the invitation." @input="change('invitationMessage',$event.target.value)" /></label>
      <fieldset v-if="invitees.length && (current.invitationChannels || ['email']).includes('email')"><legend>Invitation email copies</legend><p>Invitations go to each selected person's work inbox. Choose an additional personal copy explicitly.</p><p v-if="!notifyParticipants">Invitation emails are off. These choices will not send email while invitations are off.</p>
        <label v-for="person in invitees" :key="person.id"><input type="checkbox" :checked="(current.personalEmailInviteeIds || []).includes(Number(person.id))" :disabled="disabled || !person.hasPersonalEmail" @change="togglePersonal(person.id,$event.target.checked)" />{{person.firstName}} {{person.lastName}} — Also invite their personal email also<span v-if="!person.hasPersonalEmail"> (no separate personal email on file)</span></label>
      </fieldset>
    </template>
    <MeetingNotificationRulesEditor v-if="!editingDefaults" :agency-id="agencyId" :model-value="current" :disabled="disabled" @update:modelValue="emit('update:modelValue',$event)" />
    <div class="settings-checks">
      <label v-for="(label, key) in labels" :key="key"><input type="checkbox" :checked="key === 'rsvpEnabled' ? current[key] !== false : current[key]" :disabled="disabled || (key === 'compensation' && (!canEdit || type === 'interview'))" @change="change(key, $event.target.checked)" /> {{ label }}</label>
    </div>
    <p v-if="type === 'interview'">Interview staff time uses recorded attendance and an assigned administrative or indirect-time rate. Salaried coverage and payroll review still apply.</p>
    <p>Google Meet phone instructions are included only when Google returns a number and PIN for this meeting. This option does not enable phone access in Google Workspace.</p>
    <fieldset v-if="(editingDefaults || notifyParticipants) && !Array.isArray(current.notificationRules)"><legend>Reminder emails</legend>
      <button type="button" class="btn btn-ghost btn-sm" :disabled="disabled || !current.reminders?.length" @click="change('reminders', [])">Turn off all reminder emails</button>
      <label v-for="option in reminderOptions" :key="option.key"><input type="checkbox" :checked="(current.reminders || []).includes(option.key)" :disabled="disabled" @change="toggleReminder(option.key, $event.target.checked)" /> {{ option.label }}</label>
      <div class="custom-reminder"><input v-model.number="customMinutes" type="number" min="1" max="10080" :disabled="disabled" aria-label="Custom reminder minutes before" placeholder="Minutes before" /><button type="button" class="btn btn-secondary btn-sm" :disabled="disabled" @click="addReminder">Add reminder</button></div>
    </fieldset>
    <button v-if="editingDefaults" type="button" class="btn btn-secondary btn-sm" :disabled="saving || disabled" @click="saveDefaults">{{ saving ? 'Saving…' : 'Save type defaults' }}</button>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </section>
</template>
<script setup>
import { computed, ref, watch } from 'vue';
import MeetingNotificationRulesEditor from './MeetingNotificationRulesEditor.vue';
import api from '../../services/api';
const props = defineProps({ agencyId: Number, type: { type: String, default:'general' }, modelValue: Object, disabled: Boolean, legacyReminders: Array, notifyParticipants: { type: Boolean, default: true },format:{type:String,default:'VIRTUAL'},invitees:{type:Array,default:()=>[]} });
const emit = defineEmits(['update:modelValue','format-change']);
const types = ref([]), canEdit = ref(false), editingDefaults = ref(false), defaultsDraft = ref({}), saving = ref(false), error = ref(''), customMinutes = ref(null);
const labels = { rsvpEnabled:'Allow participants to RSVP', dialIn:'Allow phone dial-in for app video', includeGoogleDialIn:'Include available Google Meet phone instructions in emails and reminders', agenda:'Agenda', goals:'Goals', actionItems:'Action items', attendance:'Track attendance', transcription:'Transcribe by default', screenShare:'Allow everyone to share their screen', compensation:'Attendance time claims for eligible participants' };
const fallback = () => ({agenda:props.type!=='interview',goals:props.type!=='interview',actionItems:props.type!=='interview',dialIn:false,attendance:true,transcription:props.type!=='training',screenShare:true,compensation:['interview','huddle','cpa','mentorship','admin','town_hall','evaluation','leadership_circle','supervisors_meeting'].includes(props.type),reminders:['business_days_3',1440,5]});
const current = computed(() => {
 const value = editingDefaults.value ? defaultsDraft.value : (props.modelValue || settingsForEvent());
 return props.type === 'interview' ? {...value,compensation:true} : value;
});
function settingsForEvent() {
 const settings = types.value.find(item => item.key === props.type)?.settings || fallback();
 return props.legacyReminders ? { ...settings, reminders: props.legacyReminders } : { ...settings };
}
const reminderOptions = computed(() => [...new Set(['business_days_3',1440,5,...(current.value.reminders||[])])].map(key=>({key,label:key==='business_days_3'?'3 business days before':key===1440?'24 hours before':`${key} minutes before`}))); 
function change(key,value) { const next={...current.value,[key]:value}; if(editingDefaults.value) defaultsDraft.value=next; else emit('update:modelValue',next); }
function togglePersonal(id,on) { const next=new Set(current.value.personalEmailInviteeIds || []);if(on)next.add(Number(id));else next.delete(Number(id));change('personalEmailInviteeIds',[...next]); }
function deselectAll() {
  if (props.disabled || saving.value) return;
  const next = { ...current.value, reminders: [] };
  for (const key of Object.keys(labels)) {
    if (key !== 'compensation' || (canEdit.value && props.type !== 'interview')) next[key] = false;
  }
  customMinutes.value = null;
  if (editingDefaults.value) defaultsDraft.value = next;
  else emit('update:modelValue', next);
}
function toggleReminder(key,on) { change('reminders',on?[...new Set([...(current.value.reminders||[]),key])]:(current.value.reminders||[]).filter(v=>v!==key)); }
function addReminder() { if(Number.isInteger(customMinutes.value)&&customMinutes.value>0&&customMinutes.value<=10080) { toggleReminder(customMinutes.value,true);customMinutes.value=null; } }
watch(()=>[props.type,props.modelValue?.compensation],()=>{
 if(props.type==='interview' && props.modelValue?.compensation===false) emit('update:modelValue',{...props.modelValue,compensation:true});
},{immediate:true});
watch(editingDefaults,on=>{if(on) defaultsDraft.value={...(types.value.find(t=>t.key===props.type)?.settings||fallback())};});
watch(()=>[props.agencyId,props.type],async()=>{const agencyId=props.agencyId,type=props.type; if(!agencyId)return; try{const {data}=await api.get('/team-meetings/types',{params:{agencyId},skipGlobalLoading:true});if(agencyId!==props.agencyId||type!==props.type)return;types.value=data.types||[];canEdit.value=!!data.canEdit;if(!props.modelValue)emit('update:modelValue',settingsForEvent());}catch(e){error.value=e.response?.data?.error?.message||'Could not load meeting defaults.';}},{immediate:true});
async function saveDefaults(){saving.value=true;error.value='';try{await api.put(`/team-meetings/types/${props.type}`,{agencyId:props.agencyId,settings:defaultsDraft.value});const found=types.value.find(t=>t.key===props.type);if(found)found.settings={...defaultsDraft.value};editingDefaults.value=false;}catch(e){error.value=e.response?.data?.error?.message||'Could not save defaults.';}finally{saving.value=false;}}
</script>
<style scoped>
.meeting-settings{border:1px solid #dbe4ec;border-radius:12px;padding:14px;margin:12px 0}.settings-heading{display:flex;align-items:center;justify-content:space-between;gap:12px}.settings-checks{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;margin:12px 0}fieldset{border:1px solid #dbe4ec;border-radius:8px}fieldset label{display:inline-flex;gap:6px;margin:6px 18px 6px 0}.custom-reminder{display:flex;gap:8px;margin:8px 0}.custom-reminder input{width:140px}
.settings-heading,.settings-actions{flex-wrap:wrap}.settings-actions{display:flex;gap:8px}
</style>

<style scoped>
.meeting-settings>label{display:grid;gap:6px;margin:12px 0}.meeting-settings textarea,.meeting-settings input,.meeting-settings select{font:inherit;padding:8px;border:1px solid #bccbd5;border-radius:6px;max-width:100%}.meeting-settings fieldset label{display:flex;align-items:center;flex-wrap:wrap}
</style>
