import { useEffect, useState } from 'react'

import { useAuth } from '../auth/AuthContext'
import { api, type DashboardSummary, type Opportunity } from '../lib/api'

type DashboardPageProps = { onNavigate: (path: string) => void }

export default function DashboardPage({ onNavigate }: DashboardPageProps) {
  const { user, profile, token, logout } = useAuth()
  const [summary, setSummary] = useState<DashboardSummary | null>(null)
  const [opportunities, setOpportunities] = useState<Opportunity[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!token) return
    Promise.all([
      api.getDashboardSummary(token),
      api.listOpportunities(token, new URLSearchParams({ sort_by: 'date_saved', sort_order: 'desc' })),
    ]).then(([nextSummary, nextOpportunities]) => {
      setSummary(nextSummary)
      setOpportunities(nextOpportunities.slice(0, 3))
    }).catch((caught: unknown) => {
      setError(caught instanceof Error ? caught.message : 'Unable to load your workspace.')
    })
  }, [token])

  return (
    <main className="dashboard-shell">
      <nav className="topbar">
        <button className="brand brand-button" onClick={() => onNavigate('/')}>CareerConnect</button>
        <div className="nav-actions">
          <button className="text-button" onClick={() => onNavigate('/applications')}>Jobs</button>
          <button className="text-button" onClick={() => onNavigate('/networking')}>Contacts</button>
          <button className="text-button" onClick={() => onNavigate('/connections')}>Outreach</button>
          <button className="text-button" onClick={() => void logout()}>Log out</button>
        </div>
      </nav>
      <section className="dashboard-content workspace-home">
        <p className="eyebrow">Your workspace</p>
        <h1>Turn a job into a focused outreach plan.</h1>
        <p className="muted">Welcome{profile?.major ? `, ${profile.major} student` : ''}. Follow one focused path from a job to a reviewed outreach message.</p>
        {error && <p className="error-message" role="alert">{error}</p>}
        <section className="workflow-steps" aria-label="CareerConnect workflow">
          <article className="workflow-step workflow-job"><span>1</span><div><strong>Add a job</strong><p>Enter it manually, paste a link, or use the optional capture helper.</p></div></article>
          <article className="workflow-step workflow-research"><span>2</span><div><strong>Find and verify a person</strong><p>Use public research, manual entry, or optional capture.</p></div></article>
          <article className="workflow-step workflow-outreach"><span>3</span><div><strong>Take the next step</strong><p>Copy, send, and track the follow-up.</p></div></article>
        </section>
        <section className="dashboard-callout panel"><div><p className="eyebrow">Recommended next step</p><h2>Start with a job posting.</h2><p className="muted"><strong>No extension required.</strong> Enter the job details or paste a public link. If you prefer, the optional Capture helper can fill the form from the page you are reviewing.</p><p><a className="text-button" href="/careerconnect-capture.zip" download>Optional: download Capture</a></p></div><button className="primary-button" onClick={() => onNavigate('/applications')}>Add a job</button></section>
        <section className="workspace-summary">
          <article className="metric-card"><span>Saved jobs</span><strong>{summary?.total_saved_opportunities ?? '—'}</strong><small>Roles in your workspace</small></article>
          <article className="metric-card"><span>People saved</span><strong>{summary?.total_contacts ?? '—'}</strong><small>Reviewed relationship candidates</small></article>
          <article className="metric-card"><span>Follow-ups</span><strong>{summary?.upcoming_follow_ups ?? '—'}</strong><small>Upcoming reminders</small></article>
        </section>
        <section>
          <div className="section-heading"><div><p className="eyebrow">Recent work</p><h2>Saved jobs</h2></div>{opportunities.length > 0 && <button className="text-button" onClick={() => onNavigate('/applications')}>View all</button>}</div>
          {opportunities.length === 0 ? <div className="empty-state panel"><h3>No jobs yet</h3><p className="muted">Enter a job manually or optionally use Capture to start.</p></div> : <div className="opportunity-list">{opportunities.map((opportunity) => <article className="opportunity-card" key={opportunity.id}><span className="card-status">{opportunity.status.replaceAll('_', ' ')}</span><strong>{opportunity.title}</strong><span>{opportunity.company_name}</span><div className="card-actions"><button className="secondary-button" onClick={() => onNavigate(`/recommendations/${opportunity.id}`)}>Find recommendations</button></div></article>)}</div>}
        </section>
        <p className="privacy-note"><strong>Safety:</strong> You approve every saved person and every message. CareerConnect never stores external passwords or sends outreach automatically.</p>
        <p className="muted signed-in-note">Signed in as {user?.email}.</p>
      </section>
    </main>
  )
}
