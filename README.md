# CareerConnect

CareerConnect is a safety-first networking workspace for college students and early-career professionals. Its current workflow is: import a public job posting, request a short public-web recommendation list, review the evidence, save a selected person, prepare a message draft, and track the follow-up.

CareerConnect is not a job board, automatic application bot, or mass-outreach tool. Recommendations are limited to public professional sources and are user-controlled: the application returns evidence links, and the user reviews and confirms a person before saving them.

## Repository structure

```text
frontend/     React + TypeScript + Vite web application
backend/      FastAPI REST API and SQLAlchemy database layer
database/     Database and migration notes
.github/      CI workflows
```

## Baseline release

The baseline intentionally keeps the user in control. It never asks for external-platform passwords, scrapes private data, sends messages automatically, or makes recommendations from sensitive traits. Official provider authorization is optional, external search links are opened by the user, and every saved person and message draft requires user review.

The public workflow is:

1. Create an account and add a small professional profile context.
2. Search online for a job and use the Chrome Capture extension on the exact posting, or enter the job details manually.
3. If the AI provider is configured, approve a recommendation search; reopening the same job reuses its saved run.
4. Open a targeted public search for a person and use Capture as person on the exact profile, or save a named person returned with evidence.
5. Review each evidence link and save only a person you choose to contact.
6. Generate, edit, approve, copy, and manually send a message.
7. Record the interaction and schedule a follow-up.

## Current implementation

Phases 1–8 established the project foundation, JWT authentication, profiles, onboarding, job opportunities, applications, safe filtering/sorting, status tracking, dashboard basics, user-owned companies, contact discovery, confirmed contacts, application connections, interaction history, follow-up reminders, reviewed message drafts, and networking analytics. The current assistant phase adds public job metadata import, cached AI-assisted recommendations, and an optional LinkedIn OAuth foundation.

### Prerequisites

- Node.js 20+
- npm 10+
- Python 3.12+
- Docker Desktop

### Local setup

1. Copy `.env.example` to `.env` and update secrets for any non-local environment.
2. Start PostgreSQL:

   ```powershell
   docker compose up -d postgres
   ```

3. Create and activate a Python virtual environment:

   ```powershell
   py -3.12 -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r backend\requirements.txt
   ```

4. Start the API:

   ```powershell
   uvicorn app.main:app --app-dir backend --reload
   ```

5. Install and start the frontend:

   ```powershell
   cd frontend
   npm install
   npm run dev
   ```

The frontend runs at `http://localhost:5173`. The API runs at `http://localhost:8000` and exposes OpenAPI documentation at `/docs`.

### Checks

```powershell
cd frontend
npm run lint
npm run build
```

```powershell
cd backend
ruff check .
pytest
alembic upgrade head
alembic check
```

The backend commands require Python 3.12+ and installed dependencies.

GitHub Actions runs the same frontend and backend checks on pushes to `main` and pull requests. The backend CI job starts PostgreSQL, applies every Alembic migration, checks for schema drift, runs Ruff, and runs the test suite.

### Production deployment

The repository includes deployment-ready configuration but does not contain cloud credentials or deploy automatically.

Backend deployment:

- `backend/Dockerfile` runs database migrations before starting Uvicorn.
- `render.yaml` describes a Render web service and PostgreSQL database.
- The Blueprint uses Render's Free plans for the class demo. The free web service sleeps after inactivity, and the free Postgres database is limited to 1 GB and expires after 30 days; do not use this setup for sensitive or long-term production data.
- Set `APP_ENV=production`, a strong random `JWT_SECRET_KEY`, the managed `DATABASE_URL`, and the deployed frontend URL in `FRONTEND_ORIGINS`.
- Use a production email provider before advertising password-reset support; local development intentionally returns reset tokens, while production does not.
- `GEMINI_API_KEY` is optional. When configured, it stays on the backend and enables the recommendation search and public-web job import fallback. `GEMINI_MODEL` defaults to `gemini-3.8-flash` and can be overridden. The backend falls back to a current Gemini Flash alias if an older configured model is unavailable. Users must explicitly consent before a recommendation request; the backend sends only job details and limited professional context, never passwords, email addresses, resumes, private notes, or sensitive traits.
- `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`, and `LINKEDIN_REDIRECT_URI` are optional. If configured, the Connected Accounts page starts LinkedIn’s OAuth flow. Add restricted scopes such as `r_1st_connections` only after LinkedIn approves them for the developer application. Provider tokens are encrypted at rest using a key derived from the production JWT secret.
- Recommendation searches are capped at three requests per user per rolling 24-hour period to control cost and abuse for the public demo.
- Some job sites, especially LinkedIn, block unauthenticated server-side page reads. If direct metadata import fails and `GEMINI_API_KEY` is configured, CareerConnect can use Google Search grounding as a public-web fallback to verify the posting without using cookies or logging in.
- The health check is `GET /api/v1/health`.

