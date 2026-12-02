<template><div v-if="allowed" class="public-care-links" aria-label="Services and referrals"><router-link :to="careEntryPath(agencySlug)">Enroll in services</router-link><a v-if="secureReferralUrl(agencySlug)" :href="secureReferralUrl(agencySlug)">Make a Referral</a><router-link v-else :to="careEntryPath(agencySlug,'referral')">Make a Referral</router-link></div></template>
<script setup>
import {computed} from 'vue';
import {secureReferralUrl} from '../../utils/secureReferrals';
import {PUBLIC_CARE_SLUGS,careEntryPath} from '../../utils/publicCareEntry';
const props=defineProps({agencySlug:{type:String,required:true}});
const allowed=computed(()=>PUBLIC_CARE_SLUGS.includes(props.agencySlug));
</script>
<style scoped>.public-care-links{display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;padding:12px 24px;max-width:1440px;margin:auto;font:600 .95rem/1.5 system-ui,sans-serif}.public-care-links a{padding:9px 17px;border:1px solid currentColor;border-radius:999px;color:#244c3d;background:#ffffffeb;text-decoration:none}.public-care-links a:hover{background:#eef4f3}.public-care-links a:focus-visible{outline:3px solid #ca9d34;outline-offset:3px}@media(max-width:600px){.public-care-links{justify-content:center;padding:12px 16px}.public-care-links a{padding:8px 12px;font-size:.875rem}}</style>
