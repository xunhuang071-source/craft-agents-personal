import React from 'react'
import { createRoot } from 'react-dom/client'
import { initReactI18next } from 'react-i18next'
import { setupI18n } from '../../packages/shared/src/i18n/setupI18n'
import {
  InlineMentionMenu,
  useInlineMention,
} from '../../apps/electron/src/renderer/components/ui/mention-menu'
import { RichTextInput } from '../../apps/electron/src/renderer/components/ui/rich-text-input'
import { ReferenceEditor } from '../../apps/electron/src/renderer/components/ui/reference-editor'
import { references, encodeReference } from '../../packages/shared/src/mentions/index'
import '../../apps/electron/src/renderer/index.css'
setupI18n([initReactI18next]).changeLanguage('zh-CN')
Object.assign(window, {
  electronAPI: {
    getRuntimeEnvironment: () => 'electron',
    getSendMessageKey: async () => 'enter',
    getAutoCapitalisation: async () => false,
    getSpellCheck: async () => false,
    getPendingPlanExecution: async () => null,
    getSessionMessages: async () => ({
      messages: [
        { id: 'one', role: 'user', timestamp: 1, content: '第一条' },
        { id: 'two', role: 'assistant', timestamp: 2, content: '第二条' },
      ],
    }),
    getSessionFiles: async () => [
      { name: 'data', type: 'directory', children: [{ name: '成果.txt', type: 'file' }] },
    ],
    searchFiles: () => {
      throw Error('Unexpected file lookup')
    },
    debugLog: () => {},
  },
})
function Fixture() {
  const inputRef = React.useRef<any>(null),
    [text, change] = React.useState(''),
    [edit, select] = React.useState<any>()
  const extra: any[] = [
    {
      type: 'model',
      id: 'test',
      label: 'Astra',
      refData: { kind: 'model', id: 'astra', label: 'Astra', connection: 'test' },
      levels: ['medium', 'high'],
    },
    {
      type: 'conversation',
      id: 'one',
      label: '技术方案',
      status: '空闲',
      refData: { kind: 'conversation', label: '技术方案', id: 'one' },
    },
  ]
  const menu = useInlineMention({ inputRef, extra, skills: [], sources: [], onSelect: () => {} })
  return (
    <div style={{ paddingTop: 360, paddingLeft: 60, width: 500 }}>
      <input
        aria-label="query"
        style={{ border: '1px solid' }}
        ref={inputRef}
        value={text}
        onChange={(e) => {
          change(e.target.value)
          menu.handleInputChange(e.target.value, e.target.selectionStart!)
        }}
      />
      <InlineMentionMenu
        open={menu.isOpen}
        sections={menu.sections}
        filter={menu.filter}
        position={menu.position}
        onOpenChange={(v) => !v && menu.close()}
        onSelect={(item) => change(menu.handleSelect(item).value)}
      />
      <div onClick={() => select(references(text)[0]?.ref)}>
        <RichTextInput value={text} onChange={change} skills={[]} sources={[]} />
      </div>
      {edit && (
        <ReferenceEditor
          item={extra.find((x) => x.type === edit.kind)}
          value={edit}
          close={() => select(undefined)}
          save={(v) => {
            change(encodeReference(v))
            select(undefined)
          }}
        />
      )}
    </div>
  )
}
if (!location.search) createRoot(document.getElementById('root')!).render(<Fixture />)
if (location.search === '?full')
  void (async () => {
    const { EscapeInterruptProvider } = await import(
      '../../apps/electron/src/renderer/context/EscapeInterruptContext'
    )
    const { FreeFormInput } = await import(
      '../../apps/electron/src/renderer/components/app-shell/input/FreeFormInput'
    )
    const { AppShellProvider } = await import('../../apps/electron/src/renderer/context/AppShellContext')
    const { TooltipProvider } = await import('@radix-ui/react-tooltip')
    const { DismissibleLayerProvider } = await import(
      '../../apps/electron/src/renderer/context/DismissibleLayerContext'
    )
    const { sessionMetaMapAtom } = await import('../../apps/electron/src/renderer/atoms/sessions')
    const { getDefaultStore } = await import('jotai')
    const sessions = ['current', 'archived', 'other'].map((id) => ({
      id,
      workspaceId: 'fixture',
      name: id === 'other' ? '项目方案' : id,
      isArchived: id === 'archived',
    }))
    getDefaultStore().set(sessionMetaMapAtom, new Map(sessions.map((x) => [x.id, x])))
    const ctx = {
      activeWorkspaceId: 'fixture',
      workspaces: [{ id: 'fixture', slug: 'fixture', name: 'Fixture', rootPath: '/tmp/fixture' }],
      llmConnections: [
        {
          slug: 'demo',
          name: 'Mock',
          providerType: 'pi_compat',
          isAuthenticated: true,
          models: [{ id: 'astra', name: 'Astra', thinkingLevels: ['low', 'high'] }],
        },
      ],
      sessionStatuses: [],
      pendingPermissions: new Map(),
      pendingCredentials: new Map(),
      sessionOptions: new Map(),
      getDraft: () => '',
    }
    const el = document.createElement('div')
    el.style.cssText = 'position:fixed;bottom:40px;width:600px;left:80px'
    document.body.appendChild(el)
    createRoot(el).render(
      <TooltipProvider>
        <DismissibleLayerProvider>
          <EscapeInterruptProvider>
            <AppShellProvider value={ctx as any}>
              <FreeFormInput
                currentModel="astra"
                currentConnection="demo"
                sessionId="current"
                workspaceId="fixture"
                onModelChange={() => {}}
                onSubmit={(text) => {
                  ;(window as any).sent = text
                }}
              />
            </AppShellProvider>
          </EscapeInterruptProvider>
        </DismissibleLayerProvider>
      </TooltipProvider>,
    )
  })()
