<template>
 <section class="tutoring-next-steps" aria-labelledby="tutoring-next-steps-title">
  <h3 id="tutoring-next-steps-title">{{es?'Qué sigue':'What happens next'}}</h3>
  <ol><li><strong>{{es?'Revisamos sus objetivos.':'We review your goals.'}}</strong> {{es?'Su equipo revisa el grado, los objetivos y la disponibilidad que compartió.':'Your team reviews the grade, learning goals, and availability you shared.'}}</li><li><strong>{{es?'Confirmamos el apoyo con usted.':'We confirm support with you.'}}</strong> {{es?'Nos comunicamos para hablar del tutor, el horario y el precio antes de reservar.':'We contact you to discuss tutor options, schedule, and price before booking.'}}</li><li><strong>{{es?'Su portal mantiene todo junto.':'Your portal keeps everything together.'}}</strong> {{es?'Puede consultar los documentos, enviar preguntas y añadir información sobre el aprendizaje.':'You can review documents, send questions, and add learning information.'}}</li></ol>
  <div class="tutoring-contact"><a v-if="phone && phoneTel" :href="`tel:${phoneTel}`">{{phone}}</a><a v-if="email" :href="`mailto:${email}`">{{email}}</a><button type="button" @click="$emit('support')">{{es?'Contactar al equipo':'Contact your team'}}</button></div>
 </section>
</template>
<script setup>
defineProps({es:Boolean,phone:String,phoneTel:String,email:String});defineEmits(['support']);
</script>
<style scoped>
.tutoring-next-steps{padding:24px;margin:22px 0;border:1px solid #cbded5;background:#f7fbf8;border-radius:14px;text-align:left;color:#173c31}.tutoring-next-steps h3{margin:0 0 12px}.tutoring-next-steps ol{padding-left:22px;line-height:1.65}.tutoring-next-steps li{margin:12px 0}.tutoring-contact{display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin-top:16px}.tutoring-contact a{color:#173c31;text-decoration:underline}.tutoring-contact button{font:inherit;font-weight:650;color:#173c31;background:#fff;border:1px solid #42675a;border-radius:8px;padding:10px 16px;cursor:pointer;min-height:44px}@media(max-width:600px){.tutoring-next-steps{padding:18px}.tutoring-contact{align-items:stretch;flex-direction:column}}
</style>
