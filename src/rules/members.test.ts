import { describe, expect, it } from 'vitest'
import { memberProblem } from './members'

const members = { 'gm@test.example': { role: 'gm' as const, name: 'Test GM' } }

describe('adding someone to a campaign', () => {
  it('takes a full email and a new name', () => {
    expect(memberProblem(' New@Test.example ', 'New Player', members)).toBe('')
  })
  it('refuses a missing or partial email, or no name', () => {
    for (const e of ['', 'new', 'new@test', 'a/b@test.example', 'a b@test.example']) expect(memberProblem(e, 'New', members)).toMatch(/full email/)
    expect(memberProblem('new@test.example', '  ', members)).toMatch(/name/)
  })
  it('refuses someone already there, and a name already in use', () => {
    expect(memberProblem('GM@test.example', 'Other', members)).toMatch(/already on the list/)
    expect(memberProblem('new@test.example', 'test gm', members)).toMatch(/already called/)
  })
})
