<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useDp100, type Sample } from '../composables/useDp100'
import { useTheme } from '../composables/useTheme'
import { useI18n, type MessageKey } from '../i18n'
import PanelCard from './PanelCard.vue'

const { trace, clearTrace } = useDp100()
const { t, locale } = useI18n()
const { theme } = useTheme()

type SeriesKey = 'i' | 'p' | 'temp'

const WINDOWS: Array<{ label: MessageKey; ms: number }> = [
  { label: 'trend.window.30s', ms: 30_000 },
  { label: 'trend.window.1m', ms: 60_000 },
  { label: 'trend.window.5m', ms: 300_000 },
  { label: 'trend.window.10m', ms: 600_000 },
  { label: 'trend.window.all', ms: 0 },
]

const RIGHT_SERIES: Record<
  SeriesKey,
  { label: MessageKey; unit: string; token: string; pick: (s: Sample) => number }
> = {
  i: { label: 'trend.current', unit: 'A', token: '--reading-i', pick: (s) => s.i },
  p: { label: 'trend.power', unit: 'W', token: '--reading-p', pick: (s) => s.p },
  temp: { label: 'trend.temp', unit: '℃', token: '--green', pick: (s) => s.temp },
}

const windowMs = ref(60_000)
const rightKey = ref<SeriesKey>('i')
const right = computed(() => RIGHT_SERIES[rightKey.value])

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

function maxOf(samples: Sample[], pick: (s: Sample) => number): number {
  let max = 0
  for (let i = 0; i < samples.length; i++) {
    const v = pick(samples[i])
    if (v > max) max = v
  }
  return max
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

  const voltageColor = token('--reading-v')
  const secondaryColor = token(right.value.token)
  const gridColor = token('--grid')
  const gridStrong = token('--grid-strong')
  const faintColor = token('--text-faint')

  const padLeft = 52
  const padRight = 52
  const padTop = 12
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

  const secondary = right.value
  const leftAxis = niceMax(maxOf(samples, (s) => s.v), 1)
  const rightAxis = niceMax(maxOf(samples, secondary.pick), rightKey.value === 'i' ? 0.1 : 1)

  const x = (t: number) => padLeft + ((t - tMin) / span) * plotW
  const yLeft = (v: number) => padTop + plotH - (v / leftAxis.max) * plotH
  const yRight = (v: number) => padTop + plotH - (v / rightAxis.max) * plotH

  // Grid + axis labels
  ctx.font = '11px ui-monospace, Menlo, monospace'
  ctx.textBaseline = 'middle'
  ctx.lineWidth = 1

  const ticks = Math.max(2, Math.min(6, Math.round(leftAxis.max / leftAxis.step)))
  for (let n = 0; n <= ticks; n++) {
    const ratio = n / ticks
    const y = padTop + plotH - ratio * plotH
    ctx.strokeStyle = n === 0 ? gridStrong : gridColor
    ctx.beginPath()
    ctx.moveTo(padLeft, y + 0.5)
    ctx.lineTo(padLeft + plotW, y + 0.5)
    ctx.stroke()

    ctx.fillStyle = voltageColor
    ctx.textAlign = 'right'
    ctx.fillText((leftAxis.max * ratio).toFixed(leftAxis.max >= 10 ? 1 : 2), padLeft - 8, y)

    ctx.fillStyle = secondaryColor
    ctx.textAlign = 'left'
    ctx.fillText((rightAxis.max * ratio).toFixed(rightAxis.max >= 10 ? 1 : 2), padLeft + plotW + 8, y)
  }

  // Time axis
  ctx.fillStyle = faintColor
  ctx.textAlign = 'center'
  for (let n = 0; n <= 4; n++) {
    const time = tMin + (span * n) / 4
    const secondsAgo = Math.round((tMax - time) / 1000)
    ctx.fillText(secondsAgo === 0 ? t('trend.now') : `-${secondsAgo}s`, x(time), height - padBottom / 2)
  }

  if (samples.length < 2) {
    ctx.fillStyle = faintColor
    ctx.textAlign = 'center'
    ctx.fillText(t('trend.waiting'), padLeft + plotW / 2, padTop + plotH / 2)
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
  plot((s) => s.v, yLeft, voltageColor)
  plot(secondary.pick, yRight, secondaryColor)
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
watch([trace, rightKey, windowMs, theme, locale], scheduleDraw)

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
  <PanelCard :title="t('trend.title')">
    <template #actions>
      <select v-model="rightKey" class="compact" :title="t('trend.rightAxisTitle')">
        <option v-for="(series, key) in RIGHT_SERIES" :key="key" :value="key">
          {{ t('trend.rightAxis', { label: t(series.label), unit: series.unit }) }}
        </option>
      </select>
      <select v-model.number="windowMs" class="compact">
        <option v-for="option in WINDOWS" :key="option.ms" :value="option.ms">
          {{ t(option.label) }}
        </option>
      </select>
      <button :disabled="trace.length === 0" @click="clearTrace">{{ t('trend.clear') }}</button>
    </template>

    <div class="legend">
      <span><i class="swatch v" />{{ t('trend.voltage') }} (V)</span>
      <span><i class="swatch" :class="rightKey" />{{ t(right.label) }} ({{ right.unit }})</span>
      <span class="count">{{ t('trend.samples', { count: trace.length }) }}</span>
    </div>
    <canvas ref="canvas" />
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
  gap: 16px;
  font-size: 12px;
  color: var(--text-dim);
  margin-bottom: 8px;
}

.swatch {
  display: inline-block;
  width: 10px;
  height: 3px;
  border-radius: 2px;
  margin-right: 6px;
  vertical-align: middle;
}

.swatch.v {
  background: var(--reading-v);
}

.swatch.i {
  background: var(--reading-i);
}

.swatch.p {
  background: var(--reading-p);
}

.swatch.temp {
  background: var(--green);
}

.count {
  margin-left: auto;
  color: var(--text-faint);
  font-family: var(--mono);
}
</style>
