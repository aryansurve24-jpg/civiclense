const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')

function readCookie(name: string): string | null {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = document.cookie.match(new RegExp(`(?:^|; )${escaped}=([^;]*)`))
  return match ? decodeURIComponent(match[1]) : null
}

let memoryCsrfToken: string | null = null

export function setCsrfToken(token: string | null) {
  memoryCsrfToken = token
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase()
  const headers = new Headers(options.headers || {})

  const isFormData = options.body instanceof FormData
  if (!isFormData && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const csrf = readCookie('civiclens_csrf') || memoryCsrfToken
    if (csrf) {
      headers.set('X-CSRF-Token', csrf)
    }
  }

  const url = path.startsWith('http') ? path : `${API_BASE}${path}`
  const response = await fetch(url, {
    ...options,
    method,
    headers,
    credentials: 'include',
  })

  if (!response.ok) {
    let detail = `Request failed (${response.status})`
    try {
      const data = await response.json()
      if (typeof data?.detail === 'string') {
        detail = data.detail
      } else if (Array.isArray(data?.detail) && data.detail[0]?.msg) {
        detail = data.detail[0].msg
      }
    } catch {
      // ignore non-JSON error body
    }
    throw new ApiError(detail, response.status)
  }

  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

export interface MembershipSummary {
  id: string
  organisation_id: string
  organisation_name: string
  organisation_type: 'NGO' | 'MUNICIPAL_AUTHORITY'
  organisation_status: 'PENDING_APPROVAL' | 'ACTIVE' | 'REJECTED' | 'SUSPENDED'
  member_role: 'ORGANISATION_ADMIN' | 'FIELD_OFFICER' | 'INSPECTOR' | 'ANALYST'
  status: 'ACTIVE' | 'PENDING' | 'SUSPENDED' | 'REMOVED'
  ward_ids: string[]
  permissions: string[]
  joined_at: string | null
}

export interface AuthUser {
  id: string
  full_name: string
  email: string
  phone: string | null
  primary_role: 'CITIZEN' | 'ORGANISATION' | 'PLATFORM_ADMIN'
  status: 'ACTIVE' | 'PENDING_APPROVAL' | 'PENDING_INVITATION' | 'SUSPENDED'
  has_citizen_profile: boolean
  ward_code: string | null
  active_organisation_id: string | null
  memberships: MembershipSummary[]
  last_login_at: string | null
  created_at: string | null
}

export interface AuthSessionResponse {
  user: AuthUser
  login_portal?: string
  redirect_to?: string
  csrf_token: string
}
