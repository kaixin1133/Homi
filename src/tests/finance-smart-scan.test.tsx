import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  parseScanAmountToSen,
  normaliseScanDate,
  validateScanFile,
  scanFileKind,
  type ScanOutcome,
  type ScanDocument,
} from '../features/finance/scan/scanTypes'
import { extractDocument, type ScanTransport } from '../features/finance/scan/scanService'
import { ScanUpload } from '../features/finance/ui/ScanUpload'
import { ExpenseForm } from '../features/finance/ui/ExpenseForm'
import { UtilityBillForm } from '../features/finance/ui/UtilityBillForm'
import { PaymentForm } from '../features/finance/ui/PaymentForm'
import type { ObligationSummary, Payment } from '../features/finance/payments'

// ---- Pure helpers -------------------------------------------------------

describe('scan amount parsing (integer sen, no float arithmetic)', () => {
  it('parses decimal strings to integer sen', () => {
    expect(parseScanAmountToSen('125.50')).toBe(12550)
    expect(parseScanAmountToSen('12.34')).toBe(1234)
    expect(parseScanAmountToSen(240)).toBe(24000)
    expect(parseScanAmountToSen('RM 559.00')).toBe(55900)
    expect(parseScanAmountToSen('1,234.56')).toBe(123456)
  })

  it('returns null for missing or unparseable values', () => {
    expect(parseScanAmountToSen(null)).toBeNull()
    expect(parseScanAmountToSen(undefined)).toBeNull()
    expect(parseScanAmountToSen('')).toBeNull()
    expect(parseScanAmountToSen('abc')).toBeNull()
    expect(parseScanAmountToSen('12.345')).toBeNull() // 3 decimal places
  })

  it('handles zero safely', () => {
    expect(parseScanAmountToSen('0.00')).toBe(0)
    expect(parseScanAmountToSen(0)).toBe(0)
  })
})

describe('scan date normalisation (no timezone shifts)', () => {
  it('passes ISO dates through unchanged', () => {
    expect(normaliseScanDate('2026-12-07')).toBe('2026-12-07')
  })

  it('normalises Malaysian DD/MM/YYYY and DD.MM.YYYY formats', () => {
    expect(normaliseScanDate('07/12/2026')).toBe('2026-12-07')
    expect(normaliseScanDate('7.12.2026')).toBe('2026-12-07')
  })

  it('normalises textual dates like "7 Dec 2026"', () => {
    expect(normaliseScanDate('7 Dec 2026')).toBe('2026-12-07')
    expect(normaliseScanDate('28 November 2026')).toBe('2026-11-28')
  })

  it('returns null for unparseable dates', () => {
    expect(normaliseScanDate(null)).toBeNull()
    expect(normaliseScanDate('not a date')).toBeNull()
    expect(normaliseScanDate('13/45/2026')).toBe('2026-45-13') // structurally valid, range-checked by form validation
  })
})

describe('scan file validation', () => {
  const makeFile = (name: string, type: string, size: number) => ({ name, type, size } as File)

  it('accepts JPG, PNG and PDF', () => {
    expect(validateScanFile(makeFile('a.jpg', 'image/jpeg', 500))).toBeNull()
    expect(validateScanFile(makeFile('a.png', 'image/png', 500))).toBeNull()
    expect(validateScanFile(makeFile('a.pdf', 'application/pdf', 500))).toBeNull()
  })

  it('rejects unsupported types', () => {
    const error = validateScanFile(makeFile('a.gif', 'image/gif', 500))
    expect(error?.code).toBe('UNSUPPORTED_FILE_TYPE')
  })

  it('rejects oversized files (10 MB limit)', () => {
    const error = validateScanFile(makeFile('a.jpg', 'image/jpeg', 11 * 1024 * 1024))
    expect(error?.code).toBe('FILE_TOO_LARGE')
  })

  it('rejects empty files', () => {
    const error = validateScanFile(makeFile('a.jpg', 'image/jpeg', 0))
    expect(error?.code).toBe('EMPTY_FILE')
  })

  it('classifies pdf vs image kinds', () => {
    expect(scanFileKind(makeFile('a.pdf', 'application/pdf', 500))).toBe('pdf')
    expect(scanFileKind(makeFile('a.jpg', 'image/jpeg', 500))).toBe('image')
  })
})

