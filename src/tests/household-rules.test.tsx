import { describe, expect, it } from 'vitest'
import { DEMO_MEMBERS, createInitialDemoState, DEMO_CURRENT_USER_ID } from '../dev/household/demoData'
import { reducer } from '../dev/household/useHouseholdDemoStore'

/**
 * H-08 — house rules reducer tests: CRUD, archive/restore, revisions,
 * acknowledgements (idempotent per revision), permissions and history.
 */

const owner = DEMO_CURRENT_USER_ID // Amir (owner/admin affordance)
const joel = DEMO_MEMBERS[3].userId // active member
const departed = DEMO_MEMBERS[2].userId // seeded departed

const validInput = {
  title: 'Lights off after midnight',
  text: 'Switch off shared-area lights before midnight.',
  category: 'General household conduct' as const,
  priority: 'normal' as const,
  effectiveDate: '2026-12-15',
  explanation: 'Save electricity.',
}

describe('demo reducer — house rules (H-08)', () => {
  it('creates a rule at revision 1 with activity; empty input refused', () => {
    const state = createInitialDemoState()
    const next = reducer(state, { type: 'rule_created', input: validInput, actorId: owner })
    const rule = next.houseRules.find((entry) => entry.revisions[0].title === validInput.title)!
    expect(rule.currentRevision).toBe(1)
    expect(rule.createdBy).toBe(owner)
    expect(next.activity[0].type).toBe('rule_created')
    expect(reducer(state, { type: 'rule_created', input: { ...validInput, title: '  ' }, actorId: owner })).toBe(state)
    expect(reducer(state, { type: 'rule_created', input: { ...validInput, text: '' }, actorId: owner })).toBe(state)
  })

  it('editing creates a new revision preserving history; identical edit is a no-op', () => {
    const state = createInitialDemoState()
    const rule = state.houseRules.find((entry) => entry.id === 'rule-demo-0001')!
    const edited = reducer(state, { type: 'rule_updated', ruleId: rule.id, input: { ...validInput, title: 'Quiet hours 11pm–8am', text: rule.revisions[0].text, category: rule.revisions[0].category, priority: rule.revisions[0].priority, effectiveDate: rule.revisions[0].effectiveDate, explanation: '' }, actorId: owner })
    const updated = edited.houseRules.find((entry) => entry.id === rule.id)!
    expect(updated.currentRevision).toBe(2)
    expect(updated.revisions.length).toBe(2)
    expect(updated.revisions[0].title).toBe('Quiet hours after 11pm') // history preserved
    expect(edited.activity[0].type).toBe('rule_updated')
    expect(edited.activity[0].message).toContain('re-acknowledgement required')
    // Identical edit: no-op — compare against the NEW latest revision.
    const latest = updated.revisions[updated.revisions.length - 1]
    const same = { title: latest.title, text: latest.text, category: latest.category, priority: latest.priority, effectiveDate: latest.effectiveDate, explanation: latest.explanation }
    expect(reducer(edited, { type: 'rule_updated', ruleId: rule.id, input: same, actorId: owner })).toBe(edited)
  })

  it('archive preserves history and blocks edits; restore reactivates', () => {
    const state = createInitialDemoState()
    const rule = state.houseRules.find((entry) => entry.id === 'rule-demo-0001')!
    const archived = reducer(state, { type: 'rule_archived', ruleId: rule.id, actorId: owner })
    const archivedRule = archived.houseRules.find((entry) => entry.id === rule.id)!
    expect(archivedRule.archivedAt).not.toBeNull()
    expect(archivedRule.revisions).toEqual(rule.revisions) // history preserved
    expect(archived.activity[0].type).toBe('rule_archived')
    // Archived rules cannot be edited.
    expect(reducer(archived, { type: 'rule_updated', ruleId: rule.id, input: { ...validInput, title: 'X' }, actorId: owner })).toBe(archived)
    // Restore.
    const restored = reducer(archived, { type: 'rule_restored', ruleId: rule.id, actorId: owner })
    expect(restored.houseRules.find((entry) => entry.id === rule.id)!.archivedAt).toBeNull()
    expect(restored.activity[0].type).toBe('rule_restored')
    // Double archive / restore on non-archived is a no-op.
    expect(reducer(restored, { type: 'rule_restored', ruleId: rule.id, actorId: owner })).toBe(restored)
  })

  it('acknowledgement records member + revision + timestamp; duplicates are idempotent', () => {
    const state = createInitialDemoState()
    // Quiet-hours rule at revision 1, unacknowledged by Joel.
    const rule = state.houseRules.find((entry) => entry.id === 'rule-demo-0001')!
    const acked = reducer(state, { type: 'rule_acknowledged', ruleId: rule.id, actorId: joel })
    const ack = acked.houseRules.find((entry) => entry.id === rule.id)!.acknowledgements[joel]
    expect(ack.revision).toBe(1)
    expect(ack.acknowledgedAt).not.toBeNull()
    expect(acked.activity[0].type).toBe('rule_acknowledged')
    expect(acked.activity[0].actorId).toBe(joel)
    // Duplicate for the same revision: no-op (no duplicate activity).
    expect(reducer(acked, { type: 'rule_acknowledged', ruleId: rule.id, actorId: joel })).toBe(acked)
  })

  it('requires re-acknowledgement after a material edit; old acknowledgement is kept as history', () => {
    const state = createInitialDemoState()
    // rule-demo-0002: Amir acknowledged revision 2.
    const rule = state.houseRules.find((entry) => entry.id === 'rule-demo-0002')!
    expect(rule.acknowledgements[owner].revision).toBe(2)
    // Edit to revision 3 → Amir's acknowledgement no longer matches.
    const edited = reducer(state, { type: 'rule_updated', ruleId: rule.id, input: { title: rule.revisions[1].title, text: 'New stricter text', category: rule.revisions[1].category, priority: 'important', effectiveDate: rule.revisions[1].effectiveDate, explanation: '' }, actorId: owner })
    const updated = edited.houseRules.find((entry) => entry.id === rule.id)!
    expect(updated.currentRevision).toBe(3)
    expect(updated.acknowledgements[owner].revision).toBe(2) // stale now
    // Re-acknowledge at revision 3.
    const reacked = reducer(edited, { type: 'rule_acknowledged', ruleId: rule.id, actorId: owner })
    expect(reacked.houseRules.find((entry) => entry.id === rule.id)!.acknowledgements[owner].revision).toBe(3)
  })

  it('archived rules cannot receive acknowledgements', () => {
    const state = createInitialDemoState()
    const archivedRule = state.houseRules.find((entry) => entry.id === 'rule-demo-0003')! // seeded archived
    const attempt = reducer(state, { type: 'rule_acknowledged', ruleId: archivedRule.id, actorId: joel })
    expect(attempt).toBe(state)
  })

  it('departed members cannot create, edit or acknowledge rules', () => {
    const state = createInitialDemoState()
    expect(reducer(state, { type: 'rule_created', input: validInput, actorId: departed })).toBe(state)
    const rule = state.houseRules.find((entry) => entry.id === 'rule-demo-0001')!
    expect(reducer(state, { type: 'rule_updated', ruleId: rule.id, input: { ...validInput, title: 'X' }, actorId: departed })).toBe(state)
    expect(reducer(state, { type: 'rule_acknowledged', ruleId: rule.id, actorId: departed })).toBe(state)
  })
})
