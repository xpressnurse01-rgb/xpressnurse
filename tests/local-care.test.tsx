import {it,expect} from 'vitest'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {existsSync} from 'node:fs'
import {LocalSeoPage} from '../src/components/LocalSeoPage'
import {HYDERABAD_SEO_PAGES as pages} from '../src/data/hyderabadSeoPages'
it('renders each local service with its own heading, available photo and contact links', () => {
  expect(new Set(pages.map(page => page.slug)).size).toBe(pages.length)
  expect(pages.length).toBeGreaterThan(0)
  for (const page of pages) {
    const html = renderToStaticMarkup(
      <LocalSeoPage page={page} services={[]} onNavigate={() => {}} onOpenBookingForService={() => {}} />
    )
    expect(html).toContain(page.area)
    expect(html.match(/<h1>/g)).toHaveLength(1)
    expect(html).toContain('href="tel:')
    expect(html).toContain('https://wa.me/')
    const photo = html.match(/<img[^>]*src="([^"]+)"/)?.[1]
    expect(existsSync('public' + photo), page.slug).toBe(true)
  }
})
