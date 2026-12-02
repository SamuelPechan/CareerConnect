const CAREER_CONNECT_URL = 'https://career-connect-eight-xi.vercel.app'

const pageTitle = document.getElementById('pageTitle')
const pageUrl = document.getElementById('pageUrl')
const status = document.getElementById('status')
const jobButton = document.getElementById('jobButton')
const contactButton = document.getElementById('contactButton')
const appButton = document.getElementById('appButton')

let currentCapture = null

const platformFromUrl = (url) => {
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

const clipped = (value, maxLength) => String(value || '').trim().slice(0, maxLength)

const readPageMetadata = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  const fallback = {
    url: tab?.url || '',
    title: clipped(tab?.title || 'Current page', 250),
    heading: '',
    description: '',
    platform: platformFromUrl(tab?.url || ''),
  }
  if (!tab?.id) return fallback
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const readMeta = (selectors) => {
          for (const selector of selectors) {
            const element = document.querySelector(selector)
            const value = element?.getAttribute('content')?.trim()
            if (value) return value
          }
          return ''
        }
        return {
          heading: document.querySelector('h1')?.innerText?.trim() || '',
          description: readMeta(['meta[property="og:description"]', 'meta[name="description"]']),
          site: readMeta(['meta[property="og:site_name"]']),
        }
      },
    })
    const result = results[0]?.result || {}
    return {
      ...fallback,
      heading: clipped(result.heading, 250),
      description: clipped(result.description, 600),
      platform: clipped(result.site || fallback.platform, 100),
    }
  } catch {
    return fallback
  }
}

const buildCaptureUrl = (kind) => {
  const params = new URLSearchParams({
    kind,
    url: currentCapture.url,
    title: currentCapture.title,
    heading: currentCapture.heading,
    description: currentCapture.description,
    platform: currentCapture.platform,
  })
  return CAREER_CONNECT_URL + '/capture?' + params.toString()
}

const openCapture = async (kind) => {
  if (!currentCapture) return
  jobButton.disabled = true
  contactButton.disabled = true
  status.textContent = 'Opening the CareerConnect review screen…'
  await chrome.tabs.create({ url: buildCaptureUrl(kind) })
  window.close()
}

const initialize = async () => {
  currentCapture = await readPageMetadata()
  pageTitle.textContent = currentCapture.heading || currentCapture.title || 'Current page'
  pageUrl.textContent = currentCapture.url || 'This page does not expose a URL'
  jobButton.disabled = !currentCapture.url
  contactButton.disabled = !currentCapture.url
}

jobButton.addEventListener('click', () => void openCapture('job'))
contactButton.addEventListener('click', () => void openCapture('contact'))
appButton.addEventListener('click', () => void chrome.tabs.create({ url: CAREER_CONNECT_URL }))
void initialize()
