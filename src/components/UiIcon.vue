<script lang="ts">
const paths = {
  gauge: 'M2 12a6.5 6.5 0 1 1 12 0z M8 10l3-4',
  chart: 'M2 2v11h12 M4 9l3-4 3 2 4-5',
  log: 'M3 2h10v12H3z M5.5 5h5 M5.5 8h5 M5.5 11h3',
  controls: 'M2 5h3m4 0h5 M2 11h6m4 0h2 M5 3v4h4V3z M8 9v4h4V9z',
  presets: 'M2 2.5h12v4H2z M2 9.5h12v4H2z M4.5 4.5h2 M4.5 11.5h2',
  refresh: 'M13.5 2.5v4h-4 M13 6a5.5 5.5 0 1 0 .3 3.4',
  undo: 'M2 7l4-4 M2 7l4 4 M3 7h6a4 4 0 0 1 4 4v2',
  check: 'M2.5 8l3.5 3.5 7.5-8',
  power: 'M8 1.5v6 M4.4 3.7a5.7 5.7 0 1 0 7.2 0',
  clear: 'M2 9l7-7 5 5-7 7H6z M5 6l5 5 M7 14h7',
  download: 'M8 2v8 M4.5 6.5L8 10l3.5-3.5 M2 11v3h12v-3',
  record: 'M12 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0z',
  stop: 'M4 4h8v8H4z',
} as const

export type IconName = keyof typeof paths
</script>

<script setup lang="ts">
defineProps<{ name: IconName }>()
</script>

<template>
  <svg class="ui-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"
    focusable="false" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"
    stroke-linejoin="round" :fill="name === 'record' || name === 'stop' ? 'currentColor' : 'none'">
    <path :d="paths[name]" />
  </svg>
</template>

<style scoped>
.ui-icon { flex: none; }
</style>
