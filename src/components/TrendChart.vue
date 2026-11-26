<script setup lang="ts">
import UiIcon from './UiIcon.vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useDp100, type Sample } from '../composables/useDp100'
import { useTheme } from '../composables/useTheme'
import { useI18n, type MessageKey } from '../i18n'
import PanelCard from './PanelCard.vue'

const { trace, clearTrace } = useDp100()
const { t, locale } = useI18n()
const { theme } = useTheme()

type SeriesKey = Exclude<keyof Sample, 't'>
type Unit = 'V' | 'A' | 'W' | '℃'

const WINDOWS: Array<{ label: MessageKey; ms: number }> = [
  { label: 'trend.window.30s', ms: 30_000 },
  { label: 'trend.window.1m', ms: 60_000 },
  { label: 'trend.window.5m', ms: 300_000 },
  { label: 'trend.window.10m', ms: 600_000 },
  { label: 'trend.window.all', ms: 0 },
]

const series: { key: SeriesKey; label: MessageKey; unit: Unit; color: string }[] = [
  { key: 'v', label: 'trend.voltage', unit: 'V', color: '--reading-v' },
  { key: 'i', label: 'trend.current', unit: 'A', color: '--reading-i' },
  { key: 'p', label: 'trend.power', unit: 'W', color: '--reading-p' },
  { key: 'vin', label: 'readout.vin', unit: 'V', color: '--graph-input' },
  { key: 'voMax', label: 'readout.voMax', unit: 'V', color: '--graph-limit' },
  { key: 'dc5v', label: 'readout.dc5v', unit: 'V', color: '--graph-rail' },
  { key: 'temp', label: 'readout.temp1', unit: '℃', color: '--green' },
  { key: 'temp2', label: 'readout.temp2', unit: '℃', color: '--graph-temp2' },
]
const windowMs = ref(60_000)
const selected = ref<SeriesKey[]>(['v', 'i'])
const visible = computed(() => series.filter(item => selected.value.includes(item.key)))
const units = computed(() => [...new Set(visible.value.map(item => item.unit))])

const canvas = ref<HTMLCanvasElement | null>(null)
let frame = 0
let observer: ResizeObserver | null = null

/** Canvas cannot use CSS variables directly, so resolve them at draw time. */
function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

/** Rounds an axis maximum up to a 1 / 2 / 5 x 10^n step. */
function niceMax(value: number, fallback: number): { max: number; step: number } {
  const target = value > 0 ? value * 1.15 : fallback
  const magnitude = 10 ** Math.floor(Math.log10(target))
  const normalized = target / magnitude
  const step = (normalized <= 1 ? 0.2 : normalized <= 2 ? 0.5 : normalized <= 5 ? 1 : 2) * magnitude
  return { max: Math.ceil(target / step) * step, step }
}

function visibleSamples(): Sample[] {
  const all = trace.value
  if (windowMs.value === 0 || all.length === 0) return all
  const cutoff = Date.now() - windowMs.value
  const start = all.findIndex((s) => s.t >= cutoff)
  if (start === -1) return []
  return start === 0 ? all : all.slice(start)
}

