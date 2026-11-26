<script setup lang="ts">
import { ref } from 'vue'
import PresetRow from './PresetRow.vue'
import WebPresets from './WebPresets.vue'
import UiIcon from './UiIcon.vue'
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
  matchesSettings,
  reloadPresets,
  recallPreset,
} = useDp100()
const { t } = useI18n()
const sources = ['device', 'app'] as const
const source = ref<typeof sources[number]>('device')

function navigate(event: KeyboardEvent): void {
  const next = event.key === 'Home' ? 'device' : event.key === 'End' ? 'app' :
    ['ArrowLeft', 'ArrowRight'].includes(event.key) ? (source.value === 'device' ? 'app' : 'device') : null
  if (!next) return
  event.preventDefault()
  source.value = next
  document.getElementById('preset-tab-' + next)?.focus()
}
</script>

<template>
  <PanelCard icon="presets" :title="t('preset.title')">
    <template #actions>
      <button v-if="source === 'device'" :disabled="!connected || presetsLoading || busy" @click="reloadPresets"><UiIcon name="refresh" />
        {{ presetsLoading ? t('preset.loading') : t('preset.reload') }}
      </button>
    </template>

    <div class="sources" role="tablist" :aria-label="t('preset.title')" @keydown="navigate">
      <button v-for="key in sources" :id="'preset-tab-' + key" :key="key" role="tab"
        :aria-selected="source === key" :aria-controls="'preset-panel-' + key" :tabindex="source === key ? 0 : -1"
        @click="source = key">{{ t(key === 'device' ? 'web.device' : 'web.app') }}</button>
    </div>
    <div id="preset-panel-app" role="tabpanel" aria-labelledby="preset-tab-app" :hidden="source !== 'app'">
      <WebPresets />
    </div>
    <div id="preset-panel-device" role="tabpanel" aria-labelledby="preset-tab-device" :hidden="source !== 'device'">
      <ul v-if="connected">
        <PresetRow v-for="(preset, index) in presets" :key="index" :title="t('preset.slot', { index })" :settings="preset">
          <template #status>
            <span v-if="basicSet?.index === index" class="slot-tag">{{ t('preset.activeSlot') }}</span>
            <span v-if="matchesSettings(preset)" class="slot-tag match">{{ t('preset.match') }}</span>
          </template>
          <button :disabled="!preset || busy" @click="recallPreset(index)">{{ t('preset.recall') }}</button>
        </PresetRow>
      </ul>
    <p v-if="!connected" class="empty">{{ t('preset.notConnected') }}</p>
    <p v-else-if="outputOn" class="warning">⚠ {{ t('preset.outputOnWarning') }}</p>
    <p v-else class="empty">
      {{ t('preset.help') }}
    </p>
    </div>
  </PanelCard>
</template>

<style scoped>
.sources { display: flex; border-bottom: 1px solid var(--border-strong); margin: -6px 0 14px; }
.sources button {
  border: 0;
  border-radius: 0;
  border-bottom: 3px solid transparent;
  background: transparent;
  padding: 9px 12px;
  color: var(--text-dim);
}
.sources button:hover { background: var(--surface-hover); }
.sources button[aria-selected="true"] { color: var(--accent); border-bottom-color: var(--accent); font-weight: 600; }
ul { margin: 0; padding: 0; list-style: none; }
.slot-tag {
  display: block;
  width: max-content;
  font: 600 11px/1.5 system-ui, sans-serif;
  color: var(--accent);
}

.slot-tag.match {
  color: var(--text-dim);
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

</style>