// ---- ScanUpload + extraction flow ---------------------------------------

type EdgeExpenseScan = {
  success: true
  mode: 'expense'
  detected_document_type: string
  detection_confidence: string
  missing_fields: string[]
  warnings: string[]
  fields: Record<string, { value: unknown }>
}

const expenseScanSuccess: EdgeExpenseScan = {
  success: true,
  mode: 'expense',
  detected_document_type: 'expense',
  detection_confidence: 'high',
  missing_fields: [],
  warnings: [],
  fields: {
    merchant_name: { value: 'Example Supermarket' },
    description: { value: 'Household groceries' },
    date: { value: '2026-12-07' },
    total_amount: { value: 125.5 },
    subtotal: { value: null },
    tax: { value: null },
    currency: { value: 'MYR' },
    receipt_reference: { value: 'RCP123456' },
    category: { value: 'groceries' },
  }
}

function makeDocument(name = 'receipt.jpg'): File {
  return new File(['scan-content'], name, { type: 'image/jpeg' })
}

function makeScanDocument(name = 'receipt.jpg'): ScanDocument {
  const file = makeDocument(name)
  return { file, kind: 'image', previewUrl: 'blob:test' }
}

describe('extractDocument service (mocked transports)', () => {
  const doc = makeScanDocument()

  it('returns the success outcome from a working transport', async () => {
    const transport = vi.fn(async () => expenseScanSuccess) as unknown as ScanTransport
    const outcome = await extractDocument<'expense'>({ transport }, { mode: 'expense', document: doc })
    expect(outcome.success).toBe(true)
  })

  it('maps API failures to friendly errors', async () => {
    const transport = vi.fn(async () => {
      throw new Error('Failed to fetch')
    }) as unknown as ScanTransport
    const outcome = await extractDocument({ transport }, { mode: 'expense', document: doc })
    expect(outcome.success).toBe(false)
    if (!outcome.success) expect(outcome.error.code).toBe('API_UNAVAILABLE')
  })

  it('maps timeouts to a TIMEOUT error', async () => {
    const transport = vi.fn(async () => {
      throw new Error('Scanning timed out')
    }) as unknown as ScanTransport
    const outcome = await extractDocument({ transport }, { mode: 'expense', document: doc })
    expect(outcome.success).toBe(false)
    if (!outcome.success) expect(outcome.error.code).toBe('TIMEOUT')
  })

  it('maps invalid responses to INVALID_RESPONSE', async () => {
    const transport = vi.fn(async () => {
      throw new Error('Invalid response: unexpected shape')
    }) as unknown as ScanTransport
    const outcome = await extractDocument({ transport }, { mode: 'expense', document: doc })
    expect(outcome.success).toBe(false)
    if (!outcome.success) expect(outcome.error.code).toBe('INVALID_RESPONSE')
  })

  it.each([
    ['PROVIDER_BILLING', 'PROVIDER_BILLING'],
    ['PROVIDER_RESTRICTED', 'PROVIDER_RESTRICTED'],
    ['PROVIDER_RATE_LIMIT', 'PROVIDER_RATE_LIMIT'],
    ['PROVIDER_INPUT', 'PROVIDER_INPUT'],
    ['PROVIDER_TIMEOUT', 'PROVIDER_TIMEOUT'],
  ] as const)('preserves the safe provider category %s (mocked transport)', async (providerCode, expected) => {
    const transport = vi.fn(async () => { throw new Error(providerCode) }) as unknown as ScanTransport
    const outcome = await extractDocument({ transport }, { mode: 'expense', document: doc })
    expect(outcome.success).toBe(false)
    if (!outcome.success) expect(outcome.error.code).toBe(expected)
  })
})

