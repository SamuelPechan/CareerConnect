import { FormEvent, useEffect, useState } from 'react'

import { useAuth } from '../auth/AuthContext'
import { api, type Opportunity, type OpportunityCreate, type OpportunityImportPreview } from '../lib/api'

type ApplicationsPageProps = { onNavigate: (path: string) => void }
type JobEntryMode = 'capture' | 'manual'

const emptyManualJob: OpportunityCreate = {
  title: '',
  company_name: '',
  location: '',
  job_url: '',
  source_platform: 'Manual entry',
  description: '',
  status: 'saved',
}

export default function ApplicationsPage({ onNavigate }: ApplicationsPageProps) {
  const { token } = useAuth()
  const [opportunities, setOpportunities] = useState<Opportunity[]>([])
  const [jobUrl, setJobUrl] = useState('')
  const [entryMode, setEntryMode] = useState<JobEntryMode>('manual')
  const [manualJob, setManualJob] = useState<OpportunityCreate>(emptyManualJob)
  const [preview, setPreview] = useState<OpportunityImportPreview | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isImporting, setIsImporting] = useState(false)
  const [isFillingManual, setIsFillingManual] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isSavingManual, setIsSavingManual] = useState(false)
  const [deletingJobId, setDeletingJobId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const loadOpportunities = async () => {
    if (!token) return
    setIsLoading(true)
    try {
      setOpportunities(await api.listOpportunities(token, new URLSearchParams({ sort_by: 'date_saved', sort_order: 'desc' })))
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to load jobs.')
    } finally {
      setIsLoading(false)
    }
  }

  // Refresh server-backed data when the authenticated session is ready.
  // eslint-disable-next-line react-hooks/set-state-in-effect, react-hooks/exhaustive-deps
  useEffect(() => { void loadOpportunities() }, [token])

  const importJob = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!token || !jobUrl.trim()) return
    setIsImporting(true)
    try {
      setPreview(await api.previewOpportunityImport(token, jobUrl.trim()))
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to read that job posting.')
      setPreview(null)
    } finally {
      setIsImporting(false)
    }
  }

  const fillManualFromLink = async () => {
    if (!token || !manualJob.job_url?.trim()) return
    setIsFillingManual(true)
    try {
      const imported = await api.previewOpportunityImport(token, manualJob.job_url.trim())
      setManualJob((current) => ({
        ...current,
        title: imported.title || current.title,
        company_name: imported.company_name || current.company_name,
        location: imported.location || current.location,
        job_url: imported.job_url || current.job_url,
        source_platform: imported.source_platform || current.source_platform,
        description: imported.description || current.description,
      }))
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to read that job link. You can still enter the details manually.')
    } finally {
      setIsFillingManual(false)
    }
  }

  const saveManualJob = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!token || !manualJob.title.trim() || !manualJob.company_name.trim()) return
    setIsSavingManual(true)
    try {
      await api.createOpportunity(token, {
        ...manualJob,
        title: manualJob.title.trim(),
        company_name: manualJob.company_name.trim(),
        location: manualJob.location?.trim() || undefined,
        job_url: manualJob.job_url?.trim() || undefined,
        source_platform: manualJob.source_platform?.trim() || 'Manual entry',
        description: manualJob.description?.trim() || undefined,
      })
      setManualJob(emptyManualJob)
      await loadOpportunities()
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to save this job.')
    } finally {
      setIsSavingManual(false)
    }
  }

  const deleteJob = async (opportunity: Opportunity) => {
    if (!token || !window.confirm(`Delete “${opportunity.title} at ${opportunity.company_name}”? This also removes its saved application history.`)) return
    setDeletingJobId(opportunity.id)
    try {
      await api.deleteOpportunity(token, opportunity.id)
      setOpportunities((current) => current.filter((item) => item.id !== opportunity.id))
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to delete this job.')
    } finally {
      setDeletingJobId(null)
    }
  }

  const saveImportedJob = async (findRecommendations = false) => {
    if (!token || !preview) return
    setIsSaving(true)
    try {
      const created = await api.createOpportunity(token, {
        title: preview.title,
        company_name: preview.company_name,
        location: preview.location || undefined,
        job_url: preview.job_url,
        source_platform: preview.source_platform,
        description: preview.description || undefined,
      })
      setPreview(null)
      setJobUrl('')
      await loadOpportunities()
      if (findRecommendations) onNavigate(`/recommendations/${created.id}`)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to save the imported job.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <main className="dashboard-shell">
      <nav className="topbar">
        <button className="brand brand-button" onClick={() => onNavigate('/')}>CareerConnect</button>
        <div className="nav-actions">
          <button className="text-button" onClick={() => onNavigate('/')}>Workspace</button>
          <button className="text-button" onClick={() => onNavigate('/networking')}>Contacts</button>
          <button className="text-button" onClick={() => onNavigate('/connections')}>Outreach</button>
        </div>
      </nav>
      <section className="page-content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">Start here</p>
            <h1>Start with a job.</h1>
            <p className="muted">Capture a role, review people, and move the right conversation forward.</p>
          </div>
        </div>
        {error && <p className="error-message" role="alert">{error}</p>}
        <section className="panel quick-start-card jobs-panel">
          <div className="section-heading"><div><p className="eyebrow">Start with a job</p><h2>{entryMode === 'capture' ? 'Use the optional capture shortcut' : 'Enter details or paste a link to fill them'}</h2></div></div>
          <div className="capture-kind-switch" role="group" aria-label="How should CareerConnect add this job?">
            <button type="button" className={entryMode === 'manual' ? 'capture-kind active' : 'capture-kind'} onClick={() => setEntryMode('manual')}>Enter manually · recommended</button>
            <button type="button" className={entryMode === 'capture' ? 'capture-kind active' : 'capture-kind'} onClick={() => setEntryMode('capture')}>Use Capture · optional</button>
          </div>
          {entryMode === 'capture' ? <>
            <p className="capture-guide-copy"><strong>Optional shortcut:</strong> Search LinkedIn, Indeed, or a company careers page. Open the exact public posting, click CareerConnect Capture, choose <strong>Capture as job</strong>, and review it here. You can always use <strong>Enter manually</strong> without installing anything.</p>
            <div className="extension-download-card">
              <div><p className="eyebrow">Optional convenience</p><h3>Capture a public page in one click</h3><p>This helper is not required. Download it only if you want a faster way to transfer the page you are reviewing into CareerConnect.</p></div>
              <a className="secondary-button extension-download-link" href="/careerconnect-capture.zip" download>Download optional extension</a>
              <ol className="extension-steps"><li>Unzip the download.</li><li>Open <strong>chrome://extensions</strong> and turn on <strong>Developer mode</strong>.</li><li>Choose <strong>Load unpacked</strong>, select the unzipped folder, and pin CareerConnect Capture.</li></ol>
            </div>
            <form onSubmit={importJob} className="opportunity-form">
              <label>Public job URL<input required type="url" value={jobUrl} onChange={(event) => setJobUrl(event.target.value)} placeholder="https://www.linkedin.com/jobs/view/..." /></label>
              <p className="privacy-note"><strong>Public links only.</strong> CareerConnect does not use cookies or private messages.</p>
              <button className="primary-button" disabled={isImporting}>{isImporting ? 'Reading public job details…' : 'Preview job'}</button>
            </form>
          </> : <>
            <p className="capture-guide-copy"><strong>Recommended — no extension required.</strong> Paste a public link and click <strong>Fill fields from link</strong>, or enter the two required fields yourself. Manual entry stays local to your CareerConnect workspace and does not use AI.</p>
            <form onSubmit={saveManualJob} className="opportunity-form">
              <div className="form-grid"><label>Job title<input required value={manualJob.title} onChange={(event) => setManualJob({ ...manualJob, title: event.target.value })} placeholder="Software Engineer" /></label><label>Company<input required value={manualJob.company_name} onChange={(event) => setManualJob({ ...manualJob, company_name: event.target.value })} placeholder="Company name" /></label><label>Location <span className="label-hint">optional</span><input value={manualJob.location || ''} onChange={(event) => setManualJob({ ...manualJob, location: event.target.value })} placeholder="Remote or city" /></label><label>Source <span className="label-hint">optional</span><input value={manualJob.source_platform || ''} onChange={(event) => setManualJob({ ...manualJob, source_platform: event.target.value })} placeholder="LinkedIn, Indeed, company site" /></label></div>
              <div className="manual-url-row"><label>Public job URL <span className="label-hint">optional</span><input type="url" value={manualJob.job_url || ''} onChange={(event) => setManualJob({ ...manualJob, job_url: event.target.value })} placeholder="https://…" /></label><button type="button" className="secondary-button" onClick={() => void fillManualFromLink()} disabled={isFillingManual || !manualJob.job_url?.trim()}>{isFillingManual ? 'Filling fields…' : 'Fill fields from link'}</button></div>
              <label>Description <span className="label-hint">optional</span><textarea value={manualJob.description || ''} onChange={(event) => setManualJob({ ...manualJob, description: event.target.value })} placeholder="Paste a short public description if useful." /></label>
              <button className="primary-button" disabled={isSavingManual}>{isSavingManual ? 'Saving job…' : 'Save job'}</button>
            </form>
          </>}
        </section>
        {preview && <section className="panel import-preview-card"><div className="section-heading"><div><p className="eyebrow">Review before saving</p><h2>{preview.title}</h2><p className="muted">{preview.company_name}{preview.location ? ` · ${preview.location}` : ''} · {preview.source_platform}</p></div><button type="button" className="text-button" onClick={() => setPreview(null)}>Discard</button></div><p className="preview-description">{preview.description || 'No public description was available.'}</p><div className="card-actions"><button type="button" className="primary-button" onClick={() => void saveImportedJob(false)} disabled={isSaving}>{isSaving ? 'Saving job…' : 'Save job'}</button><button type="button" className="secondary-button" onClick={() => void saveImportedJob(true)} disabled={isSaving}>Save and find recommendations</button><a className="text-button" href={preview.job_url} target="_blank" rel="noreferrer">Open original posting ↗</a></div></section>}
        <section>
          <div className="section-heading"><div><p className="eyebrow">Your workspace</p><h2>Saved jobs</h2></div><span className="count-badge">{opportunities.length}</span></div>
          {isLoading ? <p className="muted">Loading jobs…</p> : opportunities.length === 0 ? <div className="empty-state panel"><h3>No jobs yet</h3><p className="muted">Enter a job manually or optionally use Capture to start.</p></div> : <div className="opportunity-list">{opportunities.map((opportunity) => <article className="opportunity-card" key={opportunity.id}><span className="card-status">{opportunity.status.replaceAll('_', ' ')}</span><strong>{opportunity.title}</strong><span>{opportunity.company_name}{opportunity.location ? ` · ${opportunity.location}` : ''}</span><small>{opportunity.source_platform || 'Source not added'}</small><div className="card-actions"><button className="secondary-button" onClick={() => onNavigate(`/recommendations/${opportunity.id}`)}>Find recommendations</button>{opportunity.job_url && <a className="text-button" href={opportunity.job_url} target="_blank" rel="noreferrer">View posting ↗</a>}<button className="secondary-button danger-button" onClick={() => void deleteJob(opportunity)} disabled={deletingJobId === opportunity.id}>{deletingJobId === opportunity.id ? 'Deleting…' : 'Delete job'}</button></div></article>)}</div>}
        </section>
      </section>
    </main>
  )
}
