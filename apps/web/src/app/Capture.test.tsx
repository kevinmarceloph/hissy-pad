import { createRef } from 'react'
import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { CaptureDialog } from './Capture'
import { readShare } from '../capture/share'

it('the Capture dialog holds the bookmarklet as a link to drag, pointed at this site', () => {
  render(<CaptureDialog dialog={createRef<HTMLDialogElement>()} />)
  const link = screen.getByText('Add to HissyPad')
  const href = link.getAttribute('href')!
  expect(href.startsWith('javascript:')).toBe(true)
  expect(href).toContain(`${location.origin}/capture.html#`)
  // Run by hand, it opens the capture page with the page it was pressed on.
  let opened = ''
  new Function('window', 'document', 'location', href.replace(/^javascript:/, ''))(
    { getSelection: () => '', open: (u: string) => { opened = u; return {} } }, { title: 'T' }, { href: 'https://example.com/' })
  expect(readShare('', new URL(opened).hash)).toEqual({ text: 'T', url: 'https://example.com/', note: '' })
})