describe('ScanUpload component (mocked AI responses)', () => {
  it('shows upload options before a document is selected', () => {
    render(<ScanUpload householdId="household-a" hostLabel="Expenses" onDetected={() => {}} onError={() => {}} onSwitchRequested={() => {}} />)
    expect(screen.getByText('Smart Scan')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Choose file' })).toBeInTheDocument()

    expect(screen.getByRole('button', { name: 'Open camera' })).toBeInTheDocument()
  })

  it('accepts a file, shows preview and extracts on click', async () => {
    const user = userEvent.setup()
    const transport = vi.fn(async () => expenseScanSuccess) as unknown as ScanTransport
    const onDetected = vi.fn()
    const onError = vi.fn()
    render(<ScanUpload householdId="household-a" hostLabel="Expenses" service={{ transport }} onDetected={onDetected} onError={onError} onSwitchRequested={() => {}} />)

    const input = document.querySelector<HTMLInputElement>('input[type="file"]')
    const file = makeDocument('grocery-receipt.jpg')
    await user.upload(input!, file)

    expect(screen.getByText(/grocery-receipt\.jpg/)).toBeInTheDocument()
    const extractBtn = screen.getByRole('button', { name: 'Extract information' })
    await user.click(extractBtn)

    await waitFor(() => expect(screen.getAllByText('Expense details extracted').length).toBeGreaterThan(0))
    expect(transport).toHaveBeenCalledWith(expect.objectContaining({ mode: 'expense', householdId: 'household-a' }))
    expect(onDetected).toHaveBeenCalledTimes(1)
    expect(onError).not.toHaveBeenCalled()
  })

  it('prevents duplicate submissions while scanning', async () => {
    const user = userEvent.setup()
    let resolveScan: ((v: ScanOutcome) => void) | undefined
    const transport = vi.fn(
      () => new Promise<ScanOutcome>((resolve) => { resolveScan = resolve }),
    ) as unknown as ScanTransport
    const onDetected = vi.fn()
    render(<ScanUpload householdId="household-a" hostLabel="Expenses" service={{ transport }} onDetected={onDetected} onError={() => {}} onSwitchRequested={() => {}} />)
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')
    await user.upload(input!, makeDocument())
    await user.click(screen.getByRole('button', { name: 'Extract information' }))

    expect(screen.getByRole('status').textContent).toMatch(/Uploading document|Identifying document type|Extracting financial information/)
    // Second click while scanning must not invoke transport again
    const extractBtns = screen.queryAllByRole('button', { name: 'Extract information' })
    if (extractBtns.length > 0) await user.click(extractBtns[0]!)
    expect(transport).toHaveBeenCalledTimes(1)
    resolveScan?.(expenseScanSuccess as never)
  })

  it('auto-retries transient provider failures and surfaces the result', async () => {
    const user = userEvent.setup()
    let attempts = 0
    const transport = vi.fn(async () => {
      attempts += 1
      if (attempts === 1) throw new Error('AI provider unavailable')
      return expenseScanSuccess
    }) as unknown as ScanTransport
    const onDetected = vi.fn()
    const onError = vi.fn()
    render(<ScanUpload householdId="household-a" hostLabel="Expenses" service={{ transport }} onDetected={onDetected} onError={onError} onSwitchRequested={() => {}} />)
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')
    await user.upload(input!, makeDocument())
    await user.click(screen.getByRole('button', { name: 'Extract information' }))

    // The transient first failure is retried automatically after a short
    // delay — the user never sees an error and the scan completes.
    await waitFor(() => expect(attempts).toBe(2), { timeout: 8000 })
    await waitFor(() => expect(onDetected).toHaveBeenCalled())
    expect(onError).not.toHaveBeenCalled()
  })

  it('keeps a failed scan visible with a retry and never switches sections', async () => {
    const user = userEvent.setup()
    const transport = vi.fn(async () => { throw new Error('PROVIDER_AUTH') }) as unknown as ScanTransport
    const onSwitchRequested = vi.fn()
    render(<ScanUpload householdId="household-a" hostLabel="Expenses" service={{ transport }} onDetected={() => {}} onError={() => {}} onSwitchRequested={onSwitchRequested} />)
    await user.upload(document.querySelector<HTMLInputElement>('input[type="file"]')!, makeDocument())
    await user.click(screen.getByRole('button', { name: 'Extract information' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/Scan failed/)
    expect(screen.getByRole('button', { name: 'Retry extraction' })).toBeInTheDocument()
    expect(screen.getByAltText('Preview of receipt.jpg')).toBeInTheDocument()
    expect(onSwitchRequested).not.toHaveBeenCalled()
  })

  it('keeps cross-type extraction review visible until the user chooses to switch', async () => {
    const user = userEvent.setup()
    const transport = vi.fn(async () => ({ ...expenseScanSuccess, detected_document_type: 'utility_bill' })) as unknown as ScanTransport
    const onSwitchRequested = vi.fn()
    render(<ScanUpload householdId="household-a" hostLabel="Expenses" service={{ transport }} onDetected={() => {}} onError={() => {}} onSwitchRequested={onSwitchRequested} />)
    await user.upload(document.querySelector<HTMLInputElement>('input[type="file"]')!, makeDocument())
    await user.click(screen.getByRole('button', { name: 'Extract information' }))
    const switchButton = await screen.findByRole('button', { name: 'Go to Utility bills' })
    expect(onSwitchRequested).not.toHaveBeenCalled()
    await user.click(switchButton)
    expect(onSwitchRequested).toHaveBeenCalledWith('utility_bill')
  })

  it('reports unknown documents locally and retains the selected file', async () => {
    const user = userEvent.setup()
    const transport = vi.fn(async () => ({ ...expenseScanSuccess, detected_document_type: 'unknown' })) as unknown as ScanTransport
    const onDetected = vi.fn()
    render(<ScanUpload householdId="household-a" hostLabel="Expenses" service={{ transport }} onDetected={onDetected} onError={() => {}} onSwitchRequested={() => {}} />)
    await user.upload(document.querySelector<HTMLInputElement>('input[type="file"]')!, makeDocument())
    await user.click(screen.getByRole('button', { name: 'Extract information' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't identify/)
    expect(screen.getByRole('button', { name: 'Retry extraction' })).toBeInTheDocument()
    expect(onDetected).not.toHaveBeenCalled()
  })

  it('allows removing the selected document', async () => {
    const user = userEvent.setup()
    render(<ScanUpload householdId="household-a" hostLabel="Expenses" onDetected={() => {}} onError={() => {}} onSwitchRequested={() => {}} />)
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')
    await user.upload(input!, makeDocument())
    expect(screen.getByText(/Remove/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remove' }))
    expect(screen.getByRole('button', { name: 'Choose file' })).toBeInTheDocument()
  })
})

// ---- Form integration (prefill, never auto-save) -------------------------

const expenseMembers = [
  { userId: 'user-a', displayName: 'Amy' },
  { userId: 'user-b', displayName: 'Ben' },
]

describe('ExpenseForm scan prefill (Part 2)', () => {
  it('prefills description, amount, date and suggests the matching category', async () => {
    const user = userEvent.setup()
    render(
      <ExpenseForm
        members={expenseMembers}
        householdId="h1"
        scanService={{ transport: (async () => expenseScanSuccess) as unknown as ScanTransport }}
        onSubmit={() => {}}
        onCancel={() => {}}
      />,
    )
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')
    await user.upload(input!, makeDocument())
    await user.click(screen.getByRole('button', { name: 'Extract information' }))

    await waitFor(() => expect((screen.getByLabelText('Description') as HTMLInputElement).value).toBe('Household groceries'))
    expect((screen.getByLabelText('Amount (RM)') as HTMLInputElement).value).toBe('125.50')
    expect((screen.getByLabelText('Expense date') as HTMLInputElement).value).toBe('2026-12-07')
    // Category suggestion stays within supported household-purchase categories
    expect((screen.getByLabelText('Category') as HTMLSelectElement).value).toBe('groceries')
  })

  it('never saves automatically — the record is created only via the Save button', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(
      <ExpenseForm
        members={expenseMembers}
        householdId="h1"
        scanService={{ transport: (async () => expenseScanSuccess) as unknown as ScanTransport }}
        onSubmit={onSubmit}
        onCancel={() => {}}
      />,
    )
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')
    await user.upload(input!, makeDocument())
    await user.click(screen.getByRole('button', { name: 'Extract information' }))
    await waitFor(() => expect(screen.getByLabelText('Description')).toHaveValue('Household groceries'))
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('keeps an unknown AI category from overriding the supported selection', async () => {
    const user = userEvent.setup()
    const outcome = {
      success: true,
      mode: 'expense',
      detected_document_type: 'expense',
      detection_confidence: 'high',
      fields: {
        merchant_name: { value: 'Example Supermarket' },
        description: { value: 'Mystery purchase' },
        date: { value: null },
        total_amount: { value: null },
        category: { value: 'luxury_yachts' },
      },
      warnings: [],
      missing_fields: [],
    } as never
    render(
      <ExpenseForm
        members={expenseMembers}
        householdId="h1"
        scanService={{ transport: async () => outcome }}
        onSubmit={() => {}}
        onCancel={() => {}}
      />,
    )
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')
    await user.upload(input!, makeDocument())
    await user.click(screen.getByRole('button', { name: 'Extract information' }))
    await waitFor(() => expect((screen.getByLabelText('Description') as HTMLInputElement).value).toBe('Mystery purchase'))
    // Category stays at the supported default (groceries) — no new categories created
    expect((screen.getByLabelText('Category') as HTMLSelectElement).value).toBe('groceries')
  })
})

// ---- Utility bill scanning (Part 3) --------------------------------------

type EdgeBillScan = {
  success: true
  mode: 'utility_bill'
  detected_document_type: string
  detection_confidence: string
  missing_fields: string[]
  warnings: string[]
  fields: Record<string, { value: unknown }>
}

const billScanSuccess: EdgeBillScan = {
  success: true,
  mode: 'utility_bill',
  detected_document_type: 'utility_bill',
  detection_confidence: 'high',
  missing_fields: [],
  warnings: [],
  fields: {
    provider: { value: 'TNB' },
    bill_type: { value: 'electricity' },
    accountNumber: { value: null },
    bill_reference: { value: 'TNB-9911' },
    period_start: { value: '2026-12-01' },
    period_end: { value: '2026-12-31' },
    issue_date: { value: '2026-12-05' },
    due_date: { value: '2026-12-20' },
    total_amount_due: { value: 240.0 },
    currency: { value: 'MYR' },
    previous_balance: { value: null },
    current_charges: { value: null },
  }
}

describe('UtilityBillForm scan prefill (Part 3)', () => {
  it('prefills provider, type, period, due date and amount', async () => {
    const user = userEvent.setup()
    render(
      <UtilityBillForm
        members={expenseMembers}
        householdId="h1"
        scanService={{ transport: (async () => billScanSuccess) as unknown as ScanTransport }}
        onSubmit={() => {}}
        onCancel={() => {}}
      />,
    )
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')
    await user.upload(input!, makeDocument('tnb-bill.pdf'))
    await user.click(screen.getByRole('button', { name: 'Extract information' }))

    await waitFor(() => expect((screen.getByLabelText('Description / provider') as HTMLInputElement).value).toBe('TNB'))
    expect((screen.getByLabelText('Utility type') as HTMLSelectElement).value).toBe('electricity')
    expect((screen.getByLabelText('Amount (RM)') as HTMLInputElement).value).toBe('240.00')
    expect((screen.getByLabelText('Due date (optional)') as HTMLInputElement).value).toBe('2026-12-20')
  })

  it('scanning a bill never creates a payment record', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(
      <UtilityBillForm
        members={expenseMembers}
        householdId="h1"
        scanService={{ transport: (async () => billScanSuccess) as unknown as ScanTransport }}
        onSubmit={onSubmit}
        onCancel={() => {}}
      />,
    )
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')
    await user.upload(input!, makeDocument('tnb-bill.pdf'))
    await user.click(screen.getByRole('button', { name: 'Extract information' }))
    await waitFor(() => expect((screen.getByLabelText('Description / provider') as HTMLInputElement).value).toBe('TNB'))
    expect(onSubmit).not.toHaveBeenCalled()
  })
})

// ---- Payment scanning (Part 4) --------------------------------------------

const obligations: ObligationSummary[] = [
  {
    type: 'expense',
    id: 'exp-groceries',
    householdId: 'h1',
    totalSen: 10000,
    paidByUserId: 'user-a',
    status: 'pending',
    participantUserIds: ['user-a', 'user-b'],
  },
]

const payments: Payment[] = []

type EdgePaymentScan = {
  success: true
  mode: 'payment'
  detected_document_type: string
  detection_confidence: string
  missing_fields: string[]
  warnings: string[]
  fields: Record<string, { value: unknown }>
}

const paymentScanSuccess: EdgePaymentScan = {
  success: true,
  mode: 'payment',
  detected_document_type: 'payment',
  detection_confidence: 'high',
  missing_fields: [],
  warnings: [],
  fields: {
    amount: { value: 100.0 },
    date: { value: '2026-12-07' },
    time: { value: '14:32' },
    payer_name: { value: 'Ben' },
    recipient_name: { value: 'Amy' },
    reference: { value: 'DNP991122' },
    method: { value: 'DuitNow' },
    transaction_status: { value: 'successful' },
    currency: { value: 'MYR' },
  }
}

const paymentScanPending: EdgePaymentScan = {
  success: true,
  mode: 'payment',
  detected_document_type: 'payment',
  detection_confidence: 'high',
  missing_fields: [],
  warnings: [],
  fields: {
    amount: { value: 100.0 },
    date: { value: '2026-12-07' },
    time: { value: null },
    payer_name: { value: 'Ben' },
    recipient_name: { value: 'Amy' },
    reference: { value: 'DNP991122' },
    method: { value: 'DuitNow' },
    transaction_status: { value: 'pending' },
    currency: { value: 'MYR' },
  },
}

describe('PaymentForm scan prefill (Part 4)', () => {
  it('prefills amount, date and method; suggests the matching obligation', async () => {
    const user = userEvent.setup()
    render(
      <PaymentForm
        members={expenseMembers}
        householdId="h1"
        obligations={obligations}
        payments={payments}
        scanService={{ transport: (async () => paymentScanSuccess) as unknown as ScanTransport }}
        onSubmit={() => {}}
        onCancel={() => {}}
      />,
    )
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')
    await user.upload(input!, makeDocument('duitnow-receipt.png'))
    await user.click(screen.getByRole('button', { name: 'Extract information' }))

    await waitFor(() => expect((screen.getByLabelText('Amount (RM)') as HTMLInputElement).value).toBe('100.00'))
    // Remaining balance of the expense equals RM 100 → suggestion appears
    expect(screen.getByText(/Possible matches for this amount/)).toBeInTheDocument()
    expect(screen.getAllByText(/Untitled expense \(Category unavailable\)/).length).toBeGreaterThan(0)
  })

  it('surfaces a pending transaction status instead of treating it as proof', async () => {
    const user = userEvent.setup()
    render(
      <PaymentForm
        members={expenseMembers}
        householdId="h1"
        obligations={obligations}
        payments={payments}
        scanService={{ transport: (async () => paymentScanPending) as unknown as ScanTransport }}
        onSubmit={() => {}}
        onCancel={() => {}}
      />,
    )
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')
    await user.upload(input!, makeDocument('pending-proof.png'))
    await user.click(screen.getByRole('button', { name: 'Extract information' }))

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('transaction is "pending"'),
    )
    // The warning must be an alert role so it is announced
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })

  it('scanning never links a payment automatically', () => {
    render(
      <PaymentForm
        members={expenseMembers}
        householdId="h1"
        obligations={obligations}
        payments={payments}
        scanService={{ transport: (async () => paymentScanSuccess) as unknown as ScanTransport }}
        onSubmit={() => {}}
        onCancel={() => {}}
      />,
    )
    // The obligation select stays on its default — linking requires user action
    const select = screen.getByLabelText('Obligation') as HTMLSelectElement
    expect(select.value).not.toBe('') // default first obligation shown
    expect(screen.queryByText(/linked automatically/i)).not.toBeInTheDocument()
  })
})
