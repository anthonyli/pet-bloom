import type { Localized } from './types'

export const FAMILY_SESSION_TTL_MS = 90 * 86_400_000
export const FAMILY_RECORD_LIMIT = 30
export const FAMILY_DEVICE_LIMIT = 32

// The teacher sends a URL. Accept older bare codes too, without requesting
// or navigating to a pasted address.
export function familyCode(input: string) {
  const value = input.trim()
  const fragment = value.indexOf('#')
  const raw = fragment < 0 ? value : new URLSearchParams(value.slice(fragment + 1)).get('code') ?? ''
  const code = raw.replace(/\s/g, '').toLowerCase()
  return /^[a-f0-9]{32}$/.test(code) ? code : ''
}

export interface FamilyRecord {
  id: string
  points: number
  reason: Localized
  createdAt: number
  undone: boolean
}

export interface FamilyChild {
  key: string
  name: string
  className: string
}

export interface FamilyView {
  children?: FamilyChild[]
  petId: string | null
  backgroundId: string | null
  image: string
  level: number
  points: number
  sick: boolean
  records: FamilyRecord[]
}
