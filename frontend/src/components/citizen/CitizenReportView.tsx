import { useRef, useState, type FormEvent } from 'react'
import { AlertTriangle, FilePlus2, Info, MapPin, Mic, MicOff, ShieldCheck, Wand2 } from 'lucide-react'
import { ApiError } from '../../services/api'
import {
  extractCitizenReportDraft,
  submitCitizenReport,
  type CitizenSeverity,
  type CitizenWorkspaceResponse,
  type DraftSource,
  type ReportLanguage,
} from '../../services/citizenActionApi'
import type { IncidentCategory } from '../../types/dashboard'

export interface CitizenReportViewProps {
  workspace: CitizenWorkspaceResponse | null
  loading: boolean
  onRefresh: () => void
  onGoToAccount: () => void
}

const CATEGORIES: IncidentCategory[] = [
  'Waste and sanitation',
  'Drainage',
  'Roads and walkability',
  'Streetlights',
]

const ZONES = ['North-West', 'North', 'North-East', 'West', 'Central', 'East', 'South-West', 'South', 'South-East']

const LANG_COPY: Record<
  ReportLanguage,
  { label: string; bcp47: string; voicePlaceholder: string; heading: string }
> = {
  en: {
    label: 'English',
    bcp47: 'en-IN',
    voicePlaceholder: 'Example: Blocked drain overflowing near Central Market gate since morning.',
    heading: 'Report an Issue',
  },
  hi: {
    label: 'हिन्दी (Hindi)',
    bcp47: 'hi-IN',
    voicePlaceholder: 'उदाहरण: सुबह से सेंट्रल मार्केट गेट के पास नाली बंद है और जलभराव हो रहा है।',
    heading: 'समस्या दर्ज करें',
  },
  mr: {
    label: 'मराठी (Marathi)',
    bcp47: 'mr-IN',
    voicePlaceholder: 'उदाहरण: सकाळपासून मार्केट गेटजवळ कचरा साचला आहे आणि दुर्गंधी येत आहे.',
    heading: 'तक्रार नोंदवा',
  },
}

