import { useEffect, useMemo, useState } from 'react'

import { useAuth } from '../auth/AuthContext'
import { api, isUnverifiedSearchPlan, type Contact, type LinkedInStatus, type MessageDraft } from '../lib/api'

type ConnectionsPageProps = { onNavigate: (path: string) => void }

const formatDate = (value: string) => new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
}).format(new Date(value))

const contextText = (draft: MessageDraft, key: string) => {
  const value = draft.generated_context[key]
  return typeof value === 'string' ? value : ''
}

const messageTypeLabel = (messageType: string) => {
  if (messageType === 'linkedin') return 'LinkedIn'
  if (messageType === 'email') return 'Email'
  if (messageType === 'informational_interview') return 'Informational interview'
  return 'Thank-you note'
}

const externalLinkLabel = (value: string) => {
  try {
    const parsed = new URL(value)
    if ((parsed.hostname.includes('google.') || parsed.hostname.includes('bing.')) && parsed.pathname.includes('search')) {
      return 'View search results ↗'
    }
  } catch {
    return 'View public page ↗'
  }
  return 'View public profile ↗'
}

export default function ConnectionsPage({ onNavigate }: ConnectionsPageProps) {
  const { token } = useAuth()
  const [status, setStatus] = useState<LinkedInStatus | null>(null)
  const [drafts, setDrafts] = useState<MessageDraft[]>([])
  const [contacts, setContacts] = useState<Contact[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isWorking, setIsWorking] = useState(false)
  const [workingDraftId, setWorkingDraftId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(() => {
    const result = new URLSearchParams(window.location.search).get('linkedin')
    return result === 'connected'
      ? 'LinkedIn is connected. Your outreach queue is ready below.'
      : result === 'cancelled'
        ? 'LinkedIn connection was cancelled. No account data was saved.'
        : null
  })
  const [error, setError] = useState<string | null>(() => (
    new URLSearchParams(window.location.search).get('linkedin') === 'error'
      ? 'LinkedIn could not be connected. No account data was saved.'
      : null
  ))

  const loadWorkspace = async () => {
    if (!token) return
    try {
      const [nextStatus, nextDrafts, nextContacts] = await Promise.all([
        api.getLinkedInStatus(token),
        api.listMessageDrafts(token),
        api.listContacts(token),
      ])
      setStatus(nextStatus)
      setDrafts(nextDrafts)
      setContacts(nextContacts)
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to load outreach data.')
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    // The async loader updates server-backed state after this page mounts.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadWorkspace()
  // This page intentionally loads once for the authenticated session.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  const contactById = useMemo(() => new Map(contacts.map((contact) => [contact.id, contact])), [contacts])
  const activeDrafts = drafts.filter((draft) => draft.status !== 'archived')
  const pendingDrafts = activeDrafts.filter((draft) => draft.status !== 'sent')
  const sentDrafts = activeDrafts.filter((draft) => draft.status === 'sent')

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
      await loadWorkspace()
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
      await loadWorkspace()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to disconnect LinkedIn.')
    } finally {
      setIsWorking(false)
    }
  }

  const updateDraftStatus = async (draft: MessageDraft, nextStatus: string, successMessage: string) => {
    if (!token) return
    setWorkingDraftId(draft.id)
    try {
      const updated = await api.updateMessageDraft(token, draft.id, { status: nextStatus })
      setDrafts((current) => current.map((item) => item.id === updated.id ? updated : item))
      setNotice(successMessage)
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to update this draft.')
    } finally {
      setWorkingDraftId(null)
    }
  }

  const deleteDraft = async (draft: MessageDraft) => {
    if (!token || !window.confirm('Delete this message draft? This cannot be undone.')) return
    setWorkingDraftId(draft.id)
    try {
      await api.deleteMessageDraft(token, draft.id)
      setDrafts((current) => current.filter((item) => item.id !== draft.id))
      setNotice('Draft deleted.')
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to delete this draft.')
    } finally {
      setWorkingDraftId(null)
    }
  }

  const copyDraft = async (draft: MessageDraft) => {
    if (!token) return
    setWorkingDraftId(draft.id)
    try {
      await navigator.clipboard.writeText(draft.body)
      const updated = await api.updateMessageDraft(token, draft.id, { status: 'copied' })
      setDrafts((current) => current.map((item) => item.id === updated.id ? updated : item))
      setNotice('Draft copied. Open the platform, review it once more, and send it there yourself.')
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to copy this draft.')
    } finally {
      setWorkingDraftId(null)
    }
  }

  const handoffDraft = async (draft: MessageDraft) => {
    const contact = contactById.get(draft.contact_id)
    if (!contact?.profile_url) {
      await copyDraft(draft)
      return
    }
    if (!token) return
    setWorkingDraftId(draft.id)
    try {
      await navigator.clipboard.writeText(draft.body)
      const updated = await api.updateMessageDraft(token, draft.id, { status: 'copied' })
      setDrafts((current) => current.map((item) => item.id === updated.id ? updated : item))
      window.open(contact.profile_url, '_blank', 'noopener,noreferrer')
      setNotice('Draft copied and the public source opened. Review it once more before sending.')
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to prepare this handoff.')
    } finally {
      setWorkingDraftId(null)
    }
  }

  if (isLoading) return <main className="shell"><p>Loading your outreach workspace…</p></main>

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
        <div className="page-heading">
          <div>
            <p className="eyebrow">Accounts &amp; outreach</p>
            <h1>Turn a good introduction into a thoughtful next step.</h1>
            <p className="muted">Review saved drafts, open the right profile, and keep follow-ups in one place. CareerConnect never sends a message without you.</p>
          </div>
          <button className="primary-button" onClick={() => onNavigate('/networking')}>Open contacts</button>
        </div>
        {notice && <p className="success-message" role="status">{notice}</p>}
        {error && <p className="error-message" role="alert">{error}</p>}

        <section className="outreach-summary-grid" aria-label="Outreach summary">
          <article className="panel outreach-metric"><span>LinkedIn</span><strong>{status?.connected ? 'Connected' : status?.configured ? 'Ready to connect' : 'Setup needed'}</strong><small>{status?.connected ? 'Basic account access is active.' : 'Use official authorization only.'}</small></article>
          <article className="panel outreach-metric"><span>Drafts to review</span><strong>{pendingDrafts.length}</strong><small>Copy, review, and send on the external platform.</small></article>
          <article className="panel outreach-metric"><span>Marked sent</span><strong>{sentDrafts.length}</strong><small>Keep your outreach history together.</small></article>
        </section>

        <section className="panel outreach-queue">
          <div className="section-heading">
            <div><p className="eyebrow">Next actions</p><h2>Outreach queue</h2></div>
            <span className="count-badge">{pendingDrafts.length} waiting</span>
          </div>
          <p className="muted">These are drafts you have already created. Selecting an action below does not send anything automatically.</p>
          {pendingDrafts.length === 0 ? (
            <div className="empty-state outreach-empty">
              <h3>No drafts waiting</h3>
              <p className="muted">Save a verified person from recommendations or add them manually from a job’s research page. The optional Capture shortcut can help fill in a public profile, but it is not required.</p>
              <button className="secondary-button" onClick={() => onNavigate('/networking')}>Go to contacts</button>
            </div>
          ) : (
            <div className="outreach-list">
              {pendingDrafts.map((draft) => {
                const contact = contactById.get(draft.contact_id)
                const name = contact?.name || contextText(draft, 'contact_name') || 'Saved contact'
                const company = contact?.company_name || contextText(draft, 'company_name') || 'Company not listed'
                const role = contact?.job_title || contextText(draft, 'job_title') || 'Role not listed'
                const isDraftWorking = workingDraftId === draft.id
                const isUnverified = isUnverifiedSearchPlan(contact)
                return (
                  <article className={isUnverified ? 'outreach-item outreach-item-unverified' : 'outreach-item'} key={draft.id}>
                    <div className="outreach-item-copy">
                      <div className="outreach-item-heading"><div><span className="eyebrow">{messageTypeLabel(draft.message_type)}</span><h3>{name}</h3></div><span className={`outreach-status outreach-status-${isUnverified ? 'unverified' : draft.status}`}>{isUnverified ? 'Needs verification' : draft.status}</span></div>
                      <p className="outreach-recipient">{role} · {company}</p>
                      {isUnverified ? <p className="outreach-warning"><strong>Not a person record:</strong> this older saved item came from a broad public search. Archive it and capture a specific profile before preparing outreach.</p> : <p className="outreach-preview">{draft.body.replace(/\s+/g, ' ').slice(0, 180)}{draft.body.length > 180 ? '…' : ''}</p>}
                      <small className="label-hint">Updated {formatDate(draft.updated_at)}</small>
                    </div>
                    <div className="outreach-actions">
                      {isUnverified ? <><a className="secondary-button outreach-link" href={contact?.profile_url || '#'} target="_blank" rel="noreferrer">{contact?.profile_url ? externalLinkLabel(contact.profile_url) : 'Review saved source'}</a><details className="draft-actions-menu"><summary>More actions</summary><div className="draft-actions-menu-content"><button type="button" className="secondary-button" onClick={() => void updateDraftStatus(draft, 'archived', 'Unverified search-plan draft archived.')}>Archive draft</button><button type="button" className="secondary-button danger-button" onClick={() => void deleteDraft(draft)} disabled={isDraftWorking}>Delete draft</button></div></details></> : <><button type="button" className="primary-button" onClick={() => onNavigate(`/message-drafts/${draft.contact_id}?draft=${draft.id}`)}>Review draft</button>{contact?.profile_url && <button type="button" className="secondary-button" onClick={() => void handoffDraft(draft)} disabled={isDraftWorking}>{isDraftWorking ? 'Working…' : 'Copy & open profile'}</button>}{contact?.profile_url && <a className="secondary-button outreach-link" href={contact.profile_url} target="_blank" rel="noreferrer">{externalLinkLabel(contact.profile_url)}</a>}<button type="button" className="secondary-button" onClick={() => void copyDraft(draft)} disabled={isDraftWorking}>{isDraftWorking ? 'Working…' : 'Copy message'}</button><details className="draft-actions-menu"><summary>More actions</summary><div className="draft-actions-menu-content">{draft.status !== 'sent' && <button type="button" className="secondary-button" onClick={() => void updateDraftStatus(draft, 'sent', 'Marked as sent. Add an interaction or follow-up when you hear back.')} disabled={isDraftWorking}>Mark sent manually</button>}<button type="button" className="secondary-button" onClick={() => void updateDraftStatus(draft, 'archived', 'Draft archived.')}>Archive draft</button><button type="button" className="secondary-button danger-button" onClick={() => void deleteDraft(draft)} disabled={isDraftWorking}>Delete draft</button></div></details></>}
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>

        <details className="integration-disclosure">
          <summary>Optional platform connections</summary>
          <p className="muted">The main CareerConnect workflow works without account connections. Expand this section only if you want to review optional LinkedIn status or manual handoff guidance for other platforms.</p>
          <section className="integration-grid">
          <article className="panel integration-card">
            <div className="integration-card-heading"><div><p className="eyebrow">Professional network</p><h2>LinkedIn</h2></div><span className={`integration-status ${status?.connected ? 'connected' : ''}`}>{status?.connected ? 'Connected' : 'Not connected'}</span></div>
            <p className="muted">CareerConnect can keep your authorized account status here and prepare reviewed drafts. Connection syncing appears only if LinkedIn grants the restricted first-degree permission.</p>
            <p className="privacy-note"><strong>Current status:</strong> {status?.message || 'Loading status…'}</p>
            {status?.connected && <dl className="integration-details"><dt>Account</dt><dd>{status.display_name || 'LinkedIn member'}</dd><dt>Synced records</dt><dd>{status.connection_count}</dd><dt>Sending</dt><dd>Manual review only</dd></dl>}
            <div className="card-actions">
              {!status?.connected && <button className="primary-button" onClick={() => void connectLinkedIn()} disabled={!status?.configured || isWorking}>{isWorking ? 'Opening LinkedIn…' : 'Connect LinkedIn'}</button>}
              {status?.connected && status.capabilities.connections && <button className="primary-button" onClick={() => void syncLinkedIn()} disabled={isWorking}>{isWorking ? 'Syncing…' : 'Sync first-degree connections'}</button>}
              {status?.connected && <button className="text-button danger-button" onClick={() => void disconnectLinkedIn()} disabled={isWorking}>Disconnect and delete synced data</button>}
            </div>
            {!status?.configured && <p className="label-hint">The backend still needs a LinkedIn Developer app client ID, secret, and exact callback URL before this button can be used.</p>}
          </article>
          <article className="panel integration-card">
            <div className="integration-card-heading"><div><p className="eyebrow">Job source</p><h2>Indeed</h2></div><span className="integration-status">Job tracking</span></div>
            <p className="muted">Save public Indeed job links and keep application progress in CareerConnect. There is no general personal connection or messaging account to connect here.</p>
            <button className="secondary-button" onClick={() => onNavigate('/applications')}>View saved jobs</button>
          </article>
          <article className="panel integration-card">
            <div className="integration-card-heading"><div><p className="eyebrow">University network</p><h2>Handshake</h2></div><span className="integration-status">Manual handoff</span></div>
            <p className="muted">Prepare a message here, then open Handshake and send it yourself. Handshake account access is kept separate unless an approved university partnership exists.</p>
            <button className="secondary-button" onClick={() => onNavigate('/networking')}>Open contacts</button>
          </article>
          </section>
        </details>

        <section className="panel integration-safety">
          <p className="eyebrow">Safe outreach workflow</p>
          <h2>Prepare here. Decide there.</h2>
          <p className="muted">CareerConnect can remember why a person was recommended, create a context-aware draft, copy it for you, and track the follow-up. You remain responsible for verifying the recipient, editing the message, and pressing Send on the external platform.</p>
        </section>
      </section>
    </main>
  )
}
