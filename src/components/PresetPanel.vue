<script setup lang="ts">
import { useDp100 } from '../composables/useDp100'
import { useI18n } from '../i18n'
import PanelCard from './PanelCard.vue'

const {
  connected,
  busy,
  basicSet,
  outputOn,
  presets,
  presetsLoading,
  matchingPreset,
  reloadPresets,
  recallPreset,
} = useDp100()
const { t } = useI18n()
</script>

<template>
  <PanelCard :title="t('preset.title')" :hint="t('preset.hint')">
    <template #actions>
      <button :disabled="!connected || presetsLoading || busy" @click="reloadPresets">
        {{ presetsLoading ? t('preset.loading') : t('preset.reload') }}
      </button>
    </template>

    <div v-if="connected" class="table-scroll">
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>{{ t('preset.voltage') }}</th>
            <th><abbr :title="t('preset.currentTitle')">{{ t('preset.current') }}</abbr></th>
            <th><abbr :title="t('preset.ovpTitle')">{{ t('preset.ovp') }}</abbr></th>
            <th><abbr :title="t('preset.ocpTitle')">{{ t('preset.ocp') }}</abbr></th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(preset, index) in presets"
            :key="index"
            :class="{ active: matchingPreset === index }"
          >
            <td>
              {{ index }}
              <span v-if="matchingPreset === index" class="badge">{{ t('preset.inUse') }}</span>
            </td>
            <td>{{ preset ? (preset.voSet / 1000).toFixed(3) : '—' }}</td>
            <td>{{ preset ? (preset.ioSet / 1000).toFixed(3) : '—' }}</td>
            <td>{{ preset ? (preset.ovpSet / 1000).toFixed(3) : '—' }}</td>
            <td>{{ preset ? (preset.ocpSet / 1000).toFixed(3) : '—' }}</td>
            <td class="row-actions">
              <button :disabled="!preset || busy" @click="recallPreset(index)">
                {{ t('preset.recall') }}
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <p v-if="!connected" class="empty">{{ t('preset.notConnected') }}</p>
    <p v-else-if="outputOn" class="warning">⚠ {{ t('preset.outputOnWarning') }}</p>
    <p v-else class="empty">
      {{ t('preset.help') }}
      <span class="slot">{{ t('preset.activeSlot', { index: basicSet?.index ?? '—' }) }}</span>
    </p>
  </PanelCard>
</template>

<style scoped>
/* Five columns of numbers plus the recall button do not fit a phone-width card. */
.table-scroll {
  overflow-x: auto;
  margin: 0 -16px;
  padding: 0 16px;
}

.table-scroll table {
  min-width: 440px;
}

.row-actions {
  display: flex;
  gap: 6px;
  justify-content: flex-end;
}

.row-actions button {
  padding: 4px 10px;
  font-size: 12px;
}

tr.active td {
  background: var(--tint-accent);
}

.badge {
  font-size: 10px;
  color: var(--accent);
  border: 1px solid var(--accent);
  border-radius: 999px;
  padding: 1px 6px;
  margin-left: 6px;
}

p {
  margin: 12px 0 0;
  font-size: 12px;
}

p:first-child {
  margin-top: 0;
}

.empty {
  color: var(--text-faint);
}

.warning {
  color: var(--amber);
}

.slot {
  display: block;
  margin-top: 4px;
  font-family: var(--mono);
}

abbr {
  text-decoration: underline dotted var(--text-faint);
  text-underline-offset: 3px;
  cursor: help;
}
</style>
