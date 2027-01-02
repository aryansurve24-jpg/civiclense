import { apiRequest } from './api'
import type { IncidentCategory } from '../types/dashboard'

export type CitizenSeverity = 'LOW' | 'MEDIUM' | 'HIGH'
export type CitizenFieldActivityType = 'cleanup' | 'collection' | 'segregation' | 'awareness'
export type ReportLanguage = 'en' | 'hi' | 'mr'
export type DraftSource = 'manual_text' | 'voice_draft' | 'transcript_draft'

export interface CitizenReportDraftResponse {
  language: ReportLanguage
  transcript: string
  suggested_category: IncidentCategory
  suggested_severity: CitizenSeverity
  suggested_title: string
  suggested_landmark: string
  suggested_zone_label: string | null
  suggested_observed_at: string
  suggested_description: string
  extraction_method: 'local_multilingual_rules'
  auto_submitted: false
  warnings: string[]
  review_notice: string
}

export interface CitizenSubmittedReport {
  id: string
  user_id: string
  ward_code: string
  category: IncidentCategory
  title: string
  description: string
  severity_impression: CitizenSeverity
  landmark: string
  zone_label: string | null
  observed_at: string
  corrected_lat: number | null
  corrected_lng: number | null
  language: ReportLanguage
  draft_source: DraftSource
  user_confirmed: boolean
  photo_filename: string | null
  status: 'SUBMITTED' | 'UNDER_REVIEW' | 'LINKED_TO_INCIDENT'
  created_at: string
  status_note: string
}

export interface CitizenCleanupMission {
  id: string
  ward_code: string
  ward_name: string
  title: string
  category: IncidentCategory
  scheduled_date: string
  meeting_landmark: string
  target_zone: string
  organiser_label: string
  slots_total: number
  slots_taken: number
  joined_by_me: boolean
  status: 'OPEN' | 'FULL'
}

export interface CitizenFieldActivityLog {
  id: string
  user_id: string
  ward_code: string
  mission_id: string | null
  activity_type: CitizenFieldActivityType
  category: IncidentCategory
  waste_weight_kg: number
  location_note: string
  summary: string
  verification_status: 'PENDING_VERIFICATION' | 'VERIFIED' | 'NEEDS_INFO'
  created_at: string
  verification_note: string
}

export interface CitizenActionSummary {
  my_reports_count: number
  my_joined_missions_count: number
  my_logged_activities_count: number
  my_pending_waste_kg: number
  my_verified_waste_kg: number
}

export interface CitizenWorkspaceResponse {
  ward_associated: boolean
  ward_code: string | null
  ward_name: string | null
  storage_notice: string
  verification_policy: string
  summary: CitizenActionSummary
  my_reports: CitizenSubmittedReport[]
  missions: CitizenCleanupMission[]
  my_activities: CitizenFieldActivityLog[]
}

export async function fetchCitizenWorkspace(): Promise<CitizenWorkspaceResponse> {
  return apiRequest<CitizenWorkspaceResponse>('/api/citizen/workspace')
}

export async function extractCitizenReportDraft(payload: {
  language: ReportLanguage
  transcript: string
  source: 'voice_draft' | 'transcript_draft'
}): Promise<CitizenReportDraftResponse> {
  return apiRequest<CitizenReportDraftResponse>('/api/citizen/reports/extract-draft', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function submitCitizenReport(payload: {
  category: IncidentCategory
  title: string
  description: string
  severity_impression: CitizenSeverity
  landmark: string
  zone_label?: string
  observed_at?: string
  corrected_lat?: number | null
  corrected_lng?: number | null
  language?: ReportLanguage
  draft_source?: DraftSource
  user_confirmed: boolean
  photo_filename?: string
}): Promise<CitizenSubmittedReport> {
  return apiRequest<CitizenSubmittedReport>('/api/citizen/reports', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function toggleCitizenMissionRsvp(missionId: string): Promise<CitizenCleanupMission> {
  return apiRequest<CitizenCleanupMission>(
    `/api/citizen/missions/${encodeURIComponent(missionId)}/toggle-rsvp`,
    { method: 'POST' }
  )
}

export async function logCitizenFieldActivity(payload: {
  activity_type: CitizenFieldActivityType
  category: IncidentCategory
  mission_id?: string
  waste_weight_kg: number
  location_note: string
  summary: string
}): Promise<CitizenFieldActivityLog> {
  return apiRequest<CitizenFieldActivityLog>('/api/citizen/field-activities', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}
