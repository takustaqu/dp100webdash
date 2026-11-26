<script setup lang="ts">
import UiIcon, { type IconName } from './UiIcon.vue'

defineProps<{ icon: IconName; title: string; hint?: string }>()
</script>

<template>
  <section class="card">
    <header>
      <h2><UiIcon :name="icon" />{{ title }}</h2>
      <span v-if="hint" class="hint">{{ hint }}</span>
      <div v-if="$slots.actions" class="actions"><slot name="actions" /></div>
    </header>
    <div class="body">
      <slot />
    </div>
  </section>
</template>

<style scoped>
.card {
  background: var(--bg-panel);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  display: flex;
  flex-direction: column;
  min-width: 0;
}

header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border);
  /* Wrap rather than squeeze the title into a vertical column on narrow cards. */
  flex-wrap: wrap;
}

h2 {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-dim);
}

.hint {
  font-size: 12px;
  color: var(--text-faint);
}

.actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.body {
  padding: 16px;
  flex: 1;
  min-width: 0;
}
</style>
