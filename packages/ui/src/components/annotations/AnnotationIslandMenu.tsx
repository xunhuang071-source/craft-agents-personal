import * as React from 'react'
import { OverlayPortalContext, OVERLAY_ANNOTATION_ESCAPE } from '../../lib/overlay-portal-context'
import * as ReactDOM from 'react-dom'
import { Camera, CornerDownRight } from 'lucide-react'
import {
  Island,
  IslandContentView,
  IslandFollowUpContentView,
  type IslandTransitionConfig,
} from '../ui'
import { cn } from '../../lib/utils'
import { clampIslandAnchorX, getDefaultIslandWidthEstimate } from './island-motion'
import { useTranslation } from 'react-i18next'

export { flushChatDrafts } from './chat-draft'

export type AnnotationIslandView = 'compact' | 'confirm-follow-up'
export type AnnotationIslandMode = 'edit' | 'view'

export interface AnnotationIslandMenuProps {
  anchor: { x: number; y: number } | null
  sourceKey: string
  replayNonce: number
  isVisible: boolean
  /** Render via React portal to document.body (default). Disable inside modal/dialog contexts. */
  usePortal?: boolean
  activeView: AnnotationIslandView
  mode: AnnotationIslandMode
  draft: string
  followUpContext?: React.ReactNode
  onDraftChange: (next: string) => void
  onShutter?: () => void
  onOpenFollowUp: () => void
  onOutsidePress?: () => void
  onCancel: () => void
  onRequestBack?: () => boolean
  onRequestEdit: () => void
  onSubmit: (value: string) => void
  onSubmitAndSend?: (value: string) => void
  onDelete?: () => void
  sendMessageKey?: 'enter' | 'cmd-enter'
  transitionConfig: IslandTransitionConfig
  onExitComplete?: () => void
  zIndex?: React.CSSProperties['zIndex']
  overlayZIndex?: React.CSSProperties['zIndex']
}

export function AnnotationIslandMenu({
  anchor,
  sourceKey,
  replayNonce,
  isVisible,
  activeView,
  mode,
  draft,
  followUpContext,
  onDraftChange,
  onShutter,
  onOpenFollowUp,
  onOutsidePress,
  onCancel,
  onRequestBack,
  onRequestEdit,
  onSubmit,
  onSubmitAndSend,
  onDelete,
  sendMessageKey = 'enter',
  transitionConfig,
  onExitComplete,
  zIndex = 'var(--z-island, 400)',
  overlayZIndex,
  usePortal = true,
}: AnnotationIslandMenuProps) {
  const { t } = useTranslation()
  const overlayPortal = React.useContext(OverlayPortalContext)
  const menuRef = React.useRef<HTMLDivElement>(null)
  const [activeViewSize, setActiveViewSize] = React.useState<{ width: number; height: number } | null>(null)

  React.useEffect(() => {
    if (!overlayPortal || !isVisible) return
    const handleEscape = (event: Event) => {
      if (event.defaultPrevented) return
      if (!onRequestBack?.()) onCancel()
      event.preventDefault()
    }
    overlayPortal.addEventListener(OVERLAY_ANNOTATION_ESCAPE, handleEscape)
    return () => overlayPortal.removeEventListener(OVERLAY_ANNOTATION_ESCAPE, handleEscape)
  }, [overlayPortal, isVisible, onRequestBack, onCancel])

  // Keep blocker behind the island menu when consumers pass a custom numeric zIndex
  // (for example TurnCard uses zIndex=50). Otherwise fall back to the semantic island token.
  const resolvedOverlayZIndex = React.useMemo<React.CSSProperties['zIndex']>(() => {
    if (overlayZIndex != null) return overlayZIndex
    if (typeof zIndex === 'number') return zIndex - 1
    return 'var(--z-island-overlay, 390)'
  }, [overlayZIndex, zIndex])

  const anchorX = React.useMemo(() => {
    if (typeof window === 'undefined') return 0
    if (!anchor) return window.innerWidth / 2

    const width = activeViewSize?.width ?? getDefaultIslandWidthEstimate()
    return clampIslandAnchorX(anchor.x, width)
  }, [anchor, activeViewSize])

  if (!anchor) return null

  const menuNode = (
    <div
      ref={menuRef}
      data-ca-annotation-island="true"
      data-ca-island-visible={isVisible ? 'true' : 'false'}
      className={activeView === 'compact' ? 'fixed select-none' : 'fixed'}
      style={{
        zIndex,
        left: anchorX,
        top: Math.min(window.innerHeight - 8, Math.max(anchor.y, (activeViewSize?.height ?? 40) + 52)),
        transform: 'translate(-50%, -100%)',
      }}
    >
      <Island
        key={sourceKey}
        activeViewId={activeView}
        radius={12}
        className="border-border/40 bg-background/75 backdrop-blur-xl backdrop-saturate-150 shadow-strong"
        onActiveViewSizeChange={setActiveViewSize}
        isVisible={isVisible}
        onExitComplete={onExitComplete}
        replayEntryKey={`${sourceKey}:${replayNonce}`}
        replayOnVisible={activeView === 'compact' ? 'auto' : 'always'}
        transitionConfig={activeView === 'compact'
          ? { ...transitionConfig, duration: 0.15, entryDistancePx: 5, entryStartScale: 0.92, blurPx: 0 }
          : transitionConfig}
        dialogBehavior="back-or-close"
        onRequestBack={onRequestBack}
        onOutsidePress={onOutsidePress}
        onRequestClose={onCancel}
        overlayZIndex={resolvedOverlayZIndex}
      >
        <IslandContentView id="compact" anchorX="center" anchorY="bottom">
          <div className="p-1 flex items-center gap-1">
            <button
              type="button"
              onClick={onOpenFollowUp}
              className={cn(
                'h-[30px] px-2.5 rounded-[8px] text-[13px] font-medium inline-flex items-center gap-1.5',
                'text-foreground/85 hover:text-foreground hover:bg-foreground/5',
                'focus:outline-none focus-visible:ring-1 focus-visible:ring-ring'
              )}
            >
              <CornerDownRight className="h-3.5 w-3.5" />
              <span>{t('chat.followUp')}</span>
            </button>
            {onShutter && <button type="button" onClick={onShutter} className="h-[30px] px-2.5 rounded-[8px] text-[13px] font-medium inline-flex items-center gap-1.5 text-foreground/85 hover:text-foreground hover:bg-foreground/5 focus-visible:ring-1 focus-visible:ring-ring">
              <Camera className="size-3.5"/>{t('shutter.label',{defaultValue:'快门'})}
            </button>}
          </div>
        </IslandContentView>

        <IslandFollowUpContentView
          id="confirm-follow-up"
          mode={mode}
          value={draft}
          onValueChange={onDraftChange}
          onCancel={onCancel}
          onRequestEdit={onRequestEdit}
          onSubmit={onSubmit}
          onSubmitAndSend={onSubmitAndSend}
          onDelete={onDelete}
          title={t('chat.followUp')}
          context={followUpContext}
          submitLabel={t('common.save')}
          placeholder={t('chat.annotationPlaceholder')}
          maxInputHeight={320}
          sendMessageKey={sendMessageKey}
          lockScroll
          blockOutsideInteraction
        />
      </Island>
    </div>
  )

  return overlayPortal || usePortal ? ReactDOM.createPortal(menuNode, overlayPortal ?? document.body) : menuNode
}
