import React from 'react'
import { createRoot } from 'react-dom/client'
import { initReactI18next } from 'react-i18next'
import { setupI18n } from '../../packages/shared/src/i18n/setupI18n'
import { ActionRegistryProvider, useAction } from '@/actions'
import { FocusButton } from '@/components/app-shell/FocusButton'
import { TooltipProvider } from '@craft-agent/ui'
import '@/index.css'
function Fixture() {
  const [active, set] = React.useState(location.search === '?active')
  const toggle = () => set(v => !v)
  useAction('view.toggleFocusMode', toggle)
  return <div style={{ padding:12,display:'flex',justifyContent:'end' }}><FocusButton active={active} toggle={toggle}/></div>
}
setupI18n([initReactI18next]).changeLanguage('zh-CN').then(() => {
  createRoot(document.getElementById('root')!).render(<ActionRegistryProvider><TooltipProvider><Fixture/></TooltipProvider></ActionRegistryProvider>)
})
