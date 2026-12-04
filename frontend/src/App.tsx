import { useEffect, useState } from 'react'

import { AuthProvider, useAuth } from './auth/AuthContext'
import AuthPage from './pages/AuthPage'
import ApplicationsPage from './pages/ApplicationsPage'
import DashboardPage from './pages/DashboardPage'
import RecommendationsPage from './pages/RecommendationsPage'
import NetworkingPage from './pages/NetworkingPage'
import MessageDraftPage from './pages/MessageDraftPage'
import OnboardingPage from './pages/OnboardingPage'
import ForgotPasswordPage from './pages/ForgotPasswordPage'
import ResetPasswordPage from './pages/ResetPasswordPage'
import ConnectionsPage from './pages/ConnectionsPage'
import CapturePage from './pages/CapturePage'

function AppContent() {
  const { user, profile, isLoading, refreshProfile } = useAuth()
  const [path, setPath] = useState(window.location.pathname)

  useEffect(() => {
    const handlePopState = () => setPath(window.location.pathname)
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  const navigate = (nextPath: string) => {
    window.history.pushState({}, '', nextPath)
    setPath(window.location.pathname)
  }

  if (isLoading) return <main className="shell"><p>Loading your workspace…</p></main>
  if (!user) {
    if (path === '/forgot-password') return <ForgotPasswordPage onNavigate={navigate} />
    if (path === '/reset-password') return <ResetPasswordPage onNavigate={navigate} />
    return <AuthPage mode={path === '/register' ? 'register' : 'login'} onNavigate={navigate} />
  }
  if (!profile?.onboarding_completed) return <OnboardingPage onComplete={refreshProfile} />
  if (path.startsWith('/recommendations/') || path.startsWith('/find-contacts/')) {
    return <RecommendationsPage opportunityId={path.split('/')[2]} onNavigate={navigate} />
  }
  if (path === '/networking') return <NetworkingPage onNavigate={navigate} />
  if (path.startsWith('/message-drafts/')) {
    return <MessageDraftPage contactId={path.split('/')[2]} draftId={new URLSearchParams(window.location.search).get('draft') || undefined} onNavigate={navigate} />
  }
  if (path === '/capture') return <CapturePage onNavigate={navigate} />
  if (path === '/connections') return <ConnectionsPage onNavigate={navigate} />
  if (path === '/applications') return <ApplicationsPage onNavigate={navigate} />
  return <DashboardPage onNavigate={navigate} />
}

function App() {
  return <AuthProvider><AppContent /></AuthProvider>
}

export default App
