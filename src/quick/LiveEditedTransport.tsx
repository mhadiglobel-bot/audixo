import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { playProject } from '../editor/audioEngine'
import type { AudioProject } from '../editor/types'
import { formatTime } from '../editor/utils'

export type LivePreviewHandle = { play: () => void; pause: () => void }
type Props = {
  revision: string
  source: string
  duration: number
  project: () => { project: AudioProject; buffers: Map<string, AudioBuffer> }
  onStart: () => void
}
type Playback = Awaited<ReturnType<typeof playProject>>

/** Audition the current edits with the Studio playback graph; never generate a WAV preview. */
export const LiveEditedTransport = forwardRef<LivePreviewHandle, Props>(function LiveEditedTransport({ revision, source, duration, project, onStart }, handle) {
  const latest = useRef({ duration, project, onStart })
  latest.current = { duration, project, onStart }
  const playback = useRef<Playback | null>(null)
  const anchor = useRef(0)
  const position = useRef(0)
  const running = useRef(false)
  const sequence = useRef(0)
  const queue = useRef<Promise<void>>(Promise.resolve())
  const frame = useRef(0)
  const restartTimer = useRef(0)
  const muted = useRef(false)
  const [status, setStatus] = useState<'ready' | 'starting' | 'playing' | 'error'>('ready')
  const [time, setTime] = useState(0)
  const [isMuted, setMuted] = useState(false)
  // Web Audio output gain can be muted without interrupting the playback clock.
  const volume = useRef<GainNode | null>(null)

  const currentTime = useCallback(() => {
    const current = playback.current
    return current ? Math.min(latest.current.duration, anchor.current + Math.max(0, current.ctx.currentTime - current.startCtxTime)) : position.current
  }, [])

  const stopGraph = useCallback(() => {
    cancelAnimationFrame(frame.current)
    const previous = playback.current
    playback.current = null
    volume.current = null
    if (previous) return previous.stop()
    return Promise.resolve()
  }, [])

  const pause = useCallback(() => {
    running.current = false
    ++sequence.current
    clearTimeout(restartTimer.current)
    position.current = currentTime()
    setTime(position.current)
    setStatus('ready')
    void stopGraph()
  }, [currentTime, stopGraph])

  const start = useCallback((at?: number) => {
    clearTimeout(restartTimer.current)
    running.current = true
    const next = at ?? currentTime()
    const duration = latest.current.duration
    const from = next >= duration - .005 ? 0 : Math.max(0, Math.min(next, duration))
    const id = ++sequence.current
    position.current = from
    setTime(from)
    if (!playback.current) setStatus('starting')
    latest.current.onStart()
    // Keep one pending graph build; superseded slider updates never build their own graph.
    const previous = stopGraph()
    queue.current = queue.current.catch(() => undefined).then(async () => {
      await previous
      if (id !== sequence.current || !running.current) return
      try {
        const input = latest.current.project()
        const current = await playProject({
          ...input, fromTime: from, outputMuted: muted.current,
          onEnded: () => {
            if (id !== sequence.current) return
            running.current = false
            position.current = latest.current.duration
            setTime(position.current)
            setStatus('ready')
            void stopGraph()
          },
        })
        if (id !== sequence.current || !running.current) { await current.stop(); return }
        playback.current = current
        volume.current = current.output
        volume.current.gain.value = muted.current ? 0 : 1
        anchor.current = from
        setStatus('playing')
        let last = 0
        const tick = (now: number) => {
          if (playback.current !== current || id !== sequence.current) return
          if (now - last >= 38) { last = now; position.current = currentTime(); setTime(position.current) }
          frame.current = requestAnimationFrame(tick)
        }
        frame.current = requestAnimationFrame(tick)
      } catch {
        if (id !== sequence.current) return
        running.current = false
        setStatus('error')
      }
    })
  }, [currentTime, stopGraph])

  useImperativeHandle(handle, () => ({ play: () => start(), pause }), [start, pause])
  useEffect(() => {
    if (!running.current) {
      position.current = Math.min(position.current, latest.current.duration)
      setTime(position.current)
      return
    }
    const timer = window.setTimeout(() => start(), 95)
    restartTimer.current = timer
    return () => window.clearTimeout(timer)
  }, [revision, start])
  useEffect(() => {
    position.current = 0
    setTime(0)
    setStatus('ready')
    muted.current = false
    setMuted(false)
    return () => {
      running.current = false
      ++sequence.current
      clearTimeout(restartTimer.current)
      void stopGraph()
    }
  }, [source, stopGraph])

  const seek = (seconds: number) => {
    const target = Math.max(0, Math.min(duration, seconds))
    position.current = target
    setTime(target)
    if (running.current) {
      clearTimeout(restartTimer.current)
      restartTimer.current = window.setTimeout(() => start(target), 75)
    }
  }
  const active = status === 'playing' || status === 'starting'
  return <div className="ax69-transport ax69-transport-edited ax108-live-preview" data-preview-status={status}>
    <div className="ax69-transport-main">
      <button type="button" className="ax69-play" aria-label={`${active?'Pause':'Play'} edited audio`} onClick={()=>active?pause():start()}>
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">{active?<path d="M8 5h3v14H8zm5 0h3v14h-3z"/>:<path d="m9 5 11 7-11 7z"/>}</svg>
      </button>
      <div className="ax69-transport-meter"><input type="range" min={0} max={Math.max(.01,duration)} step=".01" value={Math.min(time,duration)} onChange={e=>seek(Number(e.currentTarget.value))} aria-label="Seek edited audio" style={{'--ax69-progress':(Math.min(1,time/Math.max(.01,duration))*100)+'%'} as CSSProperties}/><div className="ax69-transport-time"><span>{formatTime(time)}</span><span>{formatTime(duration)}</span></div></div>
      <button type="button" className={`ax69-mute ${isMuted?'is-muted':''}`} aria-label={`${isMuted?'Unmute':'Mute'} edited audio`} onClick={()=>{muted.current=!muted.current;setMuted(muted.current);if(volume.current)volume.current.gain.value=muted.current?0:1}}>{isMuted?'◌':'♪'}</button>
      <span className="ax108-preview-tag" aria-label="Live effects">LIVE</span>
    </div>
    {status==='starting'&&<small role="status" className="ax69-player-error">Starting playback…</small>}
    {status==='error'&&<small role="status" className="ax69-player-error">Preview could not start. Press Play again to retry.</small>}
  </div>
})
