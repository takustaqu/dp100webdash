<script setup lang="ts">
import type { Setpoints } from '../composables/webPresets'
defineProps<{ title: string; settings: Setpoints | null }>()
</script>

<template>
  <li>
    <div class="values">
      <div class="title"><strong>{{ title }}</strong><slot name="status" /></div>
      <template v-if="settings">
        <div>{{ (settings.voSet / 1000).toFixed(3) }} V · {{ (settings.ioSet / 1000).toFixed(3) }} A</div>
        <small>OVP {{ (settings.ovpSet / 1000).toFixed(3) }} V · OCP {{ (settings.ocpSet / 1000).toFixed(3) }} A<slot name="warning" /></small>
      </template>
      <span v-else>—</span>
    </div>
    <div class="actions"><slot /></div>
  </li>
</template>

<style scoped>
li, .title, .actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; }
li { justify-content: space-between; border-top: 1px solid var(--border); padding: 10px 0; }
.values { min-width: 0; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.title { margin-bottom: 2px; }
small { color: var(--text-dim); }
.actions { gap: 6px; }
</style>
