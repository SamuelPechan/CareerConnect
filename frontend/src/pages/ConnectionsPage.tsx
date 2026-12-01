import { useEffect, useState } from 'react'

import { useAuth } from '../auth/AuthContext'
import { api, type LinkedInStatus } from '../lib/api'

type ConnectionsPageProps = { onNavigate: (path: string) => void }

export default function ConnectionsPage({ onNavigate }: ConnectionsPageProps) {
  const { token } = useAuth()
  const [status, setStatus] = useState<LinkedInStatus | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isWorking, setIsWorking] = useState(false)
  const [notice, setNotice] = useState<string | null>(() => {
    const result = new URLSearchParams(window.location.search).get('linkedin')
    return result === 'connected'
      ? 'LinkedIn was connected. Review the access status below before syncing.'
      : result === 'cancelled'
        ? 'LinkedIn connection was cancelled. No account data was saved.'
        : null
  })
  const [error, setError] = useState<string | null>(() => (
    new URLSearchParams(window.location.search).get('linkedin') === 'error'
      ? 'LinkedIn could not be connected. No account data was saved.'
      : null
  ))

  const loadStatus = async () => {
    if (!token) return
    try {
      setStatus(await api.getLinkedInStatus(token))
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to load connected accounts.')
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    // The async loader updates server-backed state after this page mounts.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadStatus()
  // This page intentionally loads once for the authenticated session.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  const connectLinkedIn = async () => {
    if (!token) return
    setIsWorking(true)
    try {
      const result = await api.startLinkedIn(token)
      window.location.assign(result.authorization_url)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'LinkedIn is not configured yet.')
      setIsWorking(false)
    }
  }

  const syncLinkedIn = async () => {
    if (!token) return
    setIsWorking(true)
    try {
      const result = await api.syncLinkedIn(token)
      setNotice(`${result.message} ${result.synced_count} records were refreshed.`)
      await loadStatus()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'LinkedIn connection sync is unavailable.')
    } finally {
      setIsWorking(false)
    }
  }

  const disconnectLinkedIn = async () => {
    if (!token || !window.confirm('Disconnect LinkedIn and delete its locally synced connection records?')) return
    setIsWorking(true)
    try {
      await api.disconnectLinkedIn(token)
      setNotice('LinkedIn was disconnected and its locally synced connection records were deleted.')
      await loadStatus()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to disconnect LinkedIn.')
    } finally {
      setIsWorking(false)
    }
  }

  if (isLoading) return <main className="shell"><p>Loading connected accounts…</p></main>

  return (
    <main className="dashboard-shell">
      <nav className="topbar">
        <button className="brand brand-button" onClick={() => onNavigate('/')}>CareerConnect</button>
        <div className="nav-actions">
          <button className="text-button" onClick={() => onNavigate('/applications')}>Jobs</button>
          <button className="text-button" onClick={() => onNavigate('/networking')}>Contacts</button>
        </div>
      </nav>
      <section className="page-content connections-page">
        <div className="page-heading"><div><p className="eyebrow">Connected accounts</p><h1>Bring your permitted career data together.</h1><p className="muted">CareerConnect uses official provider authorization only. It never asks for a LinkedIn or Handshake password, scrapes private pages, or sends a message without a separate supported permission.</p></div></div>
        {notice && <p className="success-message" role="status">{notice}</p>}
        {error && <p className="error-message" role="alert">{error}</p>}
        <section className="integration-grid">
          <article className="panel integration-card">
            <div className="integration-card-heading"><div><p className="eyebrow">Professional network</p><h2>LinkedIn</h2></div><span className={`integration-status ${status?.connected ? 'connected' : ''}`}>{status?.connected ? 'Connected' : 'Not connected'}</span></div>
            <p className="muted">Sign in through LinkedIn’s authorization screen. Connection syncing appears only if LinkedIn grants this app the restricted first-degree connection permission.</p>
            <p className="privacy-note"><strong>Current status:</strong> {status?.message || 'Loading status…'}</p>
            {status?.connected && <dl className="integration-details"><dt>Account</dt><dd>{status.display_name || 'LinkedIn member'}</dd><dt>Synced records</dt><dd>{status.connection_count}</dd><dt>Message sending</dt><dd>{status.capabilities.messaging ? 'Provider-enabled, still requires review' : 'Draft and manual send only'}</dd></dl>}
            <div className="card-actions">
              {!status?.connected && <button className="primary-button" onClick={() => void connectLinkedIn()} disabled={!status?.configured || isWorking}>{isWorking ? 'Opening LinkedIn…' : 'Connect LinkedIn'}</button>}
              {status?.connected && status.capabilities.connections && <button className="primary-button" onClick={() => void syncLinkedIn()} disabled={isWorking}>{isWorking ? 'Syncing…' : 'Sync first-degree connections'}</button>}
              {status?.connected && <button className="text-button danger-button" onClick={() => void disconnectLinkedIn()} disabled={isWorking}>Disconnect and delete synced data</button>}
            </div>
            {!status?.configured && <p className="label-hint">The backend still needs a LinkedIn Developer app client ID, secret, and exact callback URL before this button can be used.</p>}
          </article>
          <article className="panel integration-card">
            <div className="integration-card-heading"><div><p className="eyebrow">Job board</p><h2>Indeed</h2></div><span className="integration-status">Job import</span></div>
            <p className="muted">CareerConnect can track an Indeed job URL when public metadata is available. Indeed does not provide a general personal connection graph for this workflow, so it will not be treated as a contact source.</p>
            <span className="label-hint">No account sign-in required.</span>
          </article>
          <article className="panel integration-card">
            <div className="integration-card-heading"><div><p className="eyebrow">University network</p><h2>Handshake</h2></div><span className="integration-status">Partner required</span></div>
            <p className="muted">Handshake access is kept separate until a university or Career Services partnership grants an approved API integration. CareerConnect will not request or store your Handshake password.</p>
            <span className="label-hint">Public job links can still be saved when supported.</span>
          </article>
        </section>
        <section className="panel integration-safety"><p className="eyebrow">Recommendation safety</p><h2>What happens after a connection sync?</h2><p className="muted">CareerConnect can match permitted first-degree connection records to a job and save the recommendation run. It will show the source, require you to verify the person, and create a draft for review. Automatic sending remains off unless a provider explicitly grants a messaging capability and you separately approve that action.</p></section>
      </section>
    </main>
  )
}
