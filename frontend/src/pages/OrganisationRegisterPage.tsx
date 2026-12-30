import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Building2, CheckCircle2 } from 'lucide-react'
import AuthLayout from '../components/auth/AuthLayout'
import { ApiError, apiRequest } from '../services/api'

interface OrgAppResponse {
  application_id: string
  organisation_name: string
  organisation_status: string
  message: string
  email_sent: boolean
  email_status: string
}

export default function OrganisationRegisterPage() {
  const [form, setForm] = useState({
    organisation_name: '',
    org_type: 'NGO',
    official_email: '',
    contact_number: '',
    registration_identifier: '',
    state: '',
    city: '',
    address: '',
    description: '',
    admin_full_name: '',
    admin_email: '',
    password: '',
    confirm_password: '',
  })
  const [documentFile, setDocumentFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<OrgAppResponse | null>(null)

  const update = (key: keyof typeof form, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (form.password !== form.confirm_password) {
      setError('Passwords do not match.')
      return
    }

    const body = new FormData()
    Object.entries(form).forEach(([k, v]) => body.append(k, v))
    if (documentFile) {
      body.append('supporting_document', documentFile)
    }

    setSubmitting(true)
    try {
      const resp = await apiRequest<OrgAppResponse>('/api/auth/register/organisation', {
        method: 'POST',
        body,
      })
      setResult(resp)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to submit organisation application.')
    } finally {
      setSubmitting(false)
    }
  }

  if (result) {
    return (
      <AuthLayout>
        <div className="auth-card auth-card-center">
          <div className="portal-icon"><CheckCircle2 size={24} /></div>
          <h1>Application submitted</h1>
          <p className="auth-card-sub">
            <strong>{result.organisation_name}</strong> is currently{' '}
            <span className="status-pill status-pending">{result.organisation_status}</span>.
          </p>
          <p className="auth-body-copy">{result.message}</p>
          <div className="auth-alert auth-alert-info">
            {result.email_sent
              ? 'A confirmation email was sent via the configured email server.'
              : 'Email delivery is not configured on this server yet, so no automated email was sent. Save your application reference below.'}
          </div>
          <p className="auth-help">Reference ID: <code>{result.application_id}</code></p>
          <Link to="/login" className="auth-btn-primary">Return to sign in</Link>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout wide>
      <Link to="/login/organisation" className="auth-back">
        <ArrowLeft size={14} /> Back to organisation sign in
      </Link>

      <div className="auth-card auth-card-wide">
        <div className="portal-icon"><Building2 size={21} /></div>
        <h1>Organisation onboarding application</h1>
        <p className="auth-card-sub">
          Submit your NGO or Municipal Authority details for platform administrator verification. Operational dashboard access stays locked until approved.
        </p>

        {error && <div className="auth-alert auth-alert-error" role="alert">{error}</div>}

        <form onSubmit={handleSubmit} className="auth-form">
          <div className="auth-section-label">Organisation details</div>
          <div className="auth-two-col">
            <label>
              <span>Organisation name</span>
              <input required value={form.organisation_name} onChange={(e) => update('organisation_name', e.target.value)} />
            </label>
            <label>
              <span>Organisation type</span>
              <select value={form.org_type} onChange={(e) => update('org_type', e.target.value)}>
                <option value="NGO">NGO</option>
                <option value="MUNICIPAL_AUTHORITY">Municipal Authority</option>
              </select>
            </label>
          </div>

          <div className="auth-two-col">
            <label>
              <span>Official email</span>
              <input type="email" required value={form.official_email} onChange={(e) => update('official_email', e.target.value)} />
            </label>
            <label>
              <span>Contact number</span>
              <input required value={form.contact_number} onChange={(e) => update('contact_number', e.target.value)} />
            </label>
          </div>

          <div className="auth-three-col">
            <label>
              <span>Registration identifier (optional)</span>
              <input value={form.registration_identifier} onChange={(e) => update('registration_identifier', e.target.value)} placeholder="e.g. NGO/2026/041" />
            </label>
            <label>
              <span>State</span>
              <input required value={form.state} onChange={(e) => update('state', e.target.value)} />
            </label>
            <label>
              <span>City</span>
              <input required value={form.city} onChange={(e) => update('city', e.target.value)} />
            </label>
          </div>

          <label>
            <span>Registered address</span>
            <input required value={form.address} onChange={(e) => update('address', e.target.value)} />
          </label>

          <label>
            <span>Organisation description</span>
            <textarea required rows={3} minLength={10} value={form.description} onChange={(e) => update('description', e.target.value)} placeholder="Briefly describe your civic or sanitation mandate…" />
          </label>

          <label>
            <span>Supporting documentation (PDF, PNG, JPG, WEBP — max 5 MB)</span>
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              onChange={(e) => setDocumentFile(e.target.files?.[0] || null)}
            />
          </label>

          <div className="auth-section-label">Primary administrator account</div>
          <div className="auth-two-col">
            <label>
              <span>Administrator full name</span>
              <input required value={form.admin_full_name} onChange={(e) => update('admin_full_name', e.target.value)} />
            </label>
            <label>
              <span>Administrator email</span>
              <input type="email" required value={form.admin_email} onChange={(e) => update('admin_email', e.target.value)} />
            </label>
          </div>

          <div className="auth-two-col">
            <label>
              <span>Password</span>
              <input type="password" required minLength={8} autoComplete="new-password" value={form.password} onChange={(e) => update('password', e.target.value)} />
            </label>
            <label>
              <span>Confirm password</span>
              <input type="password" required minLength={8} autoComplete="new-password" value={form.confirm_password} onChange={(e) => update('confirm_password', e.target.value)} />
            </label>
          </div>

          <button type="submit" className="auth-btn-primary auth-btn-full" disabled={submitting}>
            {submitting ? 'Submitting application…' : 'Submit application for approval'}
          </button>
        </form>
      </div>
    </AuthLayout>
  )
}
