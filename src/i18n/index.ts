/**
 * Minimal translation layer with a system-following default.
 *
 * `t()` reads the `locale` ref, so any render that calls it re-runs when the
 * language changes — no plugin or provide/inject needed.
 */
import { computed, ref, watchEffect } from 'vue'
import { messages, type Locale, type MessageKey } from './messages'

export type LocalePreference = 'system' | Locale
export type { Locale, MessageKey }
export { LOCALES } from './messages'

export const LOCALE_PREFERENCES: LocalePreference[] = ['system', 'ja', 'en']

const STORAGE_KEY = 'dp100.locale'

function load(): LocalePreference {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored === 'ja' || stored === 'en' || stored === 'system') return stored
  } catch {
    // Private mode or blocked storage: fall back to following the browser.
  }
  return 'system'
}

function detect(): Locale {
  return navigator.language.toLowerCase().startsWith('ja') ? 'ja' : 'en'
}

const preference = ref<LocalePreference>(load())
const systemLocale = ref<Locale>(detect())

window.addEventListener('languagechange', () => {
  systemLocale.value = detect()
})

export const locale = computed<Locale>(() =>
  preference.value === 'system' ? systemLocale.value : preference.value,
)

watchEffect(() => {
  document.documentElement.lang = locale.value
  try {
    localStorage.setItem(STORAGE_KEY, preference.value)
  } catch {
    // Not persisting is not worth surfacing to the user.
  }
})

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const template = messages[locale.value][key]
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  )
}

export function useI18n() {
  return { locale, preference, t }
}
