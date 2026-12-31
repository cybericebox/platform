import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/api/client')

import * as client from '@/api/client'
import { decideProposal, getSharing, listProposals, proposeExercise, takeBackFromAllEvents, withdrawProposal } from './proposals'

const mockGet = vi.mocked(client.apiGet)
const mockPost = vi.mocked(client.apiPost)

describe('proposals client', () => {
  beforeEach(() => vi.clearAllMocks())

  it('sends a version to be checked with a trimmed note', async () => {
    mockPost.mockResolvedValueOnce({ ID: 'p1', ExerciseID: 'e1', Status: 'pending' })
    const proposal = await proposeExercise('e1', '  good one ')
    expect(mockPost).toHaveBeenCalledWith('/api/exercises/e1/proposals', { Note: 'good one' })
    expect(proposal).toMatchObject({ ID: 'p1', Status: 'pending', DecisionNote: '' })
  })

  it('lists by status and reads an empty sharing whole', async () => {
    mockGet.mockResolvedValueOnce(null)
    expect(await listProposals()).toEqual([])
    expect(mockGet).toHaveBeenCalledWith('/api/exercises/proposals?status=pending')
    mockGet.mockResolvedValueOnce({})
    expect(await getSharing('e1')).toEqual({ AllEvents: null, Open: null, History: [], CanPropose: false, CanWithdraw: false, CanTakeBack: false })
  })

  it('decides with a note only when there is one, withdraws and takes back', async () => {
    mockPost.mockResolvedValue({ ID: 'p1' })
    await decideProposal('p1', 'approve', ' ')
    expect(mockPost).toHaveBeenLastCalledWith('/api/exercises/proposals/p1/approve', {})
    await decideProposal('p1', 'return', 'fix the text')
    expect(mockPost).toHaveBeenLastCalledWith('/api/exercises/proposals/p1/return', { Note: 'fix the text' })
    await withdrawProposal('p1')
    expect(mockPost).toHaveBeenLastCalledWith('/api/exercises/proposals/p1/withdraw', {})
    await takeBackFromAllEvents('e1', ' Flag leaked ')
    expect(vi.mocked(client.apiDelete)).toHaveBeenLastCalledWith('/api/exercises/e1/sharing/all-events', { body: '{"Note":"Flag leaked"}' })
    await takeBackFromAllEvents('e1')
    expect(vi.mocked(client.apiDelete)).toHaveBeenCalledWith('/api/exercises/e1/sharing/all-events')
  })
})
