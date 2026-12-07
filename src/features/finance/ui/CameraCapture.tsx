/**
 * Smart Scan camera capture (task §3-4).
 * Explicit, user-initiated camera experience: permission is requested ONLY
 * when the user clicks "Open camera". Live preview, capture, retake/accept,
 * and full track cleanup on every exit path (capture, cancel, unmount).
 * Never silently falls back to the file picker.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '../../../components/ui/Button'

export interface CameraCaptureProps {
  /** Called with the captured image once the user accepts it. */
  onCapture: (file: File) => void
  onCancel: () => void
}

type CameraState =
  | { kind: 'requesting' }
  | { kind: 'live' }
  | { kind: 'captured'; dataUrl: string }
  | { kind: 'denied'; message: string }
  | { kind: 'unavailable'; message: string }

/**
 * Requests the user's camera (video only) and manages the stream lifecycle.
 * All tracks are stopped on capture acceptance, cancellation and unmount.
 */
export function CameraCapture({ onCapture, onCancel }: CameraCaptureProps) {
  const [state, setState] = useState<CameraState>({ kind: 'requesting' })
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
  }, [])

  const startCamera = useCallback(async () => {
    // Unsupported browser / insecure context: explicit fallback message,
    // NOT a silent switch to the file picker.
    if (!navigator.mediaDevices?.getUserMedia) {
      setState({
        kind: 'unavailable',
        message:
          'Your browser does not support camera access here. Please use the Choose file button instead, or open Homi over HTTPS (https://) in a modern browser to use the camera.',
      })
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
      streamRef.current = stream
      setState({ kind: 'live' })
      // Attach the stream after the video element mounts.
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          videoRef.current.play().catch(() => {})
        }
      })
    } catch (error) {
      const name = error instanceof DOMException ? error.name : 'unknown'
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        setState({
          kind: 'denied',
          message:
            'Camera permission was denied. To enable it, open your browser settings, allow camera access for this site, then tap Open camera again. You can also use the Choose file button instead.',
        })
      } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
        setState({
          kind: 'unavailable',
          message: 'No camera was found on this device. Please use the Choose file button instead.',
        })
      } else if (name === 'NotReadableError') {
        setState({
          kind: 'unavailable',
          message: 'The camera is already in use by another application. Close it and try again.',
        })
      } else {
        setState({
          kind: 'unavailable',
          message: 'The camera could not be opened. Please use the Choose file button instead.',
        })
      }
    }
  }, [])

  // Request permission only on mount (i.e. after the user clicked Open camera).
  // startCamera resolves asynchronously; the deferred microtask keeps the
  // effect body free of synchronous setState.
  useEffect(() => {
    let cancelled = false
    const run = async () => {
      await Promise.resolve()
      if (!cancelled) void startCamera()
    }
    void run()
    return () => {
      cancelled = true
      stopStream()
    }
  }, [startCamera, stopStream])

  const capturePhoto = () => {
    const video = videoRef.current
    if (!video || video.videoWidth === 0) return
    const canvas = canvasRef.current ?? document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    canvas.getContext('2d')?.drawImage(video, 0, 0)
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92)
    stopStream() // camera stops the moment the photo is taken
    setState({ kind: 'captured', dataUrl })
  }

  const acceptPhoto = async () => {
    const captured = state.kind === 'captured' ? state : null
    if (!captured) return
    stopStream()
    const blob = await (await fetch(captured.dataUrl)).blob()
    const file = new File([blob], `camera-capture-${Date.now()}.jpg`, { type: 'image/jpeg' })
    onCapture(file)
  }

  const retake = () => {
    setState({ kind: 'requesting' })
    void startCamera()
  }

  if (state.kind === 'denied' || state.kind === 'unavailable') {
    return (
      <div className="rounded-card border border-[#B87961]/50 bg-[#F3E4DC] p-3" role="alert">
        <p className="text-sm font-semibold text-[#B87961]">
          {state.kind === 'denied' ? 'Camera permission denied' : 'Camera unavailable'}
        </p>
        <p className="mt-1 text-xs text-forest/70">{state.message}</p>
        <div className="mt-2 flex gap-2">
          {state.kind === 'denied' && (
            <Button type="button" variant="secondary" onClick={() => void startCamera()}>
              Try camera again
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </div>
    )
  }

  if (state.kind === 'captured') {
    return (
      <div className="rounded-card border border-[#A99A88]/40 bg-[#F7F4ED] p-3">
        <p className="text-sm font-semibold text-forest">Photo captured</p>
        <img src={state.dataUrl} alt="Captured receipt preview" className="mt-2 max-h-48 w-auto rounded-control" />
        <div className="mt-3 flex gap-2">
          <Button type="button" onClick={() => void acceptPhoto()}>
            Use photo
          </Button>
          <Button type="button" variant="secondary" onClick={retake}>
            Retake
          </Button>
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-card border border-[#A99A88]/40 bg-[#F7F4ED] p-3">
      <p className="text-sm font-semibold text-forest">Take a receipt photo</p>
      {state.kind === 'requesting' ? (
        <p className="mt-2 text-sm text-forest/70">Requesting camera permission…</p>
      ) : (
        <video ref={videoRef} className="mt-2 w-full rounded-control" autoPlay playsInline muted aria-label="Live camera preview" />
      )}
      <div className="mt-3 flex gap-2">
        <Button type="button" onClick={capturePhoto} disabled={state.kind !== 'live'}>
          Take photo
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            stopStream()
            onCancel()
          }}
        >
          Cancel
        </Button>
      </div>
      <p className="mt-2 text-xs text-forest/50">
        Your camera stays active only while this preview is open. Nothing is uploaded until you use the photo.
      </p>
    </div>
  )
}
