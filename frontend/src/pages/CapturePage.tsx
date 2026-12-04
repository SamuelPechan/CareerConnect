import { FormEvent, useState } from 'react'

import { useAuth } from '../auth/AuthContext'
import { api, type ContactCreate, type OpportunityCreate } from '../lib/api'

type CapturePageProps = { onNavigate: (path: string) => void }
type CaptureKind = 'job' | 'contact'

type CaptureSeed = {
  kind: CaptureKind
  url: string
  title: string
  heading: string
  description: string
  platform: string
}

const detectPlatform = (url: string) => {
  try {
    const hostname = new URL(url).hostname.toLowerCase()
    if (hostname.includes('linkedin')) return 'LinkedIn'
    if (hostname.includes('indeed')) return 'Indeed'
    if (hostname.includes('joinhandshake')) return 'Handshake'
    return hostname.replace(/^www\./, '') || 'Public web'
  } catch {
    return 'Public web'
  }
}

const readSeed = (): CaptureSeed => {
  const params = new URLSearchParams(window.location.search)
  const url = params.get('url') || ''
  const title = params.get('title') || ''
  const heading = params.get('heading') || ''
  const platform = params.get('platform') || detectPlatform(url)
  const inferredKind = params.get('kind') === 'contact' ? 'contact' : 'job'
  return {
    kind: inferredKind,
    url,
    title,
    heading,
    description: params.get('description') || '',
    platform,
  }
}