interface SpeechRecognitionLike {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((ev: { error?: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

function getSpeechCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as Record<string, unknown>
  return (w.SpeechRecognition || w.webkitSpeechRecognition || null) as
    | (new () => SpeechRecognitionLike)
    | null
}

function defaultLocalDatetime() {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export default function CitizenReportView({
  workspace,
  loading,
  onRefresh,
  onGoToAccount,
}: CitizenReportViewProps) {
  const [language, setLanguage] = useState<ReportLanguage>('en')
  const [transcript, setTranscript] = useState('')
  const [listening, setListening] = useState(false)
  const [voiceNote, setVoiceNote] = useState<string | null>(null)
  const [extracting, setExtracting] = useState(false)
  const [draftWarnings, setDraftWarnings] = useState<string[]>([])
  const [draftSource, setDraftSource] = useState<DraftSource>('manual_text')
  const recogRef = useRef<SpeechRecognitionLike | null>(null)

  const [category, setCategory] = useState<IncidentCategory>('Waste and sanitation')
  const [severity, setSeverity] = useState<CitizenSeverity>('MEDIUM')
  const [title, setTitle] = useState('')
  const [landmark, setLandmark] = useState('')
  const [zoneLabel, setZoneLabel] = useState('Central')
  const [observedAt, setObservedAt] = useState(defaultLocalDatetime)
  const [showCoords, setShowCoords] = useState(false)
  const [correctedLat, setCorrectedLat] = useState('')
  const [correctedLng, setCorrectedLng] = useState('')
  const [description, setDescription] = useState('')
  const [photoName, setPhotoName] = useState<string>('')
  const [userConfirmed, setUserConfirmed] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const speechSupported = typeof window !== 'undefined' && getSpeechCtor() !== null
  const activeCopy = LANG_COPY[language]

  const toggleVoice = () => {
    if (listening && recogRef.current) {
      recogRef.current.stop()
      setListening(false)
      return
    }
    const Ctor = getSpeechCtor()
    if (!Ctor) {
      setVoiceNote('Browser speech recognition is unavailable here. You can still type or paste a note below.')
      return
    }
    try {
      const recog = new Ctor()
      recog.lang = activeCopy.bcp47
      recog.interimResults = false
      recog.maxAlternatives = 1
      recog.onresult = (ev) => {
        const res = ev.results?.[0]?.[0]?.transcript
        if (res) {
          setTranscript((prev) => (prev ? `${prev} ${res}` : res))
          setDraftSource('voice_draft')
          setVoiceNote(`Captured voice note in ${activeCopy.label}. Click "Extract editable draft" to review.`)
        }
      }
      recog.onerror = () => {
        setListening(false)
        setVoiceNote('Voice capture paused or microphone denied. Please type or paste your note below.')
      }
      recog.onend = () => setListening(false)
      recogRef.current = recog
      setListening(true)
      setVoiceNote(`Listening (${activeCopy.bcp47})… speak clearly, then stop.`)
      recog.start()
    } catch {
      setListening(false)
      setVoiceNote('Unable to start microphone capture. Please use the text input below.')
    }
  }

  const handleExtractDraft = async () => {
    if (transcript.trim().length < 4) {
      setNotice({ type: 'err', text: 'Enter or dictate a short complaint note first (at least 4 characters).' })
      return
    }
    setExtracting(true)
    setNotice(null)
    try {
      const draft = await extractCitizenReportDraft({
        language,
        transcript: transcript.trim(),
        source: draftSource === 'voice_draft' ? 'voice_draft' : 'transcript_draft',
      })
      setCategory(draft.suggested_category)
      setSeverity(draft.suggested_severity)
      setTitle(draft.suggested_title)
      if (draft.suggested_landmark) setLandmark(draft.suggested_landmark)
      if (draft.suggested_zone_label) setZoneLabel(draft.suggested_zone_label)
      setObservedAt(draft.suggested_observed_at)
      setDescription(draft.suggested_description)
      setDraftSource(draftSource === 'voice_draft' ? 'voice_draft' : 'transcript_draft')
      setDraftWarnings(draft.warnings)
      setUserConfirmed(false) // Require explicit user confirmation after extraction!
      setNotice({ type: 'ok', text: draft.review_notice })
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Unable to extract draft.',
      })
    } finally {
      setExtracting(false)
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!userConfirmed) {
      setNotice({
        type: 'err',
        text: 'Please tick the confirmation box after reviewing issue type, landmark, time, and description.',
      })
      return
    }
    const latNum = correctedLat.trim() === '' ? null : Number(correctedLat)
    const lngNum = correctedLng.trim() === '' ? null : Number(correctedLng)
    if ((latNum !== null && Number.isNaN(latNum)) || (lngNum !== null && Number.isNaN(lngNum))) {
      setNotice({ type: 'err', text: 'Optional corrected latitude/longitude must be valid numbers.' })
      return
    }

    setSubmitting(true)
    setNotice(null)
    try {
      const created = await submitCitizenReport({
        category,
        severity_impression: severity,
        title,
        landmark,
        zone_label: zoneLabel || undefined,
        observed_at: observedAt || undefined,
        corrected_lat: latNum,
        corrected_lng: lngNum,
        language,
        draft_source: draftSource,
        user_confirmed: true,
        description,
        photo_filename: photoName || undefined,
      })
      setTitle('')
      setLandmark('')
      setDescription('')
      setTranscript('')
      setPhotoName('')
      setCorrectedLat('')
      setCorrectedLng('')
      setDraftWarnings([])
      setDraftSource('manual_text')
      setUserConfirmed(false)
      setObservedAt(defaultLocalDatetime())
      setNotice({
        type: 'ok',
        text: `Report ${created.id} submitted for ${created.ward_code}. It is now in your personal report tracker.`,
      })
      onRefresh()
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Could not submit report.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  if (loading && !workspace) {
    return (
      <section className="panel" role="status">
        <p className="auth-card-sub">Loading your reporting workspace…</p>
      </section>
    )
  }

  if (!workspace?.ward_associated) {
    return (
      <section className="panel">
        <div className="ward-empty-box">
          <p>Associate your personal ward in Account Details before submitting civic issue reports.</p>
          <button type="button" className="auth-btn-primary" onClick={onGoToAccount}>
            Select your ward
          </button>
        </div>
      </section>
    )
  }

  return (
    <div className="cit-action-grid">
      <section className="panel" aria-label="Module 7 accessible multilingual complaint intake">
        <div className="panel-heading">
          <div>
            <h2>
              <FilePlus2 size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
              {activeCopy.heading} — {workspace.ward_code}
            </h2>
            <p>{workspace.ward_name || workspace.ward_code} · Module 7 accessible EN / HI / MR intake (zero API key required)</p>
          </div>
          <span className="status-pill status-active">
            <ShieldCheck size={12} style={{ verticalAlign: 'text-bottom', marginRight: 4 }} />
            Private to you
          </span>
        </div>

        <div className="m7-lang-row" role="group" aria-label="Report language selector">
          {(['en', 'hi', 'mr'] as ReportLanguage[]).map((code) => (
            <button
              key={code}
              type="button"
              className={`gh-preset-btn ${language === code ? 'active' : ''}`}
              aria-pressed={language === code}
              onClick={() => setLanguage(code)}
            >
              {LANG_COPY[code].label}
            </button>
          ))}
        </div>

        <div className="m7-voice-box" aria-label="Optional voice note and draft extraction">
          <div className="cit-list-head">
            <strong>Optional voice note / quick transcript draft ({activeCopy.label})</strong>
            <span className="cell-sub">
              {speechSupported ? 'Browser Speech API available' : 'Text fallback mode'} · Draft only (never auto-submitted)
            </span>
          </div>
          <textarea
            rows={2}
            aria-label="Voice transcript or complaint note"
            placeholder={activeCopy.voicePlaceholder}
            value={transcript}
            onChange={(e) => {
              setTranscript(e.target.value)
              if (draftSource === 'manual_text') setDraftSource('transcript_draft')
            }}
          />
          <div className="m4-actions">
            <button
              type="button"
              className={listening ? 'auth-btn-secondary m7-rec-active' : 'auth-btn-secondary'}
              onClick={toggleVoice}
              disabled={!speechSupported && !listening}
            >
              {listening ? <MicOff size={14} /> : <Mic size={14} />}
              {listening ? 'Stop dictation' : `Dictate (${activeCopy.bcp47})`}
            </button>
            <button
              type="button"
              className="auth-btn-primary"
              disabled={extracting || transcript.trim().length < 4}
              onClick={handleExtractDraft}
            >
              <Wand2 size={14} />
              {extracting ? 'Extracting…' : 'Extract editable draft'}
            </button>
          </div>
          {voiceNote && <small className="cell-sub" style={{ display: 'block', marginTop: 6 }}>{voiceNote}</small>}
          {draftWarnings.length > 0 && (
            <div className="auth-alert auth-alert-info" role="status" style={{ marginTop: 8 }}>
              <AlertTriangle size={13} style={{ verticalAlign: 'text-bottom', marginRight: 5 }} />
              {draftWarnings.join(' ')}
            </div>
          )}
        </div>

        <div className="m3-notice-bar">
          <Info size={14} />
          <span>{workspace.storage_notice}</span>
        </div>

        {notice && (
          <div className={`auth-alert auth-alert-${notice.type === 'ok' ? 'success' : 'error'}`} role="status">
            {notice.text}
          </div>
        )}

        <form className="m4-form" onSubmit={handleSubmit}>
          <div className="cit-form-2col">
            <label>
              <span>Issue category</span>
              <select value={category} onChange={(e) => setCategory(e.target.value as IncidentCategory)}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              <span>Severity impression</span>
              <select value={severity} onChange={(e) => setSeverity(e.target.value as CitizenSeverity)}>
                <option value="LOW">Low — minor upkeep</option>
                <option value="MEDIUM">Medium — needs attention</option>
                <option value="HIGH">High — safety / health risk</option>
              </select>
            </label>
          </div>

          <label>
            <span>Short title</span>
            <input
              type="text"
              required
              minLength={4}
              maxLength={120}
              placeholder="e.g. Overflowing community bin near bus stop"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>

          <div className="cit-form-2col">
            <label>
              <span>Nearest landmark / street (editable)</span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={160}
                placeholder="e.g. Outside Sector 17 gate"
                value={landmark}
                onChange={(e) => setLandmark(e.target.value)}
              />
            </label>
            <label>
              <span>Neighbourhood zone</span>
              <select value={zoneLabel} onChange={(e) => setZoneLabel(e.target.value)}>
                {ZONES.map((z) => (
                  <option key={z} value={z}>{z}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="cit-form-2col">
            <label>
              <span>Observed date &amp; time</span>
              <input
                type="datetime-local"
                value={observedAt}
                onChange={(e) => setObservedAt(e.target.value)}
              />
            </label>
            <label style={{ justifyContent: 'flex-end' }}>
              <span>Location precision</span>
              <button
                type="button"
                className={`gh-preset-btn ${showCoords ? 'active' : ''}`}
                aria-pressed={showCoords}
                onClick={() => setShowCoords((v) => !v)}
              >
                <MapPin size={13} /> {showCoords ? 'Hide coordinate correction' : 'Correct exact coordinates (optional)'}
              </button>
            </label>
          </div>

          {showCoords && (
            <div className="cit-form-2col">
              <label>
                <span>Corrected latitude (−90 to 90)</span>
                <input
                  type="number"
                  step="0.000001"
                  min={-90}
                  max={90}
                  placeholder="e.g. 19.076000"
                  value={correctedLat}
                  onChange={(e) => setCorrectedLat(e.target.value)}
                />
              </label>
              <label>
                <span>Corrected longitude (−180 to 180)</span>
                <input
                  type="number"
                  step="0.000001"
                  min={-180}
                  max={180}
                  placeholder="e.g. 72.998500"
                  value={correctedLng}
                  onChange={(e) => setCorrectedLng(e.target.value)}
                />
              </label>
            </div>
          )}

          <label>
            <span>Description</span>
            <textarea
              required
              rows={3}
              minLength={8}
              maxLength={1000}
              placeholder="Describe what you observed, how long it has been present, and any access details."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>

          <label>
            <span>Photo reference (optional · filename preview only, cloud upload pending)</span>
            <input
              type="file"
              accept="image/*"
              onChange={(e) => setPhotoName(e.target.files?.[0]?.name ?? '')}
            />
            {photoName && <small className="cell-sub">Selected locally: {photoName}</small>}
          </label>

          <label className="m7-confirm-check">
            <input
              type="checkbox"
              checked={userConfirmed}
              onChange={(e) => setUserConfirmed(e.target.checked)}
            />
            <span>
              I confirm the issue type, landmark, observed time, location, and description are accurate before submitting.
            </span>
          </label>

          <div className="m4-actions">
            <button type="submit" className="auth-btn-primary" disabled={submitting || !userConfirmed}>
              {submitting ? 'Submitting…' : 'Confirm & submit report'}
            </button>
          </div>
        </form>

        <div className="m7-inclusivity-notes">
          <p>
            <strong>No smartphone-only assumption:</strong> SMS/IVR intake, ward help-desk assisted entry,
            and offline queue sync are planned future scope so residents without smartphones are never excluded.
          </p>
          <p>
            <strong>Equity safeguard:</strong> Citizen reports <em>supplement</em> — never replace — CIVICLENS
            under-reporting detection (Model A &amp; Model B). Zero reports never means a ward is issue-free.
          </p>
        </div>
      </section>

      <section className="panel" aria-label="My submitted reports">
        <div className="panel-heading">
          <div>
            <h2>My Submitted Reports ({workspace.my_reports.length})</h2>
            <p>Only your own reports are shown here. Other residents' submissions remain private.</p>
          </div>
        </div>

        {workspace.my_reports.length === 0 ? (
          <div className="issue-empty-state" role="status">
            <strong>No reports submitted in this session yet</strong>
            <span>Reports you confirm and submit will appear here with duplicate-credit protection.</span>
          </div>
        ) : (
          <ul className="cit-list">
            {workspace.my_reports.map((rep) => (
              <li key={rep.id} className="cit-list-item">
                <div className="cit-list-head">
                  <strong>{rep.title}</strong>
                  <span className={`prio-badge prio-${rep.severity_impression.toLowerCase()}`}>
                    {rep.severity_impression}
                  </span>
                </div>
                <small className="cell-sub">
                  {rep.id} · {rep.category} · {rep.landmark}
                  {rep.zone_label ? ` (${rep.zone_label} zone)` : ''} · {rep.language.toUpperCase()} · {rep.draft_source.replace(/_/g, ' ')}
                </small>
                <small className="cell-sub" style={{ display: 'block' }}>
                  Observed: {rep.observed_at}
                  {rep.corrected_lat !== null && rep.corrected_lng !== null
                    ? ` · Pin: ${rep.corrected_lat.toFixed(5)}, ${rep.corrected_lng.toFixed(5)}`
                    : ''}
                  {' · '}{rep.status.replace(/_/g, ' ')}
                </small>
                <p>{rep.description}</p>
                {rep.photo_filename && (
                  <small className="cell-sub">Photo note: {rep.photo_filename} (local only)</small>
                )}
                <small className="cell-sub" style={{ display: 'block', marginTop: 4 }}>
                  {rep.status_note}
                </small>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
