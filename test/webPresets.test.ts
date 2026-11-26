import assert from 'node:assert/strict'
import { currentWarning, observeCurrent, resetWarning, setCurrentWarning, setpointsOf, storeWebPresets, warningActive, webPresets } from '../src/composables/webPresets'

export function checkWebPresets(): void {
  const saved = new Map<string, string>()
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    setItem: (key: string, value: string) => saved.set(key, value),
  } })
  try {
    const settings = setpointsOf({ voSet: 9000, ioSet: 2000, ovpSet: 15000, ocpSet: 3000 })
    const warning = { enabled: true, threshold: 1800 }
    setCurrentWarning(warning)
    observeCurrent(1800, 0)
    observeCurrent(1900, 999)
    assert.equal(warningActive.value, false)
    observeCurrent(1800, 1000)
    assert.equal(warningActive.value, true)
    observeCurrent(1799, 1001)
    assert.equal(warningActive.value, false)
    observeCurrent(2000, 1100)
    resetWarning()
    observeCurrent(2000, 2200)
    assert.equal(warningActive.value, false)
    const presets = [{ name: 'Bench', settings, warning: { ...currentWarning.value } }]
    storeWebPresets(presets)
    setCurrentWarning({ enabled: false, threshold: 1200 })
    observeCurrent(2000, 4000)
    assert.equal(warningActive.value, false)
    assert.deepEqual(webPresets.value[0].warning, warning)
    assert.deepEqual(JSON.parse(saved.get('dp100.webPresets.v1')!), presets)
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  }
}
