<script setup lang="ts">
import UiIcon from './UiIcon.vue'
import { computed } from 'vue'
import { useDp100 } from '../composables/useDp100'
import { useLogger } from '../composables/useLogger'
import { useI18n } from '../i18n'
import PanelCard from './PanelCard.vue'

const { connected } = useDp100()
const { recording, intervalMs, truncated, rowCount, recent, durationSec, toggle, clear, download } =
  useLogger()
const { t } = useI18n()

const duration = computed(() => {
  const total = Math.floor(durationSec.value)
  const mm = String(Math.floor(total / 60)).padStart(2, '0')
  const ss = String(total % 60).padStart(2, '0')
  return `${mm}:${ss}`
})
</script>

<template>
  <PanelCard icon="log" :title="t('log.title')">
    <template #actions>
      <button :disabled="rowCount === 0 || recording" @click="clear"><UiIcon name="clear" />{{ t('log.clear') }}</button>
      <button :disabled="rowCount === 0" @click="download"><UiIcon name="download" />{{ t('log.save') }}</button>
      <button :class="recording ? 'danger' : 'primary'" :disabled="!connected && !recording" @click="toggle"><UiIcon :name="recording ? 'stop' : 'record'" />
        {{ recording ? t('log.stop') : t('log.start') }}
      </button>
    </template>

    <div class="controls">
      <label>
        <span>{{ t('log.interval') }}</span>
        <select v-model.number="intervalMs" :disabled="recording">
          <option :value="200">{{ t('log.interval.200ms') }}</option>
          <option :value="500">{{ t('log.interval.500ms') }}</option>
          <option :value="1000">{{ t('log.interval.1s') }}</option>
          <option :value="5000">{{ t('log.interval.5s') }}</option>
          <option :value="60000">{{ t('log.interval.1m') }}</option>
        </select>
      </label>
      <div class="stat">
        <span>{{ t('log.rows') }}</span>
        <strong>{{ rowCount.toLocaleString() }}</strong>
      </div>
      <div class="stat">
        <span>{{ t('log.elapsed') }}</span>
        <strong>{{ duration }}</strong>
      </div>
      <span v-if="recording" class="rec">{{ t('log.recording') }}</span>
    </div>

    <p v-if="truncated" class="warning">{{ t('log.truncated') }}</p>

    <table v-if="recent.length > 0">
      <thead>
        <tr>
          <th>{{ t('log.col.elapsed') }}</th>
          <th>V</th>
          <th>A</th>
          <th>W</th>
          <th>℃</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in recent" :key="row.t">
          <td>{{ row.elapsed.toFixed(1) }}</td>
          <td>{{ row.v.toFixed(3) }}</td>
          <td>{{ row.i.toFixed(3) }}</td>
          <td>{{ row.p.toFixed(2) }}</td>
          <td>{{ row.temp.toFixed(1) }}</td>
        </tr>
      </tbody>
    </table>
    <p v-else class="empty">{{ t('log.empty') }}</p>
  </PanelCard>
</template>

<style scoped>
.controls {
  display: flex;
  align-items: flex-end;
  gap: 20px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}

label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  color: var(--text-dim);
}

label select {
  width: auto;
}

.stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 12px;
  color: var(--text-dim);
}

.stat strong {
  font-family: var(--mono);
  font-size: 16px;
  font-weight: 600;
}

.rec {
  color: var(--red);
  font-size: 12px;
  margin-bottom: 4px;
}

.warning {
  margin: 0 0 12px;
  font-size: 12px;
  color: var(--amber);
}

.empty {
  margin: 0;
  font-size: 12px;
  color: var(--text-faint);
}
</style>
