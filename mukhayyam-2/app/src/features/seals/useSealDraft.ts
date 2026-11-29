import { useEffect, useState } from 'react'
import { isISODate, todayISO } from '../../lib/dates'
import type { Seal } from './model'
import type { SealTaskChoice } from './taskChoices'

export type SealDraft = {
  status: 'used' | 'damaged' | 'lost'
  date: string
  board: string
  work: string
  subscriber: string
  choice: SealTaskChoice | null
  taskId: string
}

function readDraft(key: string, version: string): SealDraft | null {
  try {
    const record = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (record?.version !== version) return null
    const draft = record.draft as SealDraft
    if (!draft || !['used','damaged','lost'].includes(draft.status)
      || ![draft.date,draft.board,draft.work,draft.subscriber,draft.taskId].every(value => typeof value === 'string')
      || !isISODate(draft.date) || draft.date > todayISO()) return null
    if (draft.choice && (draft.choice.id !== draft.taskId || typeof draft.choice.number !== 'number'
      || typeof draft.choice.work !== 'string' || typeof draft.choice.subscriber !== 'string'
      || !['new','sent','seen','in_progress','done'].includes(draft.choice.task_status ?? 'done'))) return null
    return draft
  } catch { return null }
}

/** A device draft belongs to one account and one version of the seal's assignment or record. */
export function useSealDraft(actor: string, seal: Seal | undefined, form: SealDraft) {
  const key = seal ? `m2-seal-draft:${actor}:${seal.sealNo}` : ''
  const version = seal ? JSON.stringify([seal.technicianId, seal.status, seal.batchId, seal.issuedOn, seal.usedOn, seal.details, seal.boardNo, seal.taskId]) : ''
  const [decision, setDecision] = useState('')
  const [dirty, setDirty] = useState('')
  const token = key ? key + version : ''
  const offer = key && decision !== token ? readDraft(key, version) : null
  const snapshot = JSON.stringify({ version, draft: form })
  useEffect(() => {
    if (!key || token !== dirty || token !== decision) return
    try { localStorage.setItem(key, snapshot) } catch { /* A device without storage can still use the form. */ }
  }, [key, token, dirty, decision, snapshot])
  const clear = () => {
    if (key) try { localStorage.removeItem(key) } catch { /* Storage unavailable. */ }
    setDirty('')
    setDecision(token)
  }
  const edit = () => { if (token && !offer) { setDecision(token); setDirty(token) } }
  return { offer, clear, edit, resume: () => { setDecision(token); setDirty(token) } }
}
