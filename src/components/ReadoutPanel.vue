<script setup lang="ts">
import { computed } from 'vue'
import { useDp100 } from '../composables/useDp100'
import { currentWarning, warningActive } from '../composables/webPresets'
import { outModeKey } from '../dp100/protocol'
import { useI18n } from '../i18n'
import PanelCard from './PanelCard.vue'

const { basicInfo, basicSet } = useDp100()
const { t } = useI18n()

function voltageDifference(mv: number): string {
  const sign = mv < 0 ? '−' : mv > 0 ? '+' : ''
  return Math.abs(mv) < 1000 ? `${sign}${Math.abs(mv)} mV` : `${sign}${(Math.abs(mv) / 1000).toFixed(3)} V`
}

const readings = computed(() => {
  const info = basicInfo.value
  const set = basicSet.value
  return [
    { id: 'v', label: t('readout.voltage'), value: info && (info.vout / 1000).toFixed(3), unit: 'V',
      comparison: info && set && t('readout.difference', { value: voltageDifference(info.vout - set.voSet) }),
      target: set && t('readout.setpoint', { value: (set.voSet / 1000).toFixed(3) }) },
    { id: 'i', label: t('readout.current'), value: info && (info.iout / 1000).toFixed(3), unit: 'A',
      comparison: info && set && t(info.iout > set.ioSet ? 'readout.overLimit' : 'readout.headroom', {
        value: (Math.abs(set.ioSet - info.iout) / 1000).toFixed(3),
      }),
      target: set && t('readout.limit', { value: (set.ioSet / 1000).toFixed(3) }) },
    { id: 'p', label: t('readout.power'), value: info && (info.vout * info.iout / 1_000_000).toFixed(2), unit: 'W' },
  ]
})

const secondary = computed(() => {
  const info = basicInfo.value
  if (!info) return []
  return [
    { label: t('readout.vin'), value: (info.vin / 1000).toFixed(3), unit: 'V' },
    { detail: true, label: t('readout.voMax'), value: (info.voMax / 1000).toFixed(3), unit: 'V' },
    { label: t('readout.temp1'), value: (info.temp1 / 10).toFixed(1), unit: '℃' },
    { detail: true, label: t('readout.temp2'), value: (info.temp2 / 10).toFixed(1), unit: '℃' },
    { detail: true, label: t('readout.dc5v'), value: (info.dc5v / 1000).toFixed(3), unit: 'V' },
    {
      label: t('readout.outMode'),
      value: `${t(`mode.${outModeKey(info.outMode)}`)} (${info.outMode})`,
      unit: '',
    },
  ]
})
</script>

<template>
  <PanelCard icon="gauge" :title="t('readout.title')">
    <div class="primary">
      <div v-for="item in readings" :key="item.id" class="reading" :class="{ alarm: item.id === 'i' && warningActive }">
        <span class="caption">{{ item.label }}</span>
        <div><span class="value" :class="item.id">{{ item.value ?? '—' }}</span>
          <span class="unit">{{ item.unit }}</span></div>
        <span v-if="item.id === 'i' && warningActive" class="alarm-text" role="alert">
          {{ t('warning.active', { value: ((currentWarning.threshold ?? 0) / 1000).toFixed(3) }) }}
        </span>
        <div v-if="item.target" class="reference">
          <span>{{ item.target }}</span>
          <span v-if="item.comparison" class="comparison">{{ item.comparison }}</span>
        </div>
      </div>
    </div>

    <div v-if="basicInfo" class="telemetry">
      <dl class="secondary">
        <div v-for="item in secondary.filter(item => !item.detail)" :key="item.label">
          <dt>{{ item.label }}</dt>
          <dd>{{ item.value }}<small>{{ item.unit }}</small></dd>
        </div>
      </dl>
      <details>
        <summary>{{ t('readout.details') }}</summary>
        <dl class="secondary">
          <div v-for="item in secondary.filter(item => item.detail)" :key="item.label">
            <dt>{{ item.label }}</dt>
            <dd>{{ item.value }}<small>{{ item.unit }}</small></dd>
          </div>
        </dl>
      </details>
    </div>
  </PanelCard>
</template>

<style scoped>
.primary {
  display: grid;
  /* Three across when there is room, stacking rather than cramping when not. */
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 12px;
}

.reading {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 3px;
  background: var(--bg-inset);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 12px 14px;
  min-width: 0;
}

.reading.alarm { border-color: var(--amber); background: var(--tint-amber); }
.alarm-text { color: var(--amber); font-size: 12px; font-weight: 600; }

.caption {
  color: var(--text-dim);
  font-size: 13px;
}

.value {
  font-family: var(--mono);
  font-size: clamp(24px, 3.4vw, 38px);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
}

.value.v {
  color: var(--reading-v);
}

.value.i {
  color: var(--reading-i);
}

.value.p {
  color: var(--reading-p);
}

.unit {
  font-size: 15px;
  color: var(--text-dim);
}

.reference {
  display: flex;
  justify-content: center;
  align-items: baseline;
  gap: 2px 8px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--text-dim);
  font-family: var(--mono);
}

.reference span { white-space: nowrap; }

.comparison {
  color: var(--text);
  font-weight: 600;
}

.telemetry {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px 16px;
  margin-top: 14px;
}

.secondary {
  flex: 1;
  display: flex;
  flex-wrap: wrap;
  gap: 6px 20px;
  margin: 0;
}

.secondary > div {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  white-space: nowrap;
}

details[open] { width: 100%; }
details[open] .secondary { margin-top: 8px; }
summary {
  cursor: pointer;
  font-size: 12px;
  color: var(--text-dim);
}

.secondary dt {
  font-size: 12px;
  color: var(--text-dim);
}

.secondary dd {
  margin: 0;
  font-family: var(--mono);
  font-size: 15px;
  font-variant-numeric: tabular-nums;
}

.secondary small {
  font-size: 12px;
  color: var(--text-dim);
  margin-left: 2px;
}
</style>
