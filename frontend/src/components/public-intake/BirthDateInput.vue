<template>
  <input
    :id="id"
    :name="name"
    class="birth-date-input"
    type="text"
    inputmode="numeric"
    autocomplete="bday"
    placeholder="MM/DD/YYYY"
    maxlength="10"
    aria-description="Enter month, day, and four-digit year. Slashes are added automatically."
    :value="text"
    :readonly="readonly"
    :aria-invalid="invalid ? 'true' : undefined"
    @input="onInput"
    @blur="commit"
  />
</template>

<script setup>
import { ref, watch } from 'vue';

const props = defineProps({
  modelValue: { type: String, default: '' },
  id: { type: String, default: '' },
  name: { type: String, default: '' },
  invalid: { type: Boolean, default: false },
  readonly: { type: Boolean, default: false }
});
const emit = defineEmits(['update:modelValue', 'blur']);

const text = ref('');

function toDisplay(value) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[2]}/${match[3]}/${match[1]}` : String(value || '');
}

function toIso(value) {
  const raw = String(value || '').trim();
  const us = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (us) {
    const month = us[1].padStart(2, '0');
    const day = us[2].padStart(2, '0');
    const iso = `${us[3]}-${month}-${day}`;
    const date = new Date(`${iso}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : '';
  }
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!iso) return '';
  const date = new Date(`${raw}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === raw ? raw : '';
}

watch(() => props.modelValue, (value) => {
  const shown = toDisplay(value);
  if (shown !== text.value && toIso(text.value) !== String(value || '')) text.value = shown;
}, { immediate: true });

function onInput(event) {
  const input = event.target;
  let raw = input.value;
  let caret = input.selectionStart ?? raw.length;
  // Keep ISO and unpadded US paste/autofill working alongside numeric keyboards.
  const complete = toIso(raw);
  if (complete && !String(event.inputType || '').startsWith('delete')) {
    text.value = toDisplay(complete);
    input.value = text.value;
    emit('update:modelValue', complete);
    return;
  }
  // Removing a separator should remove the adjacent digit, rather than trap
  // Backspace/Delete behind a slash which formatting immediately reinserts.
  if (String(event.inputType || '').startsWith('delete') && raw.replace(/\D/g, '') === text.value.replace(/\D/g, '')) {
    if (event.inputType === 'deleteContentBackward' && caret > 0) {
      raw = raw.slice(0, caret - 1) + raw.slice(caret);
      caret -= 1;
    } else if (event.inputType === 'deleteContentForward') {
      raw = raw.slice(0, caret) + raw.slice(caret + 1);
    }
  }
  const digitsBeforeCaret = raw.slice(0, caret).replace(/\D/g, '').length;
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  text.value = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/');
  input.value = text.value;
  const nextCaret = Math.min(text.value.length, digitsBeforeCaret + (digitsBeforeCaret > 2 ? 1 : 0) + (digitsBeforeCaret > 4 ? 1 : 0));
  input.setSelectionRange(nextCaret, nextCaret);
  const iso = toIso(text.value);
  // Clear a previously valid model while it is edited; never submit a stale DOB.
  emit('update:modelValue', iso);
}

function commit() {
  const iso = toIso(text.value);
  emit('update:modelValue', iso);
  text.value = iso ? toDisplay(iso) : text.value;
  emit('blur');
}
</script>

<style scoped>
.birth-date-input {
  width: 100%;
  min-height: 44px;
  box-sizing: border-box;
  font: inherit;
}
</style>
