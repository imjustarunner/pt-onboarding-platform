<template>
  <component :is="as" class="pl-learning" data-learning-theme :style="theme">
    <slot :dark="dark" />
  </component>
</template>

<script setup>
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { useAuthStore } from '../../store/auth';
import { useBrandingStore } from '../../store/branding';
import { getStoredThemePreference, resolveIsDark } from '../../utils/darkMode';
import { resolveLearningTheme } from '../../utils/learningTheme';
import '../../styles/plotlineLearning.css';

const props = defineProps({
  as: { type: String, default: 'section' },
  palette: { type: Object, default: null }
});

const auth = useAuthStore();
const branding = useBrandingStore();
const dark = ref(true);

function syncAppearance() {
  const preference = getStoredThemePreference(auth.user?.id)
    ?? (auth.user?.id ? null : getStoredThemePreference());
  dark.value = preference == null || resolveIsDark(preference);
}

watch(() => auth.user?.id, syncAppearance, { immediate: true });
const theme = computed(() => resolveLearningTheme({
  ...(props.palette || { primary: branding.primaryColor, secondary: branding.secondaryColor, accent: branding.accentColor }),
  dark: dark.value
}));

let systemTheme;
onMounted(() => {
  syncAppearance();
  systemTheme = window.matchMedia?.('(prefers-color-scheme: dark)');
  if (systemTheme?.addEventListener) systemTheme.addEventListener('change', syncAppearance);
  else systemTheme?.addListener?.(syncAppearance);
  window.addEventListener('appearance-change', syncAppearance);
  window.addEventListener('storage', syncAppearance);
});
onBeforeUnmount(() => {
  if (systemTheme?.removeEventListener) systemTheme.removeEventListener('change', syncAppearance);
  else systemTheme?.removeListener?.(syncAppearance);
  window.removeEventListener('appearance-change', syncAppearance);
  window.removeEventListener('storage', syncAppearance);
});
</script>
