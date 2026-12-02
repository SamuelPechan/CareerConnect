import { useEffect, useState } from 'react'

import { useAuth } from '../auth/AuthContext'
import { api, type Opportunity, type Recommendation } from '../lib/api'

type RecommendationsPageProps = { opportunityId: string; onNavigate: (path: string) => void }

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

  if (isLoading) return <main className="shell"><p>Loading job research…</p></main>

  const hasResults = recommendations.length > 0
  const hasRun = runNumber > 0
  const searchPlanCount = recommendations.filter((recommendation) => recommendation.is_search_target).length
  const peopleCount = recommendations.length - searchPlanCount
  const resultHeading = peopleCount > 0 ? 'People to verify' : 'Search plans to complete'
  const showCaptureGuidance = searchPlanCount > 0 || (hasRun && !hasResults)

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
        {opportunity && <section className="panel assistant-start research-panel">
          <div className="section-heading"><div><p className="eyebrow">One focused search</p><h2>{hasRun ? 'Review the saved results' : 'Find people worth verifying'}</h2></div>{hasRun && <span className="count-badge">Run {runNumber} saved</span>}</div>
          <p className="muted">{hasRun ? 'These results are cached. Finding more is optional and uses another provider request.' : 'CareerConnect uses grounded public sources when available and never treats a broad search result as a confirmed person.'}</p>
          <p className="privacy-note compact-note"><strong>Privacy:</strong> only the job and limited professional context are used. Passwords, private messages, resumes, and sensitive traits are excluded.</p>
          {(!hasRun || canFindMore) && <div className="research-action"><label className="consent-row"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />I understand this will search public professional information.</label><button className="primary-button" onClick={() => void findRecommendations()} disabled={!consent || isSearching}>{isSearching ? 'Searching public sources…' : hasRun ? 'Find more people' : 'Find people'}</button></div>}
        </section>}
        {showCaptureGuidance && <section className="panel capture-guide recommendation-capture-guide"><p className="eyebrow">Best next step</p><h2>Find a specific person, then capture them</h2><p className="muted">Open one of the targeted searches below, choose a real public profile, and click CareerConnect Capture → <strong>Capture as person</strong>. Review their current company, role, school, and why they are relevant before saving. The verified person will appear in Contacts and can receive a draft.</p></section>}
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
              <div className="card-actions">{isSearchPlan ? <span className="label-hint">This is not a person record. Open a specific profile from the search, then use Capture as person. Search plans cannot create outreach.</span> : <><button className="primary-button" onClick={() => void saveAndDraft(recommendation)} disabled={savingName !== null}>{savingName === recommendation.name ? 'Saving…' : 'Save person & prepare draft'}</button><span className="label-hint">You approve the person before CareerConnect stores them.</span></>}</div>
            </article>
          })}</div>
        </section>}
        {!hasResults && !isSearching && <section className="panel empty-state assistant-empty"><h2>{hasRun ? 'No verified people found' : 'No search run yet'}</h2><p className="muted">{hasRun ? 'CareerConnect did not find a person it could support with evidence. You can review a saved search plan or stop here.' : 'Run one focused public-source search when you are ready.'}</p></section>}
      </section>
    </main>
  )
}
