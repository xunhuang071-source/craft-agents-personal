import { PlatformProvider } from '@craft-agent/ui'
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
    readFileDataUrl: async (path:string) => (window as any).images[path],
    storeAttachment: async (owner:string, file:any) => { (window as any).crops.push({owner,file});return {storedPath:'/test/'+owner+'/'+file.name} },
    readFile: async () => (window as any).testMarkdown,
    sessionCommand: async (_id:string,command:any) => {
      if(command?.type==='updateAnnotation' && command.patch?.meta?.followUp?.lastSentAt && (window as any).fixtureSent) (window as any).fixtureSent.add(command.annotationId)
    },
    readPreferences: async () => ({}),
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
if (location.search === '?full' || location.search === '?reading')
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
    const reading = location.search === '?reading'
    const { ChatDisplay } = reading
      ? await import('../../apps/electron/src/renderer/components/app-shell/ChatDisplay')
      : ({} as any)
    if (reading) el.style.cssText = 'position:fixed;inset:0'
    const { NavigationContext } = await import('../../apps/electron/src/renderer/contexts/NavigationContext')
    const { ThemeProvider } = await import('../../apps/electron/src/renderer/context/ThemeContext')
    const { FocusProvider } = await import('../../apps/electron/src/renderer/context/FocusContext')
    const {imagePayload,deliveredFiles}=await import('../../apps/electron/src/renderer/components/app-shell/ImageNotes')
    Object.assign(window,{imagePayload,deliveredFiles,fixtureSent:new Set()})
    function ReadingFixture() {
      const [id, switchTo] = React.useState('A')
      const [count, grow] = React.useState(60)
      const [draft, edit] = React.useState('')
      const [query, findText] = React.useState('')
      Object.assign(window, { switchTo, grow, findText })
      const [notes, setNotes] = React.useState(0)
      Object.assign(window, { setNotes })
      const lines = Array.from({ length: notes }, (_, i) => `段落${i + 1}原文内容`)
      const messages =
        notes===-2 ? [{id:'picture',role:'assistant',timestamp:2001,content:(window as any).imageText}] : notes === -1
          ? [
              {
                id: 'preview',
                role: 'assistant',
                timestamp: 2001,
                content: '文档\n\n```markdown-preview\n{"src":"/tmp/example.md"}\n```',
              },
            ]
          : notes
            ? [
                {
                  id: 'answer',
                  role: 'assistant',
                  timestamp: 2000,
                  content: lines.join('\n\n'),
                  annotations: lines.map((exact, i) => ({
                    id: `note${i}`,
                    createdAt: i + 1,
                    schemaVersion: 1,
                    intent: 'comment',
                    body: [{ type: 'note', text: `意见${i + 1}` + (i<2 ? "" : "，请补充这一段的实施路径和验证依据，避免与前面的内容重复。") }],
                    target: {
                      source: { messageId: 'answer', sessionId: id },
                      selectors: [{ type: 'text-quote', exact, prefix: '', suffix: '' }, ...(i===0 ? [{type:'text-position',start:0,end:exact.length}] : [])],
                    },
                    style: { color: 'yellow' },
                  })),
                },
              ]
            : Array.from({ length: count }, (_, i) => ({
                id: id + i,
                role: 'user',
                content: `${id} 消息 ${i} 测试长对话`,
                timestamp: 1000 + i,
              }))
      return (
        <ChatDisplay
          searchQuery={query}
          session={{
            id,
            workspaceId: 'fixture',
            messages,
            isProcessing: false,
            model: 'astra',
            llmConnection: 'demo',
          }}
          workspaceId="fixture"
          currentModel="astra"
          onSendMessage={(text: string, _a: unknown, _b: unknown, anchors?: string) => {
            Object.assign(window, { sent: text, anchors, sentFiles:_a })
            grow(count + 1)
          }}
          onInputChange={edit}
          inputValue={draft}
          onOpenFile={() => {}}
          onOpenUrl={() => {}}
          onModelChange={() => {}}
        />
      )
    }
    createRoot(el).render(
      <TooltipProvider>
        <DismissibleLayerProvider>
          <EscapeInterruptProvider>
            <AppShellProvider value={ctx as any}>
              {reading ? (
                <NavigationContext.Provider value={{ navigate: () => {} } as any}>
                  <ThemeProvider>
                    <FocusProvider>
                      <PlatformProvider actions={{ onReadFileDataUrl: (path:string)=>(window as any).electronAPI.readFileDataUrl(path), onReadFile: async () => (window as any).testMarkdown }}>
                        <ReadingFixture />
                      </PlatformProvider>
                    </FocusProvider>
                  </ThemeProvider>
                </NavigationContext.Provider>
              ) : (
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
              )}
            </AppShellProvider>
          </EscapeInterruptProvider>
        </DismissibleLayerProvider>
      </TooltipProvider>,
    )
  })()
