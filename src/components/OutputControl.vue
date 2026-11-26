<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useDp100 } from '../composables/useDp100'
import { Limits } from '../dp100/protocol'
import { useI18n, type MessageKey } from '../i18n'
import PanelCard from './PanelCard.vue'

const {
  connected,
  busy,
  basicInfo,
  basicSet,
  outputOn,
  outputStale,
  lastPresetRecallAt,
  applySettings,
  reapplyOutput,
  setOutput,
} = useDp100()
const { t } = useI18n()

const voltage = ref(0)
const current = ref(0)
const ovp = ref(0)
const ocp = ref(0)
const edited = ref(false)

// Keep the form in sync with the device until the user starts typing.
watch(
  basicSet,
  (set) => {
    if (!set || edited.value) return
    voltage.value = set.voSet / 1000
    current.value = set.ioSet / 1000
    ovp.value = set.ovpSet / 1000
    ocp.value = set.ocpSet / 1000
  },
  { immediate: true },
)

// Recalling a preset replaces the live setpoints, so drop any unapplied edits.
watch(lastPresetRecallAt, () => {
  if (lastPresetRecallAt.value > 0) revert()
})

watch(connected, (isConnected) => {
  if (!isConnected) edited.value = false
})

/** Highest output the present input voltage can support. */
const voMax = computed(() => {
  const reported = basicInfo.value?.voMax ?? 0
  return reported > 0 ? reported / 1000 : Limits.voltageMax / 1000
})

const warnings = computed(() => {
  const list: string[] = []
  if (voltage.value > voMax.value) {
    list.push(t('output.warnVoMax', { value: voMax.value.toFixed(3) }))
  }
  if (ovp.value > 0 && voltage.value > ovp.value) list.push(t('output.warnOvp'))
  if (ocp.value > 0 && current.value >= ocp.value) list.push(t('output.warnOcp'))
  return list
})

function clamp(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(Math.max(value, 0), max)
}

async function apply(): Promise<void> {
  const ok = await applySettings({
    voSet: Math.round(clamp(voltage.value, Limits.voltageMax / 1000) * 1000),
    ioSet: Math.round(clamp(current.value, Limits.currentMax / 1000) * 1000),
    ovpSet: Math.round(clamp(ovp.value, Limits.ovpMax / 1000) * 1000),
    ocpSet: Math.round(clamp(ocp.value, Limits.ocpMax / 1000) * 1000),
  })
  if (ok) edited.value = false
}

function revert(): void {
  edited.value = false
  const set = basicSet.value
  if (!set) return
  voltage.value = set.voSet / 1000
  current.value = set.ioSet / 1000
  ovp.value = set.ovpSet / 1000
  ocp.value = set.ocpSet / 1000
}

type HelpKey = 'voltage' | 'current' | 'ovp' | 'ocp'

const HELP: Record<HelpKey, { title: MessageKey; en?: MessageKey; body: MessageKey[] }> = {
  voltage: { title: 'help.voltage.title', body: ['help.voltage.1'] },
  current: { title: 'help.current.title', body: ['help.current.1', 'help.current.2'] },
  ovp: { title: 'help.ovp.title', en: 'help.ovp.en', body: ['help.ovp.1', 'help.ovp.2'] },
  ocp: { title: 'help.ocp.title', en: 'help.ocp.en', body: ['help.ocp.1', 'help.ocp.2'] },
}

const hovered = ref<HelpKey | null>(null)
const focused = ref<HelpKey | null>(null)
/** Focus wins over hover, so tabbing through the form keeps the balloon stable. */
const activeHelp = computed(() => focused.value ?? hovered.value)
const arrowLeft = ref(0)
const balloonTop = ref(0)
const fieldEls: Partial<Record<HelpKey, HTMLElement>> = {}

function setFieldRef(key: HelpKey, el: unknown): void {
  if (el instanceof HTMLElement) fieldEls[key] = el
  else delete fieldEls[key]
}

/**
 * Anchors the balloon under whichever field is currently active. Keying off
 * `activeHelp` keeps the arrow aligned even when hovering away while another
 * field remains focused.
 */
watch(activeHelp, (key) => {
  const field = key ? fieldEls[key] : undefined
  if (!field) return
  arrowLeft.value = field.offsetLeft + field.offsetWidth / 2
  balloonTop.value = field.offsetTop + field.offsetHeight + 9
})
</script>

