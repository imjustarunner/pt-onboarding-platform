<template><router-link v-if="path" :to="path" class="care-ticket-review">Open private referral for intake review</router-link></template>
<script setup>
import {computed} from 'vue';
const props=defineProps({ticket:{type:Object,default:null}});
const path=computed(()=>props.ticket?.created_by_source_key==='public_care_referral'?String(props.ticket.question||'').match(/Open (\/admin\/(?:website-referrals|secure-referrals)\/(?:itsco|nlu|tisi|rise|mh4kidz|kimi)\/[a-f0-9-]{36})(?:\s|$)/i)?.[1]||'':'');
</script>
<style scoped>.care-ticket-review{display:inline-block;padding:12px 18px;border:1px solid #426e59;border-radius:8px;background:#edf5ef;color:#214733;font-weight:650;text-decoration:none}.care-ticket-review:focus-visible{outline:3px solid #c49c3a;outline-offset:3px}</style>
