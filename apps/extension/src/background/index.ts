import { expire } from '../services/vault'
chrome.runtime.onStartup.addListener(() => void expire())
chrome.runtime.onInstalled.addListener(() => void expire())
chrome.alarms.onAlarm.addListener(({ name }) => {
  if (name === 'expire') void expire()
})
chrome.windows.onRemoved.addListener(async (id) => {
  if ((await chrome.storage.session.get('editor')).editor === id)
    await chrome.storage.session.remove('editor')
})
void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
