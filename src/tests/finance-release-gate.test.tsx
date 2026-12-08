import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { FinanceReleaseGate } from '../features/finance/FinanceReleaseGate'

const mounted = vi.hoisted(() => vi.fn())
const imported = vi.hoisted(() => vi.fn())
vi.mock('../features/finance/FinancePage', () => {
  imported()
  return { FinancePage: () => {
    mounted()
    return <p>Controlled Finance acceptance</p>
  } }
})

afterEach(() => { cleanup(); mounted.mockClear(); vi.unstubAllEnvs() })

describe('Finance production release gate', () => {
  it('does not mount Finance in production even when the preview flag is set', () => {
    vi.stubEnv('DEV', false)
    vi.stubEnv('VITE_FINANCE_INTEGRATION_PREVIEW', '1')
    render(<MemoryRouter><FinanceReleaseGate /></MemoryRouter>)
    expect(screen.getByText('Finance is awaiting release validation')).toBeInTheDocument()
    expect(mounted).not.toHaveBeenCalled()
    expect(imported).not.toHaveBeenCalled()
  })

  it('does not load Finance in development without explicit opt-in', () => {
    vi.stubEnv('DEV', true)
    vi.stubEnv('VITE_FINANCE_INTEGRATION_PREVIEW', '')
    render(<MemoryRouter><FinanceReleaseGate /></MemoryRouter>)
    expect(screen.getByText('Finance is awaiting release validation')).toBeInTheDocument()
    expect(mounted).not.toHaveBeenCalled()
    expect(imported).not.toHaveBeenCalled()
  })

  it('mounts Finance for an explicitly enabled production release', async () => {
    vi.stubEnv('DEV', false)
    vi.stubEnv('PROD', true)
    vi.stubEnv('VITE_HOMI_RELEASE', '1')
    render(<MemoryRouter><FinanceReleaseGate /></MemoryRouter>)
    expect(await screen.findByText('Controlled Finance acceptance')).toBeInTheDocument()
  })

  it('retains the full Finance implementation for controlled development acceptance', async () => {
    vi.stubEnv('DEV', true)
    vi.stubEnv('VITE_FINANCE_INTEGRATION_PREVIEW', '1')
    render(<MemoryRouter><FinanceReleaseGate /></MemoryRouter>)
    expect(await screen.findByText('Controlled Finance acceptance')).toBeInTheDocument()
    expect(mounted).toHaveBeenCalledTimes(1)
  })
})
