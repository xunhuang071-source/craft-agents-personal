export function appendChatSpell(draft: string, prompt: string): string {
  if (!prompt.trim()) return draft
  if (!draft.trim()) return prompt

  const paragraphBreak = draft.endsWith('\n\n') ? '' : draft.endsWith('\n') ? '\n' : '\n\n'
  return `${draft}${paragraphBreak}---\n\n${prompt}`
}
