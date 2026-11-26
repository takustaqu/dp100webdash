<script setup lang="ts">
import { onMounted, ref } from 'vue'
import ConnectionBar from './components/ConnectionBar.vue'
import LogPanel from './components/LogPanel.vue'
import OutputControl from './components/OutputControl.vue'
import PresetPanel from './components/PresetPanel.vue'
import ReadoutPanel from './components/ReadoutPanel.vue'
import TrendChart from './components/TrendChart.vue'
import { useDp100 } from './composables/useDp100'
import { useI18n } from './i18n'

const { connected, error, supported, reconnectGranted } = useDp100()
const { t } = useI18n()

const version = __APP_VERSION__
const repoUrl = __REPO_URL__

// A device the user already picked can be reopened without a new gesture.
onMounted(() => {
  void reconnectGranted()
})

/** The setup hint is only useful once, so dismissing it sticks. */
const HINT_KEY = 'dp100.connectHintDismissed'

function loadHintDismissed(): boolean {
  try {
    return localStorage.getItem(HINT_KEY) === '1'
  } catch {
    return false
  }
}

const hintDismissed = ref(loadHintDismissed())

function dismissHint(): void {
  hintDismissed.value = true
  try {
    localStorage.setItem(HINT_KEY, '1')
  } catch {
    // Not persisting is not worth surfacing to the user.
  }
}
</script>

<template>
  <ConnectionBar />

  <main>
    <p v-if="error" class="banner error" role="alert">{{ error }}</p>
    <p v-if="!supported" class="banner">{{ t('app.unsupported') }}</p>
    <div v-else-if="!connected && !hintDismissed" class="banner hint">
      <p>{{ t('app.connectHint') }}</p>
      <button
        class="dismiss"
        :aria-label="t('app.dismissHint')"
        :title="t('app.dismissHint')"
        @click="dismissHint"
      >
        ✕
      </button>
    </div>

    <div class="layout">
      <div class="column">
        <ReadoutPanel class="p-readout" />
        <TrendChart class="p-trend" />
        <LogPanel class="p-log" />
      </div>
      <div class="column">
        <OutputControl class="p-output" />
        <PresetPanel class="p-preset" />
      </div>
    </div>

    <footer>
      <span>ALIENTEK DP100 Web Console <code>v{{ version }}</code></span>
      <a :href="repoUrl" target="_blank" rel="noopener noreferrer">
        <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true">
          <path
            d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.5 7.5 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"
          />
        </svg>
        takustaqu/dp100webdash
      </a>
    </footer>
  </main>
</template>

<style scoped>
main {
  padding: 20px;
  max-width: 1500px;
  margin: 0 auto;
}

.layout {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}

.column {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}

/*
 * Stacked into one column, the two-column grouping would push 出力設定 below
 * the chart and the log. `display: contents` dissolves the column wrappers so
 * the panels can be ordered on their own: readings first, then the control
 * that acts on them.
 */
@media (max-width: 1000px) {
  .layout {
    display: flex;
    flex-direction: column;
    /* `start` is for the grid layout; in a column flex box it would shrink
       every panel to its content width. */
    align-items: stretch;
  }

  .column {
    display: contents;
  }

  .p-readout {
    order: 1;
  }

  .p-output {
    order: 2;
  }

  .p-trend {
    order: 3;
  }

  .p-preset {
    order: 4;
  }

  .p-log {
    order: 5;
  }
}

.banner {
  margin: 0 0 16px;
  padding: 10px 14px;
  border-radius: var(--radius);
  border: 1px solid var(--border);
  background: var(--bg-panel);
  font-size: 13px;
  color: var(--text-dim);
}

.banner.error {
  border-color: var(--danger-border);
  color: var(--danger-fg);
}

.banner.hint {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.banner.hint p {
  flex: 1;
  margin: 0;
}

.dismiss {
  flex: none;
  padding: 2px 8px;
  margin: -4px -6px 0 0;
  font-size: 13px;
  line-height: 1.4;
  color: var(--text-faint);
  background: none;
  border: none;
}

.dismiss:hover:not(:disabled) {
  color: var(--text);
  background: var(--surface-hover);
  border: none;
}

footer {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 16px;
  flex-wrap: wrap;
  margin-top: 24px;
  padding: 14px 0 6px;
  border-top: 1px solid var(--border);
  font-size: 12px;
  color: var(--text-faint);
}

footer code {
  font-family: var(--mono);
}

footer a {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-dim);
  text-decoration: none;
}

footer a:hover {
  color: var(--accent);
  text-decoration: underline;
}
</style>
