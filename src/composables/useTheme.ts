/**
 * Colour scheme with a system-following default.
 *
 * The resolved theme is stamped on <html data-theme>, which is what the CSS
 * keys off; index.html applies the same rule before first paint.
 */
import { computed, ref, watchEffect } from 'vue'

export type Theme = 'light' | 'dark'
export type ThemePreference = 'system' | Theme

export const THEME_PREFERENCES: ThemePreference[] = ['system', 'light', 'dark']

const STORAGE_KEY = 'dp100.theme'
const DARK_QUERY = '(prefers-color-scheme: dark)'

function load(): ThemePreference {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored
  } catch {
    // Private mode or blocked storage: fall back to following the system.
  }
  return 'system'
}

const preference = ref<ThemePreference>(load())
const systemDark = ref(window.matchMedia(DARK_QUERY).matches)

window.matchMedia(DARK_QUERY).addEventListener('change', (event) => {
  systemDark.value = event.matches
})

const theme = computed<Theme>(() =>
  preference.value === 'system' ? (systemDark.value ? 'dark' : 'light') : preference.value,
)

watchEffect(() => {
  document.documentElement.dataset.theme = theme.value
  try {
    localStorage.setItem(STORAGE_KEY, preference.value)
  } catch {
    // Not persisting is not worth surfacing to the user.
  }
})

export function useTheme() {
  return { preference, theme }
}
