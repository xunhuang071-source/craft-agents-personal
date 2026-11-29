import React from 'react'
import ReactDOM from 'react-dom/client'
import { Clock3, Globe } from 'lucide-react'
import { useTranslation, initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { setupI18n } from '@craft-agent/shared/i18n'
import type { BrowserRecentPage } from '../shared/types'
import './index.css'

setupI18n([LanguageDetector, initReactI18next])

function BrowserEmptyStateApp() {
  const { t } = useTranslation()
  let pages: BrowserRecentPage[] = []
  try {
    const saved: unknown = JSON.parse(new URLSearchParams(location.hash.slice(1)).get('recent') ?? '[]')
    if (Array.isArray(saved)) {
      pages = saved.filter((page): page is BrowserRecentPage =>
        typeof page?.title === 'string' && typeof page.url === 'string' && /^(https?:\/\/|file:\/\/\/)/i.test(page.url),
      ).slice(0, 10)
    }
  } catch {
    // The new-tab page can open without history.
  }

  return (
    <main className="h-full overflow-auto bg-background px-4 py-6 text-foreground sm:px-6 sm:py-9">
      <div className="mx-auto max-w-xl space-y-5">
        <a href="https://app.notion.com/" className="flex items-center gap-3 rounded-xl bg-background p-3 shadow-middle hover:bg-foreground/5 focus-visible:outline focus-visible:outline-2">
          <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-lg bg-foreground/10 text-base font-semibold">N</span>
          <span className="text-sm font-medium">{t('browserHome.openNotion')}</span>
        </a>
        {pages.length > 0 && (
          <section aria-labelledby="recent-pages-title">
            <h1 id="recent-pages-title" className="mb-2 flex items-center gap-2 text-sm font-medium text-foreground/70"><Clock3 className="size-4" />{t('browserHome.recent')}</h1>
            <ul className="overflow-hidden rounded-xl bg-background shadow-middle">
              {pages.map(page => (
                <li key={page.url} className="border-b border-foreground/5 last:border-b-0">
                  <a href={page.url} title={page.url} className="flex min-w-0 items-center gap-3 px-3 py-2.5 hover:bg-foreground/5 focus-visible:outline focus-visible:outline-2">
                    <Globe className="size-4 shrink-0 text-foreground/45" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm">{page.title}</span>
                      <span className="block truncate text-xs text-foreground/55">{page.url}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </main>
  )
}

ReactDOM.createRoot(document.getElementById('root')!).render(<BrowserEmptyStateApp />)