Frontend deployment:

- `frontend/vercel.json` configures the Vite build and SPA rewrites.
- Import the repository into Vercel with `frontend` as the project root.
- Set `VITE_PUBLIC_API_BASE_URL` to the public backend URL plus `/api/v1`, then deploy. The frontend API base URL is public configuration, not a secret.

One-click capture:

- `extension/` contains a local Manifest V3 Chrome/Edge extension for the class demo.
- Search online first, then use Capture as job on an exact public posting or Capture as person on an exact public profile.
- The extension reads only basic metadata from the active page after the user clicks it, then opens `/capture` for a user review step.
- The capture page can save the page as a job or a verified contact. It never receives passwords, cookies, inboxes, connection lists, or background-page data.
- The Outreach page provides a safe platform handoff: copy a reviewed draft and open the saved public source. The user still reviews and sends the message on the external platform.

After both services are deployed, verify the health endpoint, register a test account, complete onboarding, capture or manually enter a job, and confirm that recommendations, Networking, reminders, and message drafts can reach the production API. Never commit `.env`, production secrets, private resumes, or database credentials.

### Authentication and onboarding API

- `POST /api/v1/auth/register` — create an account and receive a bearer token
- `POST /api/v1/auth/login` — authenticate with email and password
- `GET /api/v1/auth/me` — return the current authenticated user
- `POST /api/v1/auth/logout` — client logout endpoint; the short-lived token is removed client-side
- `GET /api/v1/profile` — return the authenticated user’s profile
- `PATCH /api/v1/profile` — update onboarding/profile information
- `GET /api/v1/profile/resumes` — list the user’s resume references
- `POST /api/v1/profile/resumes` — save a user-provided resume reference

### Opportunities, applications, and dashboard API

