import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import { createMemoryBackend } from '@hissypad/core/hours'
import { configureHoursBackend } from '@hissypad/state/hours'
import { setCursorMode } from '@hissypad/state'

// The web has a cursor among the lines (Normal mode), as main.tsx turns it on.
setCursorMode(true)

// Hours waits for the app to say where its rows are kept. Under test: in memory.
configureHoursBackend(createMemoryBackend())

// The app opens on Hours when the address has no mode in it; the tests are about the pad
// unless they set a hash of their own.
// A first run's intro card is left out, as for a device that came through the lander: a test
// of the card takes the mark off (Pad.test.tsx).
beforeEach(() => {
  history.replaceState(null, '', '/#pad')
  localStorage.setItem('hissypad.started', '1')
})

afterEach(() => {
  cleanup()
})

// jsdom has no <dialog> behaviour: the open attribute stands in for showModal/close.
const dlg = globalThis.HTMLDialogElement?.prototype
if (dlg && typeof dlg.showModal !== 'function') {
  dlg.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', '') }
  dlg.show = function (this: HTMLDialogElement) { this.setAttribute('open', '') }
  dlg.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  }
}
// A form with method="dialog" closes its dialog on submit (the panels' Close buttons).
document.addEventListener('submit', (e) => {
  const form = e.target as HTMLFormElement
  if (form.getAttribute('method') === 'dialog') {
    e.preventDefault()
    form.closest('dialog')?.close()
  }
})
