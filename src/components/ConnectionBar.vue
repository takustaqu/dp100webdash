<script setup lang="ts">
import UiIcon from './UiIcon.vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useDp100 } from '../composables/useDp100'
import { useTheme } from '../composables/useTheme'
import { useI18n } from '../i18n'

const {
  supported,
  connected,
  busy,
  deviceInfo,
  systemInfo,
  pollIntervalMs,
  crcErrors,
  timeouts,
  staleFrames,
  connect,
  disconnect,
  refreshSystemInfo,
} = useDp100()

/** Raw SYSTEM_INFO bytes, shown so the decoded values can be sanity-checked. */
const rawSystemInfo = computed(() => {
  const bytes = systemInfo.value?.raw
  return bytes ? Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ') : '—'
})

const { t, preference: localePreference } = useI18n()
const { preference: themePreference } = useTheme()

const firmware = computed(() => {
  const info = deviceInfo.value
  if (!info) return null
  const date = `${info.year}-${String(info.month).padStart(2, '0')}-${String(info.day).padStart(2, '0')}`
  return `HW ${info.hardwareVersion.toFixed(1)} / APP ${info.appVersion.toFixed(1)} / BOOT ${info.bootVersion.toFixed(1)} — ${date}`
})

const settingsOpen = ref(false)
const settingsRef = ref<HTMLElement | null>(null)

function onPointerDown(event: PointerEvent): void {
  if (!settingsOpen.value) return
  if (!settingsRef.value?.contains(event.target as Node)) settingsOpen.value = false
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') settingsOpen.value = false
}

onMounted(() => {
  document.addEventListener('pointerdown', onPointerDown)
  document.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointerDown)
  document.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <header class="bar">
    <div class="brand">
      <!-- Connected, the details live behind the status dot rather than in the
           header, where they are only noise once the link is up. -->
      <span
        class="status"
        :tabindex="connected && deviceInfo ? 0 : undefined"
        :aria-label="connected && deviceInfo ? t('bar.deviceDetails') : undefined"
        :aria-describedby="connected && deviceInfo ? 'device-details' : undefined"
      >
        <span class="dot" :class="{ live: connected }" />
        <span v-if="connected && deviceInfo" id="device-details" class="details" role="tooltip">
          <strong>{{ deviceInfo.deviceType }}</strong>
          <span>{{ firmware }}</span>
          <span>{{ t('bar.serial', { serial: deviceInfo.serial }) }}</span>
          <span :class="{ bad: crcErrors + timeouts + staleFrames > 0 }">
            {{ t('bar.linkErrors') }} — CRC {{ crcErrors }} / TO {{ timeouts }} / ST {{ staleFrames }}
          </span>
        </span>
      </span>
      <strong>ALIENTEK DP100 Web Console</strong>
    </div>

    <div class="identity">
      <span v-if="!supported" class="meta warn">{{ t('bar.unsupported') }}</span>
      <span v-else-if="!connected" class="meta">{{ t('bar.disconnected') }}</span>
    </div>

    <div ref="settingsRef" class="settings">
      <button
        aria-haspopup="dialog"
        :aria-expanded="settingsOpen"
        @click="settingsOpen = !settingsOpen"
      >
        <svg
          viewBox="0 0 16 16"
          width="15"
          height="15"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <path d="M2 5h4.5M10.5 5H14M2 11h2.5M8.5 11H14" />
          <circle cx="8.5" cy="5" r="1.9" />
          <circle cx="6.5" cy="11" r="1.9" />
        </svg>
        {{ t('bar.settings') }}
      </button>

      <Transition name="pop">
        <div v-if="settingsOpen" class="popover" role="dialog" :aria-label="t('bar.settings')">
          <h3>{{ t('bar.display') }}</h3>

          <label>
            <span>{{ t('bar.language') }}</span>
            <select v-model="localePreference">
              <option value="system">{{ t('bar.auto') }}</option>
              <option value="ja">日本語</option>
              <option value="en">English</option>
            </select>
          </label>

          <label>
            <span>{{ t('bar.theme') }}</span>
            <select v-model="themePreference">
              <option value="system">{{ t('bar.auto') }}</option>
              <option value="light">{{ t('bar.light') }}</option>
              <option value="dark">{{ t('bar.dark') }}</option>
            </select>
          </label>

          <label :title="t('bar.pollingTitle')">
            <span>{{ t('bar.polling') }}</span>
            <select v-model.number="pollIntervalMs">
              <option :value="100">100 ms</option>
              <option :value="200">200 ms</option>
              <option :value="500">500 ms</option>
              <option :value="1000">1 s</option>
            </select>
          </label>

          <hr />

          <h3>
            {{ t('system.title') }}
            <button class="link" :disabled="!connected || busy" @click="refreshSystemInfo"><UiIcon name="refresh" />
              {{ t('system.reload') }}
            </button>
          </h3>

          <dl class="device">
            <div>
              <dt>{{ t('system.backlight') }}</dt>
              <dd>{{ systemInfo?.backlight ?? '—' }}</dd>
            </div>
            <div>
              <dt>{{ t('system.volume') }}</dt>
              <dd>{{ systemInfo?.volume ?? '—' }}</dd>
            </div>
            <div>
              <dt>{{ t('system.opp') }}</dt>
              <dd>{{ systemInfo ? `${(systemInfo.opp / 10).toFixed(1)} W` : '—' }}</dd>
            </div>
            <div>
              <dt>{{ t('system.opt') }}</dt>
              <dd>{{ systemInfo ? `${(systemInfo.opt / 10).toFixed(1)} ℃` : '—' }}</dd>
            </div>
          </dl>

          <p class="raw">RAW <code>{{ rawSystemInfo }}</code></p>
          <p class="note">{{ t('system.readonly') }}</p>
        </div>
      </Transition>
    </div>

    <button
      :class="{ primary: !connected }"
      :disabled="!supported || busy"
      @click="connected ? disconnect() : connect()"
    >
      <svg
        viewBox="0 0 16 16"
        width="15"
        height="15"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M5.5 1.5v3M10.5 1.5v3" />
        <path d="M3.5 4.5h9v2.2a4.5 4.5 0 0 1-9 0V4.5Z" />
        <path d="M8 11.2v3.3" />
        <path v-if="connected" d="M1.8 14.2 14.2 1.8" />
      </svg>
      {{ connected ? t('bar.disconnect') : t('bar.connect') }}
    </button>
  </header>
</template>

<style scoped>
.bar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 20px;
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border);
  flex-wrap: wrap;
}

