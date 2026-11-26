<script setup lang="ts">
import UiIcon from './UiIcon.vue'
import { computed, reactive, ref, watch } from 'vue'
import { useDp100 } from '../composables/useDp100'
import { currentWarning, setCurrentWarning, warningStorageFailed } from '../composables/webPresets'
import { Limits } from '../dp100/protocol'
import { useI18n, type MessageKey } from '../i18n'
import { coalesce, createThrottle, settingsFromFields, settledKeys, type FieldKey } from './outputFields'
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

const setpointControls = [
  { key: 'voSet', help: 'voltage', label: 'output.voltage', unit: 'V', step: 0.01, max: Limits.voltageMax / 1000 },
  { key: 'ioSet', help: 'current', label: 'output.current', unit: 'A', step: 0.001, max: Limits.currentMax / 1000 },
] as const

const fields = reactive<Record<FieldKey, number | string>>({ voSet: '', ioSet: '', ovpSet: '', ocpSet: '' })
const edited = reactive(new Set<FieldKey>())
const patch = computed(() => settingsFromFields(fields, edited))

const warningEnabled = ref(currentWarning.value.enabled)
const warningAmps = ref<number | string>('')
const warningEdited = ref(false)
const warningValid = computed(() => !warningEnabled.value || (
  typeof warningAmps.value === 'number' && warningAmps.value >= 0.001 &&
  warningAmps.value <= Limits.currentMax / 1000 && Math.abs(warningAmps.value * 1000 - Math.round(warningAmps.value * 1000)) < 1e-8
))

function syncWarning(): void {
  warningEdited.value = false
  warningEnabled.value = currentWarning.value.enabled
  warningAmps.value = currentWarning.value.threshold !== null ? currentWarning.value.threshold / 1000 : ''
}

function toggleWarning(): void {
  warningEdited.value = true
  if (warningEnabled.value && warningAmps.value === '') {
    warningAmps.value = Math.max(1, Math.round(Number(fields.ioSet) * 900)) / 1000
  }
}

watch(currentWarning, syncWarning, { immediate: true })

function syncFields(): void {
  const set = basicSet.value
  if (!set) return
  for (const key of Object.keys(fields) as FieldKey[]) {
    if (!edited.has(key)) fields[key] = set[key] / 1000
  }
}

watch(basicSet, syncFields, { immediate: true })

// Recalling a preset replaces the live setpoints, so drop any unapplied edits.
watch(lastPresetRecallAt, () => {
  if (lastPresetRecallAt.value > 0) revert()
})

watch(connected, (isConnected) => {
  if (!isConnected) revert()
})

/** Highest output the present input voltage can support. */
const voMax = computed(() => {
  const reported = basicInfo.value?.voMax ?? 0
  return reported > 0 ? reported / 1000 : Limits.voltageMax / 1000
})

/** The output cannot exceed voMax, which the present input voltage sets. */
const aboveVoMax = computed(() => edited.has('voSet') && Number(fields.voSet) > voMax.value)

const warnings = computed(() => {
  const list: string[] = []
  if (!patch.value) return list
  if (Number(fields.voSet) > voMax.value) {
    list.push(t('output.warnVoMax', { value: voMax.value.toFixed(3) }))
  }
  if (Number(fields.ovpSet) > 0 && Number(fields.voSet) > Number(fields.ovpSet)) list.push(t('output.warnOvp'))
  if (Number(fields.ocpSet) > 0 && Number(fields.ioSet) >= Number(fields.ocpSet)) list.push(t('output.warnOcp'))
  return list
})

