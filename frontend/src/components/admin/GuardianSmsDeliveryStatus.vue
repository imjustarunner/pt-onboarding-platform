<script setup>
defineProps({ delivery: { type: Object, required: true } });
const labels = {
  unconfirmed: 'Submission unconfirmed',
  accepted: 'Accepted for sending; awaiting a delivery report',
  delivered: 'Delivered',
  failed: 'Delivery failed',
  review: 'Delivery needs review'
};
const emailLabels = {
  failed: 'Parent email pending', sending: 'Parent email submission pending confirmation',
  accepted: 'Parent email accepted for delivery', suppressed: 'Parent email skipped', review: 'Parent email needs review'
};
const reasons = { invalid_number: 'invalid number', unsubscribed: 'carrier reported an unsubscribe' };
</script>
<template>
  <small class="delivery-status">
    Last text: <strong>{{ labels[delivery.status] || 'Awaiting a delivery report' }}</strong>
    <span v-if="reasons[delivery.reason]"> ({{ reasons[delivery.reason] }})</span>
    <span v-if="delivery.status === 'failed' && emailLabels[delivery.emailState]"> · {{ emailLabels[delivery.emailState] }}</span>
    <span v-if="delivery.sentAt"> · {{ new Date(delivery.sentAt).toLocaleString() }}</span>
  </small>
</template>
<style scoped>.delivery-status { display: block; }</style>
