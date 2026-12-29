import { PI_CHANGELOG } from '../shared/pi-sdk-update'
import { i18n } from '@craft-agent/shared/i18n'
import { app, net, dialog, shell } from 'electron'
import { join } from 'node:path'
import { getAppVersion } from '@craft-agent/shared/version'
import { RPC_CHANNELS, type UpdateInfo } from '../shared/types'
import type { EventSink } from '@craft-agent/server-core/transport'
import { autoUpdateLog } from './logger'
import { createSdkChecker, SDK_VERSION } from './pi-sdk-update'

let manualCheck: Promise<UpdateInfo> | undefined
let published: UpdateInfo | undefined
let eventSink: EventSink | null = null
let checker: ReturnType<typeof createSdkChecker> | undefined

function sdkChecker() {
  return checker ??= createSdkChecker({
    currentVersion: getAppVersion(),
    cacheFile: join(app.getPath('userData'), 'pi-sdk-latest.json'),
    request: (url, init) => net.fetch(url, init),
    log: (message, details) => autoUpdateLog.info(message, details),
  })
}

export function setAutoUpdateEventSink(sink: EventSink): void {
  eventSink = sink
}

export function getUpdateInfo(): UpdateInfo {
  return published ?? { currentVersion: getAppVersion(), sdkVersion: SDK_VERSION, latestVersion: null, available: false }
}

function publish(info: UpdateInfo) {
  published = info
  eventSink?.(RPC_CHANNELS.update.AVAILABLE, { to: 'all' }, info)
  return info
}

async function showResult(info: UpdateInfo) {
  const title = info.error ? 'toast.failedToCheckUpdates' : info.available ? 'toast.updateReady' : 'toast.upToDate'
  const lines = [`Pi SDK ${info.sdkVersion}`]
  if (info.latestVersion) {
    const cached = info.error ? ` · ${i18n.t('settings.about.sdkCached')}` : ''
    lines.push(`${i18n.t('settings.about.sdkLatest')}  ${info.latestVersion}${cached}`)
  }
  const result = await dialog.showMessageBox({
    type: info.error ? 'warning' : 'info',
    message: i18n.t(title, { version: info.latestVersion ?? '' }),
    detail: lines.join('\n'),
    buttons: [i18n.t('common.ok'), i18n.t('settings.about.sdkChanges')],
    cancelId: 0,
  })
  if (result.response === 1) await shell.openExternal(PI_CHANGELOG)
}

export function checkForUpdates(): Promise<UpdateInfo> {
  manualCheck ??= sdkChecker().check(true).then(result => {
    const info = publish({ ...result, manual: true })
    // The RPC completes without waiting for the user to close the dialog.
    void showResult(info).catch(error => autoUpdateLog.warn('Pi SDK dialog failed', String(error)))
    return info
  }).finally(() => { manualCheck = undefined })
  return manualCheck
}

export async function checkForUpdatesOnLaunch() {
  const info = await sdkChecker().check(false)
  // An overlapping explicit check owns the notification.
  if (!manualCheck && !published?.manual) publish(info)
}
