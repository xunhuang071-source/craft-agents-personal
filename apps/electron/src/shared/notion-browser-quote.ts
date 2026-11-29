export const NOTION_QUOTE_CHANNEL = 'browser-dock:notion-quote'

export interface NotionBrowserQuote {
  text: string
  url: string
  title: string
}

export function notionPageUrl(value: string): string | undefined {
  try {
    const url = new URL(value)
    const host = url.hostname
    if (url.protocol !== 'https:' || (host !== 'app.notion.com' && host !== 'www.notion.so'
      && host !== 'notion.so' && !host.endsWith('.notion.site'))) return
    url.hash = ''
    return url.href
  } catch {
    return
  }
}