export default function CapturePage({ onNavigate }: CapturePageProps) {
  const { token } = useAuth()
  const seed = readSeed()
  const parts = (seed.title || seed.heading).split(/\s*[|•·]\s*/).map((part) => part.trim()).filter(Boolean)
  const inferredTitle = seed.heading || parts[0] || seed.title || 'Captured opportunity'
  const inferredCompany = parts.length > 1 ? parts[1] : seed.platform
  const inferredName = seed.heading || parts[0] || seed.title || 'Captured contact'
  const [kind, setKind] = useState<CaptureKind>(seed.kind)
  const [job, setJob] = useState<OpportunityCreate>({
    title: inferredTitle,
    company_name: inferredCompany,
    job_url: seed.url,
    source_platform: seed.platform,
    description: seed.description,
    status: 'saved',
  })
  const [contact, setContact] = useState<ContactCreate>({
    name: inferredName,
    job_title: '',
    company_name: inferredCompany,
    school: '',
    relationship_reason: '',
    source_platform: seed.platform,
    profile_url: seed.url,
    notes: seed.description,
  })
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const saveCapture = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!token) return
    setIsSaving(true)
    setError(null)
    try {
      if (kind === 'job') {
        await api.createOpportunity(token, {
          ...job,
          title: job.title.trim(),
          company_name: job.company_name.trim(),
          job_url: job.job_url?.trim() || undefined,
          source_platform: job.source_platform?.trim() || undefined,
          description: job.description?.trim() || undefined,
        })
        onNavigate('/applications')
      } else {
        const created = await api.createContact(token, {
          ...contact,
          name: contact.name.trim(),
          job_title: contact.job_title?.trim() || undefined,
          company_name: contact.company_name.trim(),
          school: contact.school?.trim() || undefined,
          profile_url: contact.profile_url?.trim() || undefined,
          notes: contact.notes?.trim() || undefined,
        })
        onNavigate('/message-drafts/' + created.id)
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to save this capture.')
    } finally {
      setIsSaving(false)
    }
  }

  if (!token) return <main className="shell"><p>Preparing your capture…</p></main>

  return (
    <main className="dashboard-shell">
      <nav className="topbar">
        <button className="brand brand-button" onClick={() => onNavigate('/')}>CareerConnect</button>
        <div className="nav-actions"><button className="text-button" onClick={() => onNavigate('/applications')}>Jobs</button><button className="text-button" onClick={() => onNavigate('/networking')}>Contacts</button></div>
      </nav>
      <section className="page-content capture-page">
        <div className="page-heading"><div><p className="eyebrow">One-click capture</p><h1>Review this page before saving it.</h1><p className="muted">CareerConnect received basic metadata from the page you chose. It did not receive your password, cookies, inbox, or connection list.</p></div></div>
        <p className="capture-guide-copy"><strong>Optional Capture workflow:</strong> Search online first, open the exact public page, and use the Chrome capture button. Edit the captured fields here before saving. You can always add the same information manually from the main workspace.</p>
        {error && <p className="error-message" role="alert">{error}</p>}
        <section className="panel capture-source-card">
          <div><p className="eyebrow">Captured source</p><h2>{seed.title || seed.heading || 'Current page'}</h2><p className="muted">{seed.platform} · {seed.url || 'No URL supplied'}</p></div>
          {seed.description && <p className="capture-description">{seed.description}</p>}
          {seed.url && <a className="external-link" href={seed.url} target="_blank" rel="noreferrer">Open source in a new tab ↗</a>}
        </section>
        <section className="panel capture-form-card">
          <div className="capture-kind-switch" role="group" aria-label="What should CareerConnect save?">
            <button type="button" className={kind === 'job' ? 'capture-kind active' : 'capture-kind'} onClick={() => setKind('job')}>Save as job</button>
            <button type="button" className={kind === 'contact' ? 'capture-kind active' : 'capture-kind'} onClick={() => setKind('contact')}>Save as person</button>
          </div>
          <p className="privacy-note"><strong>Review step:</strong> edit any inferred fields before saving. Saving a person means you have verified that person from the public source.</p>
          <form className="opportunity-form" onSubmit={saveCapture}>
            {kind === 'job' ? <>
              <div className="form-grid"><label>Job title<input required value={job.title} onChange={(event) => setJob({ ...job, title: event.target.value })} /></label><label>Company<input required value={job.company_name} onChange={(event) => setJob({ ...job, company_name: event.target.value })} /></label><label>Source platform<input value={job.source_platform || ''} onChange={(event) => setJob({ ...job, source_platform: event.target.value })} /></label><label>Job URL<input type="url" value={job.job_url || ''} onChange={(event) => setJob({ ...job, job_url: event.target.value })} /></label></div>
              <label>Description <span className="label-hint">optional</span><textarea value={job.description || ''} onChange={(event) => setJob({ ...job, description: event.target.value })} /></label>
              <button className="primary-button" type="submit" disabled={isSaving}>{isSaving ? 'Saving job…' : 'Save job to CareerConnect'}</button>
            </> : <>
              <div className="form-grid"><label>Name<input required value={contact.name} onChange={(event) => setContact({ ...contact, name: event.target.value })} /></label><label>Role <span className="label-hint">optional</span><input value={contact.job_title || ''} onChange={(event) => setContact({ ...contact, job_title: event.target.value })} /></label><label>Company<input required value={contact.company_name} onChange={(event) => setContact({ ...contact, company_name: event.target.value })} /></label><label>School <span className="label-hint">optional</span><input value={contact.school || ''} onChange={(event) => setContact({ ...contact, school: event.target.value })} placeholder="e.g. Cal Poly Pomona" /></label><label>Source platform<input value={contact.source_platform} onChange={(event) => setContact({ ...contact, source_platform: event.target.value })} /></label></div>
              <label>Public profile URL <span className="label-hint">optional</span><input type="url" value={contact.profile_url || ''} onChange={(event) => setContact({ ...contact, profile_url: event.target.value })} /></label>
              <label>Why is this person relevant?<textarea required value={contact.relationship_reason} onChange={(event) => setContact({ ...contact, relationship_reason: event.target.value })} placeholder="e.g. We both attended Cal Poly Pomona" /></label>
              <label>Review notes <span className="label-hint">optional</span><textarea value={contact.notes || ''} onChange={(event) => setContact({ ...contact, notes: event.target.value })} /></label>
              <button className="primary-button" type="submit" disabled={isSaving}>{isSaving ? 'Saving person…' : 'Save person and prepare a draft'}</button>
            </>}
          </form>
        </section>
      </section>
    </main>
  )
}
