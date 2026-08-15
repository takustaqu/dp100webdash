<script setup lang="ts">
import { computed } from 'vue'
import { useDp100 } from '../composables/useDp100'
import { outModeKey } from '../dp100/protocol'
import { useI18n } from '../i18n'
import PanelCard from './PanelCard.vue'

const { basicInfo, basicSet, latest, outputOn } = useDp100()
const { t } = useI18n()

const power = computed(() => latest.value?.p ?? 0)

const secondary = computed(() => {
  const info = basicInfo.value
  if (!info) return []
  return [
    { label: t('readout.vin'), value: (info.vin / 1000).toFixed(3), unit: 'V' },
    { label: t('readout.voMax'), value: (info.voMax / 1000).toFixed(3), unit: 'V' },
    { label: t('readout.temp1'), value: (info.temp1 / 10).toFixed(1), unit: '℃' },
    { label: t('readout.temp2'), value: (info.temp2 / 10).toFixed(1), unit: '℃' },
    { label: t('readout.dc5v'), value: (info.dc5v / 1000).toFixed(3), unit: 'V' },
    {
      label: t('readout.outMode'),
      value: `${t(`mode.${outModeKey(info.outMode)}`)} (${info.outMode})`,
      unit: '',
    },
  ]
})
</script>

<template>
  <PanelCard :title="t('readout.title')">
    <template #actions>
      <span class="state" :class="{ on: outputOn }">
        {{ outputOn ? t('readout.outputOn') : t('readout.outputOff') }}
      </span>
    </template>

    <div class="primary">
      <div class="reading">
        <span class="value v">{{ (latest?.v ?? 0).toFixed(3) }}</span>
        <span class="unit">V</span>
        <span class="target">
          {{ t('readout.setpoint', { value: ((basicSet?.voSet ?? 0) / 1000).toFixed(3) }) }}
        </span>
      </div>
      <div class="reading">
        <span class="value i">{{ (latest?.i ?? 0).toFixed(3) }}</span>
        <span class="unit">A</span>
        <span class="target">
          {{ t('readout.limit', { value: ((basicSet?.ioSet ?? 0) / 1000).toFixed(3) }) }}
        </span>
      </div>
      <div class="reading">
        <span class="value p">{{ power.toFixed(2) }}</span>
        <span class="unit">W</span>
        <span class="target">&nbsp;</span>
      </div>
    </div>

    <dl class="secondary">
      <div v-for="item in secondary" :key="item.label">
        <dt>{{ item.label }}</dt>
        <dd>{{ item.value }}<small>{{ item.unit }}</small></dd>
      </div>
    </dl>
  </PanelCard>
</template>

<style scoped>
.state {
  font-family: var(--mono);
  font-size: 12px;
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  color: var(--text-faint);
}

.state.on {
  color: var(--green-fg);
  background: var(--green);
  border-color: var(--green);
  font-weight: 600;
  animation: output-live 2s ease-in-out infinite;
}

/* A slow pulse while the output is live, so it reads as active at a glance. */
@keyframes output-live {
  50% {
    opacity: 0.45;
  }
}

@media (prefers-reduced-motion: reduce) {
  .state.on {
    animation: none;
  }
}

.primary {
  display: grid;
  /* Three across when there is room, stacking rather than cramping when not. */
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 12px;
}

.reading {
  display: flex;
  align-items: baseline;
  justify-content: center;
  flex-wrap: wrap;
  gap: 4px;
  background: var(--bg-inset);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 12px 14px;
  min-width: 0;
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

.target {
  flex-basis: 100%;
  text-align: center;
  font-size: 11px;
  color: var(--text-faint);
  font-family: var(--mono);
}

.secondary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  gap: 10px 16px;
  margin: 16px 0 0;
}

.secondary dt {
  font-size: 11px;
  color: var(--text-faint);
}

.secondary dd {
  margin: 0;
  font-family: var(--mono);
  font-size: 15px;
  font-variant-numeric: tabular-nums;
}

.secondary small {
  font-size: 11px;
  color: var(--text-dim);
  margin-left: 2px;
}
</style>