function stepByOne(event: KeyboardEvent, key: FieldKey): void {
  if (!event.shiftKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
  const input = event.currentTarget as HTMLInputElement
  event.preventDefault()
  const base = Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : 0
  const delta = event.key === 'ArrowUp' ? 1000 : -1000
  const next = Math.min(Number(input.max), Math.max(0, (Math.round(base * 1000) + delta) / 1000))
  fields[key] = next
  edited.add(key)
  onCommitted()
}

function commitWarning(): void {
  if (!warningEdited.value || !warningValid.value) return
  const ma = Math.round(Number(warningAmps.value) * 1000)
  setCurrentWarning({ enabled: warningEnabled.value,
    threshold: ma >= 1 && ma <= Limits.currentMax ? ma : currentWarning.value.threshold })
  syncWarning()
}

async function apply(): Promise<void> {
  if (!patch.value || !warningValid.value || aboveVoMax.value) return
  if ((edited.size || !warningEdited.value) && !(await applySettings(patch.value))) return
  commitWarning()
  revert()
}

// Live apply: writes edits as they are made instead of waiting for 適用.
const LIVE_KEY = 'dp100.liveApply.v1'
const liveApply = ref((() => {
  try { return localStorage.getItem(LIVE_KEY) === '1' } catch { return false }
})())
watch(liveApply, (on) => {
  try { localStorage.setItem(LIVE_KEY, on ? '1' : '0') } catch { /* keep the in-memory choice */ }
})

/**
 * Whether the next live write should wait for the output to follow. Drag
 * updates skip it to keep up with the slider; releases and number fields
 * verify. Sticky until consumed, so a release coalesced behind a drag write
 * is still verified.
 */
let verifyNext = false

/** Sends the current edits; a failure leaves them pending for the next edit. */
const commitLive = coalesce(async () => {
  // Another action (a preset recall, say) may hold the device; wait for it
  // rather than dropping the edit until the next one.
  while (busy.value && connected.value) await new Promise((resolve) => setTimeout(resolve, 50))
  const verify = verifyNext
  verifyNext = false
  if (!liveApply.value || !edited.size || !patch.value || aboveVoMax.value) return
  const sent = { ...patch.value }
  if (!(await applySettings(sent, { verify }))) return
  for (const key of settledKeys(sent, settingsFromFields(fields, edited))) edited.delete(key)
  syncFields()
})

/**
 * Drag updates are throttled, not debounced; coalescing then sends the
 * newest position as soon as the previous write is done.
 */
const liveThrottle = createThrottle(() => void commitLive(), 40)

/** Slider moved: write soon, without waiting for the output to follow. */
function liveDrag(): void {
  if (liveApply.value) liveThrottle.schedule()
}

/** A value was committed (release, Enter, blur, arrow key): write now and verify. */
function onCommitted(): void {
  if (!liveApply.value) return
  verifyNext = true
  liveThrottle.now()
}

watch(connected, (isConnected) => {
  if (!isConnected) liveThrottle.cancel()
})

function onWarningCommitted(): void {
  if (liveApply.value) commitWarning()
}

function revert(): void {
  edited.clear()
  syncWarning()
  syncFields()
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
  <PanelCard icon="controls" :title="t('output.title')">
    <template #actions>
      <label class="live-toggle" :title="t('output.liveHint')">
        <input v-model="liveApply" type="checkbox" role="switch" />
        {{ t('output.live') }}
      </label>
      <button :disabled="!connected || busy || (!edited.size && !warningEdited)" @click="revert"><UiIcon name="undo" />
        {{ t('output.revert') }}
      </button>
      <button v-if="!liveApply" class="primary" :disabled="!connected || busy || !patch || !warningValid || aboveVoMax" @click="apply"><UiIcon name="check" />
        {{ t('output.apply') }}
      </button>
    </template>

    <div class="fields">
      <div class="setpoints">
        <div v-for="control in setpointControls" :key="control.key" class="setpoint"
          :ref="el => setFieldRef(control.help, el)">
          <label @mouseenter="hovered = control.help" @mouseleave="hovered = null"
            @focusin="focused = control.help" @focusout="focused = null">
            <span :id="control.key + '-label'">{{ t(control.label) }} <small>{{ control.unit }}</small></span>
            <input v-model.number="fields[control.key]" type="number" min="0" :step="control.step"
              :max="control.max" :disabled="!connected || (busy && !liveApply)"
              :aria-describedby="activeHelp === control.help ? 'field-help' : undefined"
              @keydown="stepByOne($event, control.key)" @input="edited.add(control.key)"
              @change="onCommitted" />
          </label>
          <input v-model.number="fields[control.key]" type="range" min="0" :step="control.step"
            :max="control.max" :aria-labelledby="control.key + '-label'" :disabled="!connected || (busy && !liveApply)"
            @keydown="stepByOne($event, control.key)" @input="edited.add(control.key); liveDrag()"
            @change="onCommitted" />
        </div>
      </div>
      <div class="protections">
        <label
          :ref="(el) => setFieldRef('ovp', el)"
          @mouseenter="hovered = 'ovp'"
          @mouseleave="hovered = null"
          @focusin="focused = 'ovp'"
          @focusout="focused = null"
        >
          <span>{{ t('output.ovp') }} <small>V</small></span>
          <input
            v-model.number="fields.ovpSet"
            @keydown="stepByOne($event, 'ovpSet')"
            type="number"
            step="0.01"
            min="0"
            :max="Limits.ovpMax / 1000"
            :disabled="!connected || (busy && !liveApply)"
            :aria-describedby="activeHelp === 'ovp' ? 'field-help' : undefined"
            @input="edited.add('ovpSet')"
            @change="onCommitted"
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
            v-model.number="fields.ocpSet"
            @keydown="stepByOne($event, 'ocpSet')"
            type="number"
            step="0.001"
            min="0"
            :max="Limits.ocpMax / 1000"
            :disabled="!connected || (busy && !liveApply)"
            :aria-describedby="activeHelp === 'ocp' ? 'field-help' : undefined"
            @input="edited.add('ocpSet')"
            @change="onCommitted"
          />
        </label>
        <div class="warning-setting">
          <label class="warning-toggle">
            <input v-model="warningEnabled" type="checkbox" :disabled="!connected || busy" @change="toggleWarning(); onWarningCommitted()" />
            {{ t('warning.title') }} <small>A</small>
          </label>
          <input v-model.number="warningAmps" type="number" min="0.001" :max="Limits.currentMax / 1000" step="0.001"
            :aria-label="t('warning.threshold')" :aria-invalid="!warningValid"
            :disabled="!connected || busy || !warningEnabled" @input="warningEdited = true"
            @change="onWarningCommitted" />
        </div>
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

    <p v-if="!warningValid" class="warning">{{ t('warning.invalid') }}</p>
    <p v-if="warningStorageFailed" class="warning">{{ t('warning.storage') }}</p>

    <p v-for="warning in warnings" :key="warning" class="warning">⚠ {{ warning }}</p>
    <p v-if="edited.size || warningEdited" class="note">{{ t(liveApply ? 'output.livePending' : 'output.pending') }}</p>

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
      <button :disabled="!connected || busy" @click="reapplyOutput"><UiIcon name="refresh" />
        {{ t('output.reapply') }}
      </button>
    </div>

    <div class="power">
      <span class="power-state">{{ t('output.power') }}
        <strong :class="{ live: outputOn }">{{ basicSet ? (outputOn ? 'ON' : 'OFF') : '—' }}</strong>
      </span>
      <button :class="{ danger: outputOn }" :disabled="!connected || !basicSet || busy" @click="setOutput(!outputOn)"><UiIcon name="power" />
        {{ outputOn ? t('output.stop') : t('output.start') }}
      </button>
    </div>
  </PanelCard>
</template>

<style scoped>
.fields { position: relative; container-type: inline-size; }

.setpoints, .protections {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.setpoint input[type="range"] {
  display: block;
  margin: 8px 0 0;
  height: 20px;
}

.setpoint:nth-child(2) input[type="range"] { accent-color: var(--reading-i); }

.protections {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.4fr);
  align-items: end;
}

.warning-setting { display: grid; gap: 6px; }

.live-toggle {
  flex-direction: row;
  align-items: center;
  gap: 6px;
  margin-right: 4px;
  font-size: 12px;
  color: var(--text-dim);
  cursor: pointer;
  white-space: nowrap;
}

.live-toggle input { margin: 0; accent-color: var(--accent, currentColor); }
.warning-setting .warning-toggle { flex-direction: row; align-items: center; }
.warning-toggle input { margin: 0; }

@container (max-width: 360px) {
  .protections { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .warning-setting { grid-column: 1 / -1; grid-template-columns: 1fr 1fr; align-items: center; }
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

.power {
  justify-content: space-between;
  border-top: 1px solid var(--border);
  padding-top: 14px;
}

.power-state {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  color: var(--text-dim);
}

.power-state strong {
  padding: 2px 9px;
  border-radius: 5px;
  font-family: var(--mono);
  color: var(--text);
  background: var(--bg-inset);
}

.power-state .live {
  color: var(--red);
  background: var(--tint-red);
}
</style>
