const STORAGE_KEY = 'ldxp.taskSounds.v1'
const VERSION = 1
const MAX_KEYS = 256
const COOLDOWN_MS = 650
const UNLOCK_MS = 500

// 两次轻触：上行五度、小幅回落、下行四度。换音时振幅为零。
const NOTES = {
  success: [523.25, 783.99],
  partial: [587.33, 523.25],
  failure: [440, 329.63],
}

function scheduleTone(context, oscillator, gain, [first, second]) {
  const start = context.currentTime
  oscillator.type = 'sine'
  oscillator.frequency.setValueAtTime(first, start)
  oscillator.frequency.setValueAtTime(second, start + 0.2)
  const volume = gain.gain
  volume.setValueAtTime(0, start)
  volume.linearRampToValueAtTime(0.035, start + 0.018)
  volume.linearRampToValueAtTime(0.009, start + 0.10)
  volume.linearRampToValueAtTime(0, start + 0.18)
  volume.setValueAtTime(0, start + 0.2)
  volume.linearRampToValueAtTime(0.03, start + 0.22)
  volume.linearRampToValueAtTime(0.008, start + 0.36)
  volume.linearRampToValueAtTime(0, start + 0.5)
  oscillator.connect(gain)
  gain.connect(context.destination)
  oscillator.start(start)
  oscillator.stop(start + 0.5)
}

function readPreference(raw) {
  if (raw === null) return { enabled: false, persisted: true }
  try {
    const value = JSON.parse(raw)
    if (value?.version === VERSION && typeof value.enabled === 'boolean') {
      return { enabled: value.enabled, persisted: true }
    }
  } catch { /* 损坏的存档不自动修写，更不默认开启。 */ }
  return { enabled: false, persisted: false }
}

export function createTaskSoundController({ window: host = globalThis.window, now = () => performance.now() } = {}) {
  const listeners = new Set()
  const completed = new Set()
  const doc = host?.document
  const hidden = () => doc?.hidden || doc?.visibilityState === 'hidden'
  let preference = null
  let mounts = 0
  let context = null
  let voice = null
  let generation = 0
  let nextPlay = -Infinity

  function getTaskSoundPreference() {
    if (!preference) {
      try {
        preference = readPreference(host.localStorage.getItem(STORAGE_KEY))
      } catch {
        preference = { enabled: false, persisted: false }
      }
      Object.freeze(preference)
    }
    return preference
  }

  function releaseVoice(stop = true) {
    if (!voice) return
    const { oscillator, gain } = voice
    voice = null
    oscillator.onended = null
    if (stop) {
      try { oscillator.stop() } catch { /* 可能尚未 start。 */ }
    }
    try { oscillator.disconnect() } catch {}
    try { gain?.disconnect() } catch {}
  }

  function silence() {
    generation++
    releaseVoice()
  }

  function play(outcome, preview = false) {
    try {
      if (context?.state !== 'running') return false
      const time = now()
      if (time < nextPlay) return false
      releaseVoice()
      const oscillator = context.createOscillator()
      voice = { oscillator, preview }
      voice.gain = context.createGain()
      oscillator.onended = () => {
        if (voice?.oscillator === oscillator) releaseVoice(false)
      }
      scheduleTone(context, oscillator, voice.gain, NOTES[outcome])
      nextPlay = time + COOLDOWN_MS
      return true
    } catch {
      releaseVoice()
      return false
    }
  }

  // 构造和 resume 都在手势栈的首个 await 之前。只有主动试听能等解锁后发声。
  async function unlock(preview = false) {
    const ticket = ++generation
    let timeout
    try {
      if (hidden()) return false
      if (!context || context.state === 'closed') {
        const AudioContext = host?.AudioContext || host?.webkitAudioContext
        if (!AudioContext) return false
        const audio = new AudioContext()
        context = audio
        audio.onstatechange = () => {
          if (context === audio && audio.state !== 'running') silence()
        }
      }
      if (context.state !== 'running') {
        releaseVoice()
        // resume 可能挂起到下一次手势；后台计时器也可能被浏览器冻结。
        const deadline = now() + UNLOCK_MS
        const resumed = await Promise.race([
          context.resume().then(() => true),
          new Promise(resolve => { timeout = setTimeout(() => resolve(false), UNLOCK_MS) }),
        ])
        if (!resumed || now() > deadline) return false
      }
      if (ticket !== generation || hidden() || context.state !== 'running') return false
      return !preview || play('success', preview)
    } catch {
      return false
    } finally {
      clearTimeout(timeout)
    }
  }

  function onGesture(event) {
    if (event.isTrusted && !event.repeat && preference.enabled && context?.state !== 'running') {
      void unlock()
    }
  }

  function bindGestures(enabled) {
    const method = enabled ? 'addEventListener' : 'removeEventListener'
    host[method]('pointerdown', onGesture, true)
    host[method]('keydown', onGesture, true)
  }

  function updatePreference({ enabled, persisted }) {
    if (!enabled) silence()
    const changed = enabled !== preference?.enabled
    if (!changed && persisted === preference.persisted) return
    preference = Object.freeze({ enabled, persisted })
    if (mounts && changed) bindGestures(enabled)
    for (const listener of listeners) listener(preference)
  }

  function setTaskSoundEnabled(enabled) {
    if (typeof enabled !== 'boolean') return Promise.resolve(false)
    let persisted = true
    try {
      host.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: VERSION, enabled }))
    } catch {
      persisted = false
    }
    updatePreference({ enabled, persisted })
    return enabled ? unlock() : Promise.resolve(true)
  }

  function notifyTaskCompletion(key, outcome = 'success') {
    if (typeof outcome !== 'string' || !Object.hasOwn(NOTES, outcome)) return false
    if (typeof key === 'string' ? !key.trim() : !Number.isFinite(key)) return false
    if (completed.has(key)) return false
    // 先消费，再检查静音、冷却和音频状态。后台也只用运行中的上下文，不排队、不解锁。
    completed.add(key)
    if (completed.size > MAX_KEYS) completed.delete(completed.values().next().value)
    return getTaskSoundPreference().enabled && play(outcome)
  }

  function onStorage(event) {
    if (event.key !== STORAGE_KEY && event.key !== null) return
    try {
      if (event.storageArea && event.storageArea !== host.localStorage) return
    } catch { return }
    updatePreference(readPreference(event.key === null ? null : event.newValue))
  }

  function onVisibility() {
    if (!hidden()) return
    // 取消待解锁的请求和试听，不打断已获授权的任务提醒。
    generation++
    if (voice?.preview) releaseVoice()
  }

  function armTaskSounds() {
    if (!host?.addEventListener) return () => {}
    if (++mounts === 1) {
      host.addEventListener('storage', onStorage)
      host.addEventListener('pagehide', silence)
      doc?.addEventListener('visibilitychange', onVisibility)
      if (getTaskSoundPreference().enabled) bindGestures(true)
    }
    let active = true
    return () => {
      if (!active) return
      active = false
      if (--mounts) return
      bindGestures(false)
      host.removeEventListener('storage', onStorage)
      host.removeEventListener('pagehide', silence)
      doc?.removeEventListener('visibilitychange', onVisibility)
      silence()
    }
  }

  return {
    getTaskSoundPreference,
    subscribeTaskSound(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    setTaskSoundEnabled,
    previewTaskSound: () => unlock(true),
    notifyTaskCompletion,
    armTaskSounds,
  }
}

export const {
  getTaskSoundPreference, subscribeTaskSound, setTaskSoundEnabled,
  previewTaskSound, notifyTaskCompletion, armTaskSounds,
} = createTaskSoundController()