<template>
  <PanelCard :title="t('output.title')">
    <template #actions>
      <button :disabled="!connected || busy || !edited" @click="revert">
        {{ t('output.revert') }}
      </button>
      <button class="primary" :disabled="!connected || busy" @click="apply">
        {{ t('output.apply') }}
      </button>
    </template>

    <div class="fields">
      <div class="grid">
        <label
          :ref="(el) => setFieldRef('voltage', el)"
          @mouseenter="hovered = 'voltage'"
          @mouseleave="hovered = null"
          @focusin="focused = 'voltage'"
          @focusout="focused = null"
        >
          <span>{{ t('output.voltage') }} <small>V</small></span>
          <input
            v-model.number="voltage"
            type="number"
            step="0.001"
            min="0"
            :max="Limits.voltageMax / 1000"
            :disabled="!connected"
            :aria-describedby="activeHelp === 'voltage' ? 'field-help' : undefined"
            @input="edited = true"
          />
        </label>
        <label
          :ref="(el) => setFieldRef('current', el)"
          @mouseenter="hovered = 'current'"
          @mouseleave="hovered = null"
          @focusin="focused = 'current'"
          @focusout="focused = null"
        >
          <span>{{ t('output.current') }} <small>A</small></span>
          <input
            v-model.number="current"
            type="number"
            step="0.001"
            min="0"
            :max="Limits.currentMax / 1000"
            :disabled="!connected"
            :aria-describedby="activeHelp === 'current' ? 'field-help' : undefined"
            @input="edited = true"
          />
        </label>
        <label
          :ref="(el) => setFieldRef('ovp', el)"
          @mouseenter="hovered = 'ovp'"
          @mouseleave="hovered = null"
          @focusin="focused = 'ovp'"
          @focusout="focused = null"
        >
          <span>{{ t('output.ovp') }} <small>V</small></span>
          <input
            v-model.number="ovp"
            type="number"
            step="0.001"
            min="0"
            :max="Limits.ovpMax / 1000"
            :disabled="!connected"
            :aria-describedby="activeHelp === 'ovp' ? 'field-help' : undefined"
            @input="edited = true"
          />
        </label>
        <label
          :ref="(el) => setFieldRef('ocp', el)"
          @mouseenter="hovered = 'ocp'"
          @mouseleave="hovered = null"
          @focusin="focused = 'ocp'"
          @focusout="focused = null"
        >
          <span>{{ t('output.ocp') }} <small>A</small></span>
          <input
            v-model.number="ocp"
            type="number"
            step="0.001"
            min="0"
            :max="Limits.ocpMax / 1000"
            :disabled="!connected"
            :aria-describedby="activeHelp === 'ocp' ? 'field-help' : undefined"
            @input="edited = true"
          />
        </label>
      </div>

      <Transition name="balloon">
        <div
          v-if="activeHelp"
          id="field-help"
          class="balloon"
          role="tooltip"
          :style="{ top: `${balloonTop}px` }"
        >
          <span class="arrow" :style="{ left: `${arrowLeft}px` }" />
          <h3>{{ t(HELP[activeHelp].title) }}</h3>
          <p v-if="HELP[activeHelp].en" class="en">{{ t(HELP[activeHelp].en!) }}</p>
          <p v-for="line in HELP[activeHelp].body" :key="line">{{ t(line) }}</p>
        </div>
      </Transition>
    </div>

    <p v-for="warning in warnings" :key="warning" class="warning">⚠ {{ warning }}</p>
    <p v-if="edited" class="note">{{ t('output.pending') }}</p>

    <div v-if="outputStale" class="stale">
      <p>
        ⚠
        {{
          t('output.stale', {
            actual: ((basicInfo?.vout ?? 0) / 1000).toFixed(3),
            target: ((basicSet?.voSet ?? 0) / 1000).toFixed(3),
          })
        }}
      </p>
      <button :disabled="!connected || busy" @click="reapplyOutput">
        {{ t('output.reapply') }}
      </button>
    </div>

    <div class="power">
      <button
        class="switch"
        :class="{ on: outputOn }"
        role="switch"
        :aria-checked="outputOn"
        :aria-label="t('output.power')"
        :title="outputOn ? t('output.stop') : t('output.start')"
        :disabled="!connected || busy"
        @click="setOutput(!outputOn)"
      >
        <span class="rocker" aria-hidden="true">
          <span class="side" :class="{ pressed: !outputOn }">O</span>
          <span class="side live" :class="{ pressed: outputOn }">I</span>
        </span>
        <em class="state">{{ outputOn ? 'ON' : 'OFF' }}</em>
      </button>
    </div>
  </PanelCard>