function draw(): void {
  const el = canvas.value
  if (!el) return
  const ctx = el.getContext('2d')
  if (!ctx) return

  const dpr = window.devicePixelRatio || 1
  const width = el.clientWidth
  const height = el.clientHeight
  if (width === 0 || height === 0) return
  if (el.width !== width * dpr || el.height !== height * dpr) {
    el.width = width * dpr
    el.height = height * dpr
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)

  const gridColor = token('--grid')
  const gridStrong = token('--grid-strong')
  const faintColor = token('--text-faint')

  const axisWidth = 48
  const padLeft = Math.max(1, Math.ceil(units.value.length / 2)) * axisWidth
  const padRight = Math.max(14, Math.floor(units.value.length / 2) * axisWidth)
  const padTop = 25
  const padBottom = 24
  const plotW = width - padLeft - padRight
  const plotH = height - padTop - padBottom
  if (plotW <= 0 || plotH <= 0) return

  const samples = visibleSamples()
  const now = Date.now()
  const tMax = samples.length > 0 ? Math.max(now, samples[samples.length - 1].t) : now
  const tMin =
    windowMs.value > 0
      ? tMax - windowMs.value
      : samples.length > 1
        ? samples[0].t
        : tMax - 1000
  const span = Math.max(tMax - tMin, 1)

  const x = (time: number) => padLeft + ((time - tMin) / span) * plotW
  const axes = units.value.map((unit, index) => {
    const members = visible.value.filter(item => item.unit === unit)
    let low = 0
    let high = 0
    for (const sample of samples) {
      for (const item of members) {
        low = Math.min(low, sample[item.key])
        high = Math.max(high, sample[item.key])
      }
    }
    const min = low < 0 ? -niceMax(-low, 1).max : 0
    const max = high > 0 || min === 0 ? niceMax(high, unit === 'A' ? 0.1 : 1).max : 0
    const onLeft = index % 2 === 0
    const offset = Math.floor(index / 2) * axisWidth + 7
    const labelX = onLeft ? padLeft - offset : padLeft + plotW + offset
    return { unit, members, min, max, onLeft, labelX }
  })
  ctx.font = '11px ui-monospace, Menlo, monospace'
  ctx.textBaseline = 'middle'
  ctx.lineWidth = 1
  for (const axis of axes) {
    ctx.fillStyle = token(axis.members[0].color)
    ctx.textAlign = axis.onLeft ? 'right' : 'left'
    ctx.fillText(axis.unit, axis.labelX, 8)
  }
  for (let tick = 0; tick <= 4; tick++) {
    const ratio = tick / 4
    const y = padTop + (1 - ratio) * plotH
    ctx.strokeStyle = tick === 0 ? gridStrong : gridColor
    ctx.beginPath()
    ctx.moveTo(padLeft, y + 0.5)
    ctx.lineTo(padLeft + plotW, y + 0.5)
    ctx.stroke()
    for (const axis of axes) {
      const range = axis.max - axis.min
      const value = axis.min + range * ratio
      ctx.fillStyle = token(axis.members[0].color)
      ctx.textAlign = axis.onLeft ? 'right' : 'left'
      ctx.fillText(value.toFixed(range >= 10 ? 1 : range >= 0.1 ? 2 : 3), axis.labelX, y)
    }
  }

  // Time axis
  ctx.fillStyle = faintColor
  ctx.textAlign = 'center'
  for (let n = 0; n <= 4; n++) {
    const time = tMin + (span * n) / 4
    const secondsAgo = Math.round((tMax - time) / 1000)
    ctx.fillText(secondsAgo === 0 ? t('trend.now') : `-${secondsAgo}s`, x(time), height - padBottom / 2)
  }

  if (samples.length < 2 || axes.length === 0) {
    ctx.fillStyle = faintColor
    ctx.textAlign = 'center'
    ctx.fillText(t(axes.length ? 'trend.waiting' : 'trend.select'), padLeft + plotW / 2, padTop + plotH / 2)
    return
  }

  const plot = (pick: (s: Sample) => number, scale: (v: number) => number, color: string) => {
    ctx.strokeStyle = color
    ctx.lineWidth = 1.6
    ctx.lineJoin = 'round'
    ctx.beginPath()
    samples.forEach((sample, index) => {
      const px = x(sample.t)
      const py = scale(pick(sample))
      if (index === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    })
    ctx.stroke()
  }

  ctx.save()
  ctx.beginPath()
  ctx.rect(padLeft, padTop, plotW, plotH)
  ctx.clip()
  for (const axis of axes) {
    const scale = (value: number) => padTop + (axis.max - value) / (axis.max - axis.min) * plotH
    for (const item of axis.members) plot(sample => sample[item.key], scale, token(item.color))
  }
  ctx.restore()
}

function scheduleDraw(): void {
  if (frame) return
  frame = requestAnimationFrame(() => {
    frame = 0
    draw()
  })
}

// Theme and locale change what the canvas paints, so redraw on both.
watch([trace, visible, windowMs, theme, locale], scheduleDraw)

onMounted(() => {
  observer = new ResizeObserver(scheduleDraw)
  if (canvas.value) observer.observe(canvas.value)
  scheduleDraw()
})

onBeforeUnmount(() => {
  observer?.disconnect()
  if (frame) cancelAnimationFrame(frame)
})
</script>

<template>
  <PanelCard icon="chart" :title="t('trend.title')">
    <template #actions>
      <select v-model.number="windowMs" :aria-label="t('trend.duration')" class="compact">
        <option v-for="option in WINDOWS" :key="option.ms" :value="option.ms">
          {{ t(option.label) }}
        </option>
      </select>
      <button :disabled="trace.length === 0" @click="clearTrace"><UiIcon name="clear" />{{ t('trend.clear') }}</button>
    </template>

    <div class="legend">
      <label v-for="item in series" :key="item.key" :class="{ selected: selected.includes(item.key) }">
        <input v-model="selected" type="checkbox" :value="item.key" :style="{ accentColor: 'var(' + item.color + ')' }" />
        {{ t(item.label) }} ({{ item.unit }})
      </label>
      <span class="count">{{ t('trend.samples', { count: trace.length }) }}</span>
    </div>
    <div class="plot-scroll"><canvas ref="canvas" :style="{ minWidth: units.length > 2 ? '410px' : '0' }" :aria-label="t('trend.title')" role="img" /></div>
  </PanelCard>
</template>

<style scoped>
canvas {
  width: 100%;
  height: 260px;
  display: block;
}

.compact {
  width: auto;
  padding: 5px 8px;
  font-size: 12px;
  font-family: inherit;
}

.legend {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
  color: var(--text-dim);
  margin-bottom: 8px;
}

.legend label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 7px;
  border: 1px solid var(--border);
  border-radius: 5px;
  cursor: pointer;
}
.legend input { width: auto; margin: 0; }
.legend .selected { color: var(--text); background: var(--bg-inset); border-color: var(--border-strong); }
.plot-scroll { overflow-x: auto; }
.count {
  margin-left: auto;
  color: var(--text-faint);
  font-family: var(--mono);
}
</style>
