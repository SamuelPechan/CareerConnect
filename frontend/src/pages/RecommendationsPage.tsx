import { type FormEvent, useEffect, useState } from 'react'

import { useAuth } from '../auth/AuthContext'
import { api, type ContactCreate, type Opportunity, type Recommendation } from '../lib/api'

type RecommendationsPageProps = { opportunityId: string; onNavigate: (path: string) => void }

const emptyManualPerson: ContactCreate = {
  name: '',
  job_title: '',
  company_name: '',
  school: '',
  relationship_reason: '',
  source_platform: 'LinkedIn',
  profile_url: '',
}

export default function RecommendationsPage({ opportunityId, onNavigate }: RecommendationsPageProps) {
  const { token } = useAuth()
  const [opportunity, setOpportunity] = useState<Opportunity | null>(null)
  const [recommendations, setRecommendations] = useState<Recommendation[]>([])
  const [providerNote, setProviderNote] = useState('')
  const [consent, setConsent] = useState(false)
  const [runNumber, setRunNumber] = useState(0)
  const [canFindMore, setCanFindMore] = useState(true)
  const [isLoading, setIsLoading] = useState(true)
  const [isSearching, setIsSearching] = useState(false)
  const [savingName, setSavingName] = useState<string | null>(null)
  const [manualPerson, setManualPerson] = useState<ContactCreate>(emptyManualPerson)
  const [isSavingManualPerson, setIsSavingManualPerson] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!token) return
    const loadPage = async () => {
      try {
        const [nextOpportunity, cachedRun] = await Promise.all([
          api.getOpportunity(token, opportunityId),
          api.getRecommendationCache(token, opportunityId),
        ])
        setOpportunity(nextOpportunity)
        if (cachedRun) {
          setRecommendations(cachedRun.recommendations)
          setProviderNote(cachedRun.provider_note)
          setRunNumber(cachedRun.run_number)
          setCanFindMore(cachedRun.can_find_more)
        }
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : 'Unable to load this job.')
      } finally {
        setIsLoading(false)
      }
    }
    void loadPage()
  }, [token, opportunityId])

  const findRecommendations = async () => {
    if (!token || !consent || isSearching) return
    const findMore = runNumber > 0
    setIsSearching(true)
    try {
      const result = await api.recommendConnections(token, opportunityId, findMore)
      setRecommendations(result.recommendations)
      setProviderNote(result.provider_note)
      setRunNumber(result.run_number)
      setCanFindMore(result.can_find_more)
      setConsent(false)
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to find recommendations.')
    } finally {
      setIsSearching(false)
    }
  }

  const saveAndDraft = async (recommendation: Recommendation) => {
    if (!token || !opportunity || recommendation.is_search_target) return
    setSavingName(recommendation.name)
    try {
      const contact = await api.createContact(token, {
        name: recommendation.name,
        job_title: recommendation.job_title,
        company_name: recommendation.company_name,
        school: recommendation.school || undefined,
        relationship_reason: recommendation.connection_reason,
        source_platform: recommendation.is_connected ? 'LinkedIn connection' : 'Public web research',
        profile_url: recommendation.profile_url,
        notes: recommendation.evidence + ' Evidence: ' + recommendation.source_title + ' — ' + recommendation.source_url,
        opportunity_id: opportunity.id,
        company_id: opportunity.company_id || undefined,
      })
      onNavigate('/message-drafts/' + contact.id)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to save this recommendation.')
    } finally {
      setSavingName(null)
    }
  }

  const saveManualPerson = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!token || !opportunity) return
    const companyName = manualPerson.company_name?.trim() || opportunity.company_name
    if (!manualPerson.name.trim() || !companyName || !manualPerson.relationship_reason.trim()) return
    setIsSavingManualPerson(true)
    try {
      const contact = await api.createContact(token, {
        ...manualPerson,
        name: manualPerson.name.trim(),
        job_title: manualPerson.job_title?.trim() || undefined,
        company_name: companyName,
        school: manualPerson.school?.trim() || undefined,
        relationship_reason: manualPerson.relationship_reason.trim(),
        source_platform: manualPerson.source_platform?.trim() || 'Public profile',
        profile_url: manualPerson.profile_url?.trim() || undefined,
        notes: 'Added after the user reviewed a specific public profile.',
        opportunity_id: opportunity.id,
        company_id: opportunity.company_id || undefined,
      })
      onNavigate('/message-drafts/' + contact.id)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to save this person.')
    } finally {
      setIsSavingManualPerson(false)
    }
  }

  if (isLoading) return <main className="shell"><p>Loading job research…</p></main>

  const hasResults = recommendations.length > 0
  const hasRun = runNumber > 0
  const searchPlanCount = recommendations.filter((recommendation) => recommendation.is_search_target).length
  const peopleCount = recommendations.length - searchPlanCount
  const resultHeading = peopleCount > 0 ? 'People to verify' : 'Search plans to complete'
  const showCaptureGuidance = !hasRun || searchPlanCount > 0 || (hasRun && !hasResults)

  return (
    <main className="dashboard-shell">
      <nav className="topbar">
        <button className="brand brand-button" onClick={() => onNavigate('/')}>CareerConnect</button>
        <div className="nav-actions">
          <button className="text-button" onClick={() => onNavigate('/applications')}>Jobs</button>
          <button className="text-button" onClick={() => onNavigate('/networking')}>Contacts</button>
          <button className="text-button" onClick={() => onNavigate('/connections')}>Outreach</button>
        </div>
      </nav>
      <section className="page-content assistant-page">
        <div className="page-heading">
          <div>
            <p className="eyebrow">Job research</p>
            <h1>Who could help with this job?</h1>
            <p className="muted">{opportunity?.title}{opportunity?.company_name ? ' · ' + opportunity.company_name : ''}</p>
          </div>
        </div>
        {error && <p className="error-message" role="alert">{error}</p>}
        {showCaptureGuidance && <section className="panel capture-guide recommendation-capture-guide"><p className="eyebrow capture-priority">Primary workflow</p><h2><strong>Search online → Capture person → Draft message</strong></h2><p className="muted"><strong>This is the main way to add someone.</strong> Open a targeted search, choose a specific public profile, and click the Chrome extension’s <strong>Capture as person</strong> button. Review their current company, role, school, and why they are relevant before saving.</p><p className="capture-download-inline"><a className="text-button" href="/careerconnect-capture.zip" download>Download the temporary Capture extension</a> if you have not installed it yet.</p><details className="manual-person-disclosure"><summary>Found someone yourself? Add them manually</summary><p className="muted">Use this short form after verifying a specific public profile. CareerConnect will create a draft from the information you enter.</p><form className="opportunity-form manual-person-form" onSubmit={saveManualPerson}><div className="form-grid"><label>Name<input required value={manualPerson.name} onChange={(event) => setManualPerson({ ...manualPerson, name: event.target.value })} placeholder="Alex Johnson" /></label><label>Current company<input required value={manualPerson.company_name || opportunity?.company_name || ''} onChange={(event) => setManualPerson({ ...manualPerson, company_name: event.target.value })} placeholder="Company name" /></label><label>Role <span className="label-hint">optional</span><input value={manualPerson.job_title || ''} onChange={(event) => setManualPerson({ ...manualPerson, job_title: event.target.value })} placeholder="Software Engineer" /></label><label>School <span className="label-hint">optional</span><input value={manualPerson.school || ''} onChange={(event) => setManualPerson({ ...manualPerson, school: event.target.value })} placeholder="Cal Poly Pomona" /></label></div><label>Public profile URL <span className="label-hint">optional</span><input type="url" value={manualPerson.profile_url || ''} onChange={(event) => setManualPerson({ ...manualPerson, profile_url: event.target.value })} placeholder="https://www.linkedin.com/in/..." /></label><label>Why is this person relevant?<textarea required value={manualPerson.relationship_reason} onChange={(event) => setManualPerson({ ...manualPerson, relationship_reason: event.target.value })} placeholder="Verified current employee, shared school, or another professional connection" /></label><button className="primary-button" type="submit" disabled={isSavingManualPerson}>{isSavingManualPerson ? 'Saving person…' : 'Save person & prepare draft'}</button></form></details></section>}
        {opportunity && <section className="panel assistant-start research-panel">
          <div className="section-heading"><div><p className="eyebrow">One focused search</p><h2>{hasRun ? 'Review the saved results' : 'Find people worth verifying'}</h2></div>{hasRun && <span className="count-badge">Run {runNumber} saved</span>}</div>
          <p className="muted">{hasRun ? 'These results are cached. Finding more is optional and uses another provider request.' : 'CareerConnect uses grounded public sources when available and never treats a broad search result as a confirmed person.'}</p>
          <p className="privacy-note compact-note"><strong>Privacy:</strong> only the job and limited professional context are used. Passwords, private messages, resumes, and sensitive traits are excluded.</p>
          {(!hasRun || canFindMore) && <div className="research-action"><label className="consent-row"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />I understand this will search public professional information.</label><button className="primary-button" onClick={() => void findRecommendations()} disabled={!consent || isSearching}>{isSearching ? 'Searching public sources…' : hasRun ? 'Find more people' : 'Find people'}</button></div>}
        </section>}
        {hasResults && <section>
          <div className="section-heading"><div><p className="eyebrow">Review before saving</p><h2>{resultHeading}</h2></div><span className="count-badge">{peopleCount} people · {searchPlanCount} plans</span></div>
          <p className="muted result-note">{providerNote}</p>
          <div className="recommendation-list">{recommendations.map((recommendation) => {
            const isSearchPlan = Boolean(recommendation.is_search_target)
            return <article className={'panel recommendation-card ' + (isSearchPlan ? 'search-plan-card' : 'verified-recommendation-card')} key={recommendation.name + '-' + recommendation.source_url}>
              <div className="recommendation-heading"><div><span className={'confidence-badge confidence-' + recommendation.confidence}>{isSearchPlan ? 'Search plan' : recommendation.is_connected ? 'LinkedIn connection' : 'Publicly found'}</span><h2>{isSearchPlan ? recommendation.name.replace(/^Search plan:\s*/i, '') : recommendation.name}</h2><p className="muted">{recommendation.job_title} · {recommendation.company_name}</p></div></div>
              <div className="recommendation-copy">
                <p><strong>{isSearchPlan ? 'What to look for:' : 'Why this person:'}</strong> {recommendation.connection_reason}</p>
                {recommendation.school && <p><strong>Shared school:</strong> {recommendation.school}</p>}
                <p><strong>{isSearchPlan ? 'Verification:' : 'Evidence:'}</strong> {recommendation.evidence}</p>
              </div>
              <div className="recommendation-links"><a className="text-button" href={recommendation.profile_url} target="_blank" rel="noreferrer">{isSearchPlan ? 'Open targeted search ↗' : recommendation.is_connected ? 'Open LinkedIn search ↗' : 'Open public profile ↗'}</a><a className="text-button" href={recommendation.source_url} target="_blank" rel="noreferrer">{recommendation.source_title} ↗</a></div>
              <div className="card-actions">{isSearchPlan ? <span className="capture-result-callout"><strong>Next: search here → Capture person.</strong> Open a specific profile from this search, then click the extension’s <strong>Capture as person</strong> button. Search plans cannot create outreach until you verify a real person.</span> : <><button className="primary-button" onClick={() => void saveAndDraft(recommendation)} disabled={savingName !== null}>{savingName === recommendation.name ? 'Saving…' : 'Save person & prepare draft'}</button><span className="label-hint">You approve the person before CareerConnect stores them.</span></>}</div>
            </article>
          })}</div>
        </section>}
        {!hasResults && !isSearching && <section className="panel empty-state assistant-empty"><h2>{hasRun ? 'No verified people found' : 'No search run yet'}</h2><p className="muted">{hasRun ? 'CareerConnect did not find a person it could support with evidence. You can review a saved search plan or stop here.' : 'Run one focused public-source search when you are ready.'}</p></section>}
      </section>
    </main>
  )
}