.brand {
  display: flex;
  align-items: center;
  gap: 9px;
}

/* Hover / focus target for the device details tooltip. */
.status {
  position: relative;
  display: inline-flex;
  align-items: center;
  padding: 4px;
  margin: -4px;
  border-radius: 50%;
}

.status[tabindex] {
  cursor: help;
}

.dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--text-faint);
}

.details {
  position: absolute;
  top: calc(100% + 10px);
  left: -6px;
  z-index: 20;
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: max-content;
  max-width: min(360px, calc(100vw - 32px));
  padding: 10px 12px;
  background: var(--bg-float);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  font-family: var(--mono);
  font-size: 11px;
  line-height: 1.6;
  color: var(--text-faint);
  opacity: 0;
  visibility: hidden;
  transition: opacity 0.12s ease;
}

.status:hover .details,
.status:focus-within .details {
  opacity: 1;
  visibility: visible;
}

.details strong {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
}

.details .bad {
  color: var(--amber);
}

.dot.live {
  background: var(--green);
  box-shadow: 0 0 0 3px var(--tint-green);
}

.identity {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.35;
  margin-right: auto;
}

.meta {
  font-size: 12px;
  color: var(--text-faint);
}

.meta.warn {
  color: var(--amber);
}

button {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

button svg {
  flex: none;
}

.settings {
  position: relative;
}

.popover {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 20;
  display: grid;
  gap: 10px;
  min-width: 240px;
  max-width: calc(100vw - 32px);
  padding: 14px;
  background: var(--bg-float);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
}

.popover label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  font-size: 12px;
  color: var(--text-dim);
  white-space: nowrap;
}

.popover select {
  width: auto;
  min-width: 110px;
  padding: 5px 8px;
  font-size: 12px;
  font-family: inherit;
}

.popover h3 {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin: 0;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-faint);
}

.popover hr {
  margin: 2px 0;
  border: none;
  border-top: 1px solid var(--border);
}

.link {
  padding: 0;
  border: none;
  background: none;
  font-size: 11px;
  text-transform: none;
  letter-spacing: normal;
  color: var(--accent);
}

.link:hover:not(:disabled) {
  background: none;
  border: none;
  text-decoration: underline;
}

.device {
  display: grid;
  gap: 6px 14px;
  margin: 0;
}

.device > div {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 14px;
}

.device dt {
  font-size: 12px;
  color: var(--text-dim);
}

.device dd {
  margin: 0;
  font-family: var(--mono);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.raw,
.note {
  margin: 0;
  font-size: 11px;
  line-height: 1.6;
  color: var(--text-faint);
}

.raw code {
  font-family: var(--mono);
}

.pop-enter-active,
.pop-leave-active {
  transition: opacity 0.12s ease, transform 0.12s ease;
}

.pop-enter-from,
.pop-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
</style>