</template>

<style scoped>
/* Position: the balloon overlays what follows instead of pushing it down.
   Container: the field grid is four across or two-by-two — never a lopsided
   3 + 1 — keyed on this card's own width, not the viewport's. */
.fields {
  position: relative;
  container-type: inline-size;
}

.grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
}

@container (min-width: 560px) {
  .grid {
    grid-template-columns: repeat(4, 1fr);
  }
}

label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  color: var(--text-dim);
}

label small {
  color: var(--text-faint);
}

.balloon {
  position: absolute;
  left: 0;
  right: 0;
  z-index: 5;
  /* Informational only: never steal clicks from the controls underneath. */
  pointer-events: none;
  padding: 12px 14px;
  background: var(--bg-float);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  font-size: 12px;
  color: var(--text-dim);
}

.balloon .arrow {
  position: absolute;
  bottom: 100%;
  width: 11px;
  height: 11px;
  margin-left: -6px;
  background: var(--bg-float);
  border-left: 1px solid var(--border-strong);
  border-top: 1px solid var(--border-strong);
  transform: translateY(50%) rotate(45deg);
}

.balloon h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
}

.balloon .en {
  margin: 1px 0 0;
  font-size: 11px;
  color: var(--text-faint);
}

.balloon p:not(.en) {
  margin-top: 7px;
  margin-bottom: 0;
  line-height: 1.7;
}

.balloon-enter-active,
.balloon-leave-active {
  transition: opacity 0.12s ease, transform 0.12s ease;
}

.balloon-enter-from,
.balloon-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

.warning {
  margin: 12px 0 0;
  font-size: 12px;
  color: var(--amber);
}

.note {
  margin: 12px 0 0;
  font-size: 12px;
  color: var(--text-faint);
}

.stale {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px solid var(--amber-border);
  border-radius: var(--radius);
  background: var(--tint-amber);
}

.stale p {
  flex: 1;
  min-width: 220px;
  margin: 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--amber);
}

.power {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-top: 16px;
  flex-wrap: wrap;
}

/* Styled as a panel-mounted rocker switch: the O / I markings and the
   depressed side read as a power control rather than a generic button. */
.switch {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 16px;
  padding: 8px 18px 8px 8px;
  border-radius: var(--radius);
}

.switch:hover:not(:disabled) {
  border-color: var(--border-strong);
  background: var(--surface-hover);
}

/* Red while live: the output is energised, not merely "ok". */
.switch.on {
  border-color: var(--red);
  background: var(--tint-red);
}

.switch.on:hover:not(:disabled) {
  background: var(--tint-red-strong);
  border-color: var(--red);
}

.rocker {
  flex: none;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 5px;
  width: 190px;
  padding: 5px;
  border-radius: 6px;
  background: var(--switch-bezel);
  box-shadow: inset 0 2px 5px rgb(0 0 0 / 0.4);
}

.side {
  height: 34px;
  display: grid;
  place-items: center;
  border-radius: 4px;
  font-family: var(--mono);
  font-size: 16px;
  font-weight: 700;
  color: var(--text-faint);
  background: linear-gradient(180deg, var(--switch-raised-hi), var(--switch-raised));
  box-shadow: 0 1px 2px rgb(0 0 0 / 0.4);
  transition: background 0.12s, box-shadow 0.12s, color 0.12s;
}

/* The depressed side is the state indicator, so keep its marking legible. */
.side.pressed {
  background: var(--switch-sunken);
  box-shadow: inset 0 2px 5px rgb(0 0 0 / 0.5);
  color: var(--text);
}

/* Live: the I key lights up red like an illuminated panel switch. */
.switch.on .side.live.pressed {
  background: var(--red);
  color: #fff;
  box-shadow: inset 0 2px 5px rgb(0 0 0 / 0.3), 0 0 16px var(--red);
}

/* Switch on the left, illuminated state on the right, like panel gear. */
.state {
  margin-left: auto;
  font-style: normal;
  font-family: var(--mono);
  font-size: 22px;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: var(--text-faint);
}

.switch.on .state {
  color: var(--red);
}

</style>
