import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { BrowserRecentPage } from '../shared/types'

const LIMIT = 10

function pageDetails(rawUrl: string, title: string): BrowserRecentPage | undefined {
  try {
    const url = new URL(rawUrl)
    if (url.username || url.password || !['https:', 'http:', 'file:'].includes(url.protocol)) return
    if (/\/browser-(?:empty-state|toolbar)\.html$/i.test(url.pathname)) return
    if (url.protocol === 'file:' && !/\.html?$/i.test(url.pathname)) return
    if (url.hostname === 'accounts.google.com' || url.hostname === 'login.microsoftonline.com') return
    if (/(?:^|\/)(?:oauth2?|login|log-in|signin|sign-in|callback)(?:\/|$)/i.test(url.pathname)) return
    if ([...url.searchParams.keys()].some(key => /^(?:code|state|token|.*[_-]token|api[_-]?key|password|secret)$/i.test(key))) return
    if (/#.*(?:access_token|id_token|refresh_token)=/i.test(url.hash)) return
    const fallback = url.protocol === 'file:' ? basename(fileURLToPath(url)) : url.hostname
    return { url: url.href, title: title.trim() || fallback }
  } catch {
    return undefined
  }
}

export class BrowserRecentPages {
  private pages: BrowserRecentPage[] | undefined

  constructor(private readonly file: string, private readonly onError: (error: unknown) => void) {}

  list(): readonly BrowserRecentPage[] {
    if (!this.pages) {
      try {
        const saved: unknown = JSON.parse(readFileSync(this.file, 'utf8'))
        this.pages = Array.isArray(saved) ? saved.flatMap((item: Partial<BrowserRecentPage> | null) => {
          const page = typeof item?.url === 'string' && typeof item.title === 'string' && pageDetails(item.url, item.title)
          return page ? [page] : []
        }).slice(0, LIMIT) : []
      } catch (error) {
        this.pages = []
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.onError(error)
      }
    }
    return this.pages
  }

  record(url: string, title: string, kind: 'visit' | 'title'): void {
    const page = pageDetails(url, title)
    if (!page || (kind === 'title' && !title.trim())) return
    const pages = this.list()
    const index = pages.findIndex(item => item.url === page.url)
    if (kind === 'title') {
      if (index < 0 || pages[index]?.title === page.title) return
      this.pages = pages.map((item, i) => i === index ? page : item)
    } else {
      if (index === 0 && (!title.trim() || pages[0]?.title === page.title)) return
      this.pages = [index >= 0 && !title.trim() ? pages[index]! : page, ...pages.filter(item => item.url !== page.url)].slice(0, LIMIT)
    }
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      const staging = `${this.file}.tmp`
      writeFileSync(staging, JSON.stringify(this.pages), { mode: 0o600 })
      renameSync(staging, this.file)
    } catch (error) {
      this.onError(error)
    }
  }
}
