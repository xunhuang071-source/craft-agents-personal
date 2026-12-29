import { useState, useEffect, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import type { UpdateInfo } from '../../shared/types'
import { PI_CHANGELOG } from '../../shared/pi-sdk-update'

// App and Settings both subscribe in the same window.
let notifiedVersion: string | undefined

export function useUpdateChecker() {
  const { t } = useTranslation()
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null)

  useEffect(() => {
    let active = true
    let receivedEvent = false
    let latest: UpdateInfo | undefined
    async function receive(info: UpdateInfo) {
      if (!active) return
      latest = info
      setUpdateInfo(info)
      const version = info.latestVersion
      // Manual checks show a native dialog even if the user dismissed the startup notice.
      if (info.manual || info.error || !info.available || !version) return
      const dismissed = await window.electronAPI.getDismissedUpdateVersion().catch(() => null)
      if (!active || latest !== info || dismissed === version || notifiedVersion === version) return
      notifiedVersion = version
      toast.info(t('toast.updateReady', { version }), {
        id: 'pi-sdk-update',
        duration: 10000,
        action: {
          label: t('settings.about.sdkChanges'),
          onClick: () => void window.electronAPI.openUrl(PI_CHANGELOG),
        },
        onDismiss: () => { void window.electronAPI.dismissUpdate(version) },
      })
    }
    const unsubscribe = window.electronAPI.onUpdateAvailable(info => {
      receivedEvent = true
      void receive(info)
    })
    window.electronAPI.getUpdateInfo().then(info => {
      if (!receivedEvent) void receive(info)
    }).catch(error => console.error('[pi-sdk] Cannot read version info', error))
    return () => {
      active = false
      unsubscribe()
    }
  }, [t])

  const checkForUpdates = useCallback(async () => {
    try {
      setUpdateInfo(await window.electronAPI.checkForUpdates())
    } catch {
      toast.error(t('toast.failedToCheckUpdates'))
    }
  }, [t])

  return { updateInfo, checkForUpdates }
}
