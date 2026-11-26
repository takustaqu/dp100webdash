<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import PresetRow from './PresetRow.vue'
import { useDp100 } from '../composables/useDp100'
import { currentWarning, setCurrentWarning, setpointsOf, storeWebPresets, webPresets, type WebPreset } from '../composables/webPresets'
import { useI18n } from '../i18n'

const { basicSet, busy, connected, outputOn, recallSetpoints } = useDp100()
const { t } = useI18n()
const adding = ref(false)
const titleInput = ref<HTMLInputElement | null>(null)
const addButton = ref<HTMLButtonElement | null>(null)
const name = ref('')

async function startAdding(): Promise<void> {
  adding.value = true
  await nextTick()
  titleInput.value?.focus()
}

async function closeForm(): Promise<void> {
  adding.value = false
  name.value = ''
  await nextTick()
  addButton.value?.focus()
}
const replacing = computed(() => webPresets.value.some(p => p.name === name.value.trim()))
const storageError = ref(false)

function saveList(list: WebPreset[]): boolean {
  try {
    storeWebPresets(list)
    storageError.value = false
    return true
  } catch {
    storageError.value = true
    return false
  }
}

function saveAs(title: string): boolean {
  if (!connected.value || busy.value || !basicSet.value || !title) return false
  const preset = { name: title, settings: setpointsOf(basicSet.value), warning: { ...currentWarning.value } }
  const list = [...webPresets.value]
  const index = list.findIndex(p => p.name === title)
  if (index < 0) list.push(preset)
  else list[index] = preset
  return saveList(list)
}

function add(): void {
  if (!replacing.value && saveAs(name.value.trim())) void closeForm()
}

async function recall(preset: WebPreset): Promise<void> {
  if (await recallSetpoints(preset.settings)) setCurrentWarning(preset.warning)
}
</script>

<template>
  <button v-if="!adding" ref="addButton" :disabled="!basicSet || busy" @click="startAdding">{{ t('web.add') }}</button>
  <form v-else @submit.prevent="add" @keydown.esc.prevent="closeForm">
    <input ref="titleInput" v-model="name" type="text" maxlength="64" :aria-label="t('web.name')" :placeholder="t('web.name')" />
    <button :disabled="!basicSet || busy || !name.trim() || replacing">{{ t('web.save') }}</button>
    <button type="button" @click="closeForm">{{ t('web.cancel') }}</button>
  </form>
  <p v-if="adding" class="hint">{{ t(replacing ? 'web.duplicate' : 'web.help') }}</p>
  <p v-if="storageError" role="alert">{{ t('web.storage') }}</p>
  <p v-if="outputOn && webPresets.length" class="warning">{{ t('preset.outputOnWarning') }}</p>
  <ul>
    <PresetRow v-for="preset in webPresets" :key="preset.name" :title="preset.name" :settings="preset.settings">
      <template #warning> · {{ t('warning.title') }} {{ preset.warning.enabled ? ((preset.warning.threshold ?? 0) / 1000).toFixed(3) + ' A' : 'OFF' }}</template>
      <button :disabled="!connected || !basicSet || busy" @click="recall(preset)">{{ t('preset.recall') }}</button>
      <button :disabled="!connected || !basicSet || busy" @click="saveAs(preset.name)">{{ t('web.overwrite') }}</button>
      <button @click="saveList(webPresets.filter(p => p.name !== preset.name))">{{ t('web.remove') }}</button>
    </PresetRow>
  </ul>
</template>

<style scoped>
form { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
form input { flex: 1; min-width: 8em; }
ul { margin: 10px 0 0; padding: 0; list-style: none; }
p { margin: 3px 0; }
.hint, small { color: var(--text-dim); font-size: 12px; }
.hint { margin: 8px 0 12px; }
.warning, [role="alert"] { color: var(--amber); }
</style>
