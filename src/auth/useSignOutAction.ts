import { useLayoutEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from './useAuth'
import { classifyAuthError } from './auth.service'
import type { AuthError } from './auth.types'

/** Shared logout feedback; old page callbacks cannot navigate a newer identity. */
export function useSignOutAction() {
  const { currentUser, signingOut, signOut } = useAuth()
  const userId = currentUser?.id ?? null
  const navigate = useNavigate()
  const [renderOwner, setRenderOwner] = useState({ userId, generation: 0 })
  const identityChanged = renderOwner.userId !== userId
  if (identityChanged) setRenderOwner({ userId, generation: renderOwner.generation + 1 })
  const owner = useRef(renderOwner)
  const mounted = useRef(false)
  const running = useRef(false)
  const [failure, setFailure] = useState<{ ownerId: string | null; generation: number; error: AuthError } | null>(null)

  useLayoutEffect(() => {
    mounted.current = true
    owner.current = renderOwner
    return () => { mounted.current = false }
  }, [renderOwner])

  async function handleSignOut() {
    if (running.current || signingOut) return
    running.current = true
    const generation = owner.current.generation
    setFailure(null)
    try {
      await signOut()
      if (mounted.current && generation === owner.current.generation) {
        navigate('/login', { replace: true })
      }
    } catch (cause) {
      const error = classifyAuthError(cause)
      if (error.code !== 'SUPERSEDED' && mounted.current && generation === owner.current.generation) {
        setFailure({ ownerId: userId, generation, error })
      }
    } finally {
      running.current = false
    }
  }

  return {
    signingOut,
    handleSignOut,
    logoutError: !identityChanged && failure?.ownerId === userId && failure.generation === renderOwner.generation
      ? `Sign-out was not confirmed. ${failure.error.message}` : null,
  }
}
