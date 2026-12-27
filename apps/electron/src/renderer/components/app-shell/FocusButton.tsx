import { motion, useReducedMotion } from 'motion/react'
import { useTranslation } from 'react-i18next'
import { Tooltip, TooltipContent, TooltipTrigger } from '@craft-agent/ui'
import { useHotkeyLabel } from '@/actions'
import { TopBarButton } from '../ui/TopBarButton'

const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const

export function FocusButton({ active, toggle }: { active: boolean; toggle: () => void }) {
  const { t } = useTranslation()
  const label = t(active ? 'menu.focusReturn' : 'menu.focusStart')
  const hotkey = useHotkeyLabel('view.toggleFocusMode')
  const reduced = useReducedMotion()
  const distance = active ? 3.375 : 4.625
  const radius = active ? 2.25 : 1.25
  const duration = reduced ? 0 : 0.32

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <TopBarButton onClick={toggle} aria-label={label} aria-pressed={active} className="h-[26px] w-[26px] rounded-lg">
          <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4 text-foreground/50" fill="currentColor">
            {corners.map(([x, y], i) => (
              <motion.circle key={i} initial={false}
                animate={{ cx: 8 + x * distance, cy: 8 + y * distance, r: active ? 0.875 : 1.5, opacity: active ? 0.35 : 1 }}
                transition={{ duration, ease: 'easeInOut' }} />
            ))}
            <motion.circle cx={8} cy={8} initial={false} animate={{ r: radius }}
              transition={{ duration, ease: [0.28, 0.04, 0.35, 1.24] }} />
          </svg>
        </TopBarButton>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label} {hotkey}</TooltipContent>
    </Tooltip>
  )
}