- `GET /api/v1/opportunities` — list opportunities with safe status/source/company filters and sorting
- `POST /api/v1/opportunities` — save a job opportunity
- `GET /api/v1/opportunities/{id}` — view one opportunity
- `PATCH /api/v1/opportunities/{id}` — update an opportunity
- `DELETE /api/v1/opportunities/{id}` — delete an opportunity
- `POST /api/v1/opportunities/{id}/apply` — convert an opportunity into an application
- `GET /api/v1/applications` — list applications with safe status/source/company filters and sorting
- `GET /api/v1/applications/{id}` — view one application
- `PATCH /api/v1/applications/{id}` — update application status, notes, date, or resume reference
- `DELETE /api/v1/applications/{id}` — remove an application while keeping the opportunity
- `GET /api/v1/dashboard/summary` — return opportunity and application pipeline counts
- `GET /api/v1/companies` — list the user’s saved companies
- `POST /api/v1/companies` — create or reuse a user-owned company record
- `GET /api/v1/companies/{id}` — view one company
- `GET /api/v1/companies/{id}/opportunities` — list opportunities for a company
- `POST /api/v1/discovery/opportunities/{id}/find-contacts` — generate a user-reviewed contact search plan
- `GET /api/v1/assistant/recommendations/{id}` — return saved recommendation runs without calling an AI provider
- `POST /api/v1/assistant/recommendations` — create the first run or explicitly request more results
- `GET /api/v1/integrations/linkedin/status` — return LinkedIn configuration and permission status
- `GET /api/v1/integrations/linkedin/start` — create a signed LinkedIn OAuth authorization URL
- `POST /api/v1/integrations/linkedin/sync` — refresh permitted first-degree connections
- `DELETE /api/v1/integrations/linkedin` — disconnect LinkedIn and delete locally synced connection records
- `GET /api/v1/discovery/searches/{id}` — retrieve a saved search plan
- `PATCH /api/v1/discovery/links/{id}` — mark an external search link reviewed or unreviewed
- `GET /api/v1/contacts` — list confirmed contacts with ownership-safe filters
- `POST /api/v1/contacts` — save a reviewed contact connected to an opportunity and company
- `GET /api/v1/contacts/{id}` — view one contact
- `PATCH /api/v1/contacts/{id}` — update contact details or relationship status
- `DELETE /api/v1/contacts/{id}` — delete a contact
- `POST /api/v1/contacts/{contact_id}/applications/{application_id}` — connect a contact to an application
- `DELETE /api/v1/contacts/{contact_id}/applications/{application_id}` — remove an application connection
- `GET /api/v1/contacts/{contact_id}/interactions` — list a contact’s interaction history
- `POST /api/v1/contacts/{contact_id}/interactions` — record an interaction
- `PATCH /api/v1/interactions/{id}` — update an interaction
- `DELETE /api/v1/interactions/{id}` — delete an interaction
- `GET /api/v1/reminders` — list upcoming, completed, or overdue reminders
- `POST /api/v1/reminders` — create a contact, opportunity, or interaction reminder
- `PATCH /api/v1/reminders/{id}` — update or complete a reminder
- `DELETE /api/v1/reminders/{id}` — delete a reminder
- `POST /api/v1/message-drafts/generate` — assemble a context-aware draft for a saved contact
- `GET /api/v1/message-drafts` — list message drafts
- `GET /api/v1/message-drafts/{id}` — view one draft
- `PATCH /api/v1/message-drafts/{id}` — edit a draft or update its review status
- `DELETE /api/v1/message-drafts/{id}` — archive data by deleting a draft

All profile and resume endpoints require `Authorization: Bearer <token>`. User records are isolated by the authenticated user ID. Phase 2 stores resume metadata and an optional permitted URL; binary storage and parsing will be added later with explicit user review.

## Architecture direction

- React and TypeScript handle presentation and client-side API integration.
- FastAPI owns validation, authentication, authorization, business rules, and the REST contract.
- SQLAlchemy and Alembic provide the PostgreSQL persistence layer and migrations.
- External contact sources are implemented behind provider boundaries. The LinkedIn foundation uses OAuth and encrypted provider tokens; first-degree connection sync is enabled only when LinkedIn grants the restricted connection permission. Handshake and Indeed remain job-link sources until an approved account-data API is available.
- Message drafts always require user review and approval; CareerConnect never sends messages automatically.

Recommendation runs are persisted per user and job. Reopening a job returns saved results without calling Gemini; a user must explicitly choose “Find more recommendations” to request another run. Provider-synced LinkedIn connections are ranked locally first, which avoids an AI request entirely when permitted connection data is available.

## Planned phases

1. Foundation and local development setup — complete
2. Authentication, profiles, and onboarding — complete
3. Opportunities, applications, and dashboard basics — complete
4. Companies and Find Contacts workflow — complete
5. User-controlled contact discovery and contact confirmation — complete
6. Contacts, interactions, and reminders — complete
7. Reviewed message drafts — complete
8. Dashboard analytics — complete
9. Tests, documentation, and CI — complete
10. Production deployment
11. Connected-account foundation and recommendation caching — complete
12. Optional browser-extension evaluation

## Known limitations

Production deployment still requires creating the cloud services and setting their secrets. LinkedIn OAuth requires a LinkedIn Developer application, an exact backend callback URL, and any restricted permissions approved for that application. The current implementation never stores provider passwords, never sends LinkedIn messages automatically, and keeps provider messaging disabled unless a future approved capability is explicitly implemented. Handshake student connection access is not assumed; its API access depends on a Career Services partnership.
