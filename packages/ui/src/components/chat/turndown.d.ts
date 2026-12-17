declare module 'turndown' {
  export default class Turndown {
    constructor(options: Record<string, string>)
    remove(tags: string[]): void
    addRule(
      name: string,
      rule: {
        filter: 'table'
        replacement: (s: string, node: HTMLTableElement) => string
      },
    ): void
    turndown(html: string): string
  }
}
