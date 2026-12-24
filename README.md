# ChainLines

### The ChainLines Timeline

An open-source visualization of the evolutionary history of professional cycling teams from 1900 to present.

## Overview

ChainLines is a non-commercial, open-source personal project that tracks the lineage of professional cycling teams through time, visualizing how teams evolve through rebrands, mergers, splits, and successions. The system uses a **Managerial Node** concept to represent the persistent legal entity that survives name changes.

### Key Features


- **Interactive Timeline Visualization**: Desktop D3.js "river" chart showing team evolution from 1900 to present
- **Mobile-Optimized List View**: Chronological team history optimized for mobile devices
- **Community-Driven**: Editing with moderation system for collaborative data maintenance
- **Data Integrity**: Comprehensive tracking of team eras, sponsors, and structural events (mergers/splits)
- **Gentle Web Scraping**: Automated seed data collection
- **GDPR Compliance**: Self-hosted fonts, transparent data handling, German legal compliance

### Core Concepts

- **Managerial Node**: The persistent legal entity behind a team (e.g., "Lefevere Management") that survives name changes
- **Team Era**: A specific season snapshot with complete metadata (name, UCI code, tier, sponsors)
- **Jersey Slice**: Visual representation of team jerseys using sponsor color proportions
- **Lineage Event**: Structural changes that alter team identity (legal transfer, spiritual succession, merge, split)

## Tech Stack

### Backend
- **Runtime**: Python 3.11
- **Framework**: FastAPI with async/await
- **Database**: PostgreSQL 15 (asyncpg driver)
- **ORM**: SQLAlchemy 2.0 (async mode)
- **Migrations**: Alembic
- **Intelligence**: `instructor` (Gemini & Deepseek fallback)
- **Testing**: pytest, pytest-asyncio, httpx
- **Web Scraping**: Beautiful Soup 4
- **Authentication**: Google OAuth 2.0, PyJWT

### Frontend
- **Framework**: React 18
- **Build Tool**: Vite
- **Visualization**: D3.js v7
- **Routing**: React Router v6
- **State Management**: TanStack Query (React Query)
- **HTTP Client**: Axios
- **Authentication**: @react-oauth/google
- **Testing**: Vitest, Testing Library
- **Typography**: Inter + IBM Plex Mono (self-hosted for GDPR compliance)
- **Icons**: `lucide-react` (bundled locally, no external icon CDN)

### Infrastructure
- **Containerization**: Docker, Docker Compose
- **Reverse Proxy**: External Caddy instance (`/var/www/proxy`, automatic HTTPS)
- **Web Server**: Nginx (frontend static files + security headers)
- **CI/CD**: GitHub Actions (Python SQLite tests, Postgres integration tests, Frontend Vitest + build)
- **Hosting**: Hetzner (German hosting provider)

## Project Status

🚧 **In Development** - Following incremental implementation via structured prompts

### 📋 Implementation Guide

The complete implementation plan is documented in `prompts/CTT_PP_CLAUDE_v2.md` - a 55-prompt structured guide covering all phases from foundation to deployment.

⚠️ **IMPORTANT**: This file is **protected and should not be modified**. It serves as the authoritative reference for the entire project implementation. Any changes require explicit owner approval via PR review.

## CI: Postgres-Backed Backend Tests

This repository runs a GitHub Actions job that boots Postgres 15, applies Alembic migrations, and executes the full backend test suite.

- Workflow: `.github/workflows/backend-postgres-tests.yml`
- Database URL: `postgresql+asyncpg://cycling:cycling@localhost:5432/cycling_lineage`
- Steps: checkout → install backend deps → wait for Postgres → `alembic upgrade head` → `pytest`

## Run Postgres-Backed Tests Locally

Option 1: Using Docker Compose services (backend + postgres)

```bash
docker-compose up -d postgres
cd backend
export DATABASE_URL=postgresql+asyncpg://cycling:cycling@localhost:5432/cycling_lineage
alembic upgrade head
pytest tests/ -v --tb=short
```

```powershell
docker-compose up -d postgres
Set-Location backend
$env:DATABASE_URL = "postgresql+asyncpg://cycling:cycling@localhost:5432/cycling_lineage"
alembic upgrade head
pytest tests/ -v --tb=short
```

Option 2: Makefile helper (runs Alembic migrations locally)

```bash
cd backend
export DATABASE_URL=postgresql+asyncpg://cycling:cycling@localhost:5432/cycling_lineage
make alembic-upgrade-local
pytest tests/ -v --tb=short
```

```powershell
Set-Location backend
$env:DATABASE_URL = "postgresql+asyncpg://cycling:cycling@localhost:5432/cycling_lineage"
make alembic-upgrade-local
pytest tests/ -v --tb=short
```

Notes:
- The in-memory SQLite fixtures are still used for fast unit tests; the Postgres workflow validates Alembic migrations and DB connectivity.
- The app’s `alembic/env.py` reads `DATABASE_URL` from the environment via `app.core.config.Settings`.

## Development Notes

### Async Pitfalls & Eager-Loading Strategy

The backend uses SQLAlchemy async sessions. **Critical**: Avoid lazy-loading relationships in async contexts - it causes `MissingGreenlet` errors.

**Best practices:**
- Always use `selectinload()` in repository queries to eager-load relationships
- Services should never trigger lazy-loads during serialization
- Use DTO builders (`backend/app/services/dto.py`) for consistent data shaping
- Run guard tests (`backend/tests/api/test_no_lazy_load.py`) to catch regressions

**Windows CI:**
- Tests use `python -X faulthandler -m pytest -q` to handle asyncio shutdown issues
- Post-test access violations during garbage collection are expected and don't affect results
- See `.github/workflows/python-tests.yml` for CI configuration

### Caching & Performance

**ETag Support:**
- Timeline and teams endpoints return `Cache-Control: max-age=300` and weak `ETag` headers
- Clients can send `If-None-Match` to receive `304 Not Modified` when content unchanged
- See `backend/app/core/etag.py` for ETag computation from canonical JSON

**Timeline Cache:**
- In-memory cache for timeline graph responses (enabled in production via `TIMELINE_CACHE_ENABLED=true` in `docker-compose.yml`; defaults to `false` in `config.py` for test isolation)
- Automatically invalidated post-commit on changes to `TeamNode`, `TeamEra`, `LineageEvent`, `SponsorBrand`, or `TeamSponsorLink`
- Manual invalidation (admin only): `POST /api/v1/admin/cache/invalidate`

**Optimizer Profiles:**
- Persisted via the named Docker volume `optimizer_data` mounted at `/app/data/optimizer` (`OPTIMIZER_PROFILES_PATH`)

## Getting Started

### Prerequisites
- Docker & Docker Compose
- Node.js 18+ (for local frontend development)
- Python 3.11+ (for local backend development)

### Quick Start with Docker Compose

1. **Clone the repository**
   ```bash
   git clone https://github.com/fjungplan/chainlines.git
   cd chainlines
   ```

2. **Set up environment variables**
   ```bash
   cp .env.example .env
   # Edit .env with your configuration (database credentials, Google OAuth, etc.)
   ```

3. **Start all services**
   ```bash
   docker-compose up -d
   ```

   This starts:
   - PostgreSQL database (port 5432, `postgres_data` volume)
   - Backend API (internal port 8000, `optimizer_data` volume, fronted by external Caddy proxy)
   - Frontend (internal port 80, served by Nginx behind external Caddy proxy)

4. **Access the application**
   - Frontend: http://localhost (or your configured domain)
   - Backend API: http://localhost/api
   - API Documentation: http://localhost/api/docs


### Database Management

If you need to reset your local database or populate it with fresh sample data (especially if the timeline looks uncolored or empty):

**1. Apply Database Migrations (Reset Schema)**
Ensure your database structure is up to date:
```bash
docker exec cycling_backend alembic upgrade head
```

**2. Seed with Fictional Timeline (Recommended for Dev)**
This script populates the database with realistic cycling teams, eras, and sponsors (including colors):
```bash
docker exec cycling_backend python /app/app/scripts/seed_fictional_timeline.py
```

**3. Clear All Data**
To start from a completely blank state (DANGEROUS):
```bash
docker exec cycling_backend python /app/app/scripts/clear_database.py
```

*Note: In production on Hetzner, TLS termination and reverse proxying are handled by a separate external Caddy instance under `/var/www/proxy` (so this repo does not ship a `Caddyfile`).*


### Local Development

#### Backend Development
```bash
cd backend

# Create virtual environment
python -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate

# Install dependencies
pip install -r requirements.txt

# Set up database (requires running Postgres)
export DATABASE_URL=postgresql+asyncpg://cycling:cycling@localhost:5432/cycling_lineage
alembic upgrade head

# Run tests
pytest tests/ -v

# Start development server
uvicorn main:app --reload --port 8000
```

#### Frontend Development
```bash
cd frontend

# Install dependencies
npm install

# Start development server
npm run dev

# Run tests
npm test
```

### Environment Variables

Required variables for production deployment:

**Database:**
- `POSTGRES_USER` - PostgreSQL username
- `POSTGRES_PASSWORD` - PostgreSQL password
- `POSTGRES_DB` - Database name
- `DATABASE_URL` - Full database connection string

**Authentication:**
- `GOOGLE_CLIENT_ID` - Google OAuth client ID
- `GOOGLE_CLIENT_SECRET` - Google OAuth client secret
- `GOOGLE_REDIRECT_URI` - OAuth callback URL
- `JWT_SECRET_KEY` - Secret for JWT token signing

**Application:**
- `CORS_ORIGINS` - Allowed CORS origins (comma-separated)
- `VITE_API_URL` - Frontend API endpoint URL
- `DEBUG` - Enable debug mode (set to "false" in production)

See `.env.example` for complete configuration template.

## Architecture

### Data Model
- **Teams**: Managerial nodes (persistent legal entities)
- **Team Eras**: Season-specific team instances with metadata
- **Sponsors**: Companies/entities sponsoring teams
- **Lineage Events**: Structural changes (mergers, splits, transfers)
- **Users**: Authentication and authorization
- **Edits**: Change tracking with moderation

### API Structure
- `/api/v1/teams` - Team and era management
- `/api/v1/timeline` - Timeline visualization data
- `/api/v1/lineage` - Lineage event operations
- `/api/v1/sponsors` - Sponsor management
- `/api/v1/auth` - Authentication endpoints
- `/api/v1/edits` - Edit proposals and moderation
- `/api/health` - Health check endpoint

### Database Migrations
Alembic migrations live in `backend/alembic/versions/` and run automatically on backend container startup (`alembic upgrade head`). Run `alembic history` inside `backend/` to inspect the full revision chain.

## Testing

### Backend Tests
```bash
cd backend

# Run all tests
pytest tests/ -v

# Run specific test file
pytest tests/test_lineage.py -v

# Run with coverage
pytest tests/ --cov=app --cov-report=html

# Run integration tests with Postgres
docker-compose up -d postgres
export DATABASE_URL=postgresql+asyncpg://cycling:cycling@localhost:5432/cycling_lineage
alembic upgrade head
pytest tests/integration/ -v
```

### Frontend Tests
```bash
cd frontend

# Run all tests once (same command as CI)
npm run test:ci

# Watch mode during development
npm test

# Production build check
npm run build
```

### CI/CD
GitHub Actions workflows:
- `.github/workflows/python-tests.yml` - Backend unit tests (SQLite)
- `.github/workflows/backend-postgres-tests.yml` - Integration tests (PostgreSQL)
- `.github/workflows/frontend-ci.yml` - Frontend Vitest suite & Vite production build

## Documentation

- `USER_GUIDE.md` - End-user documentation for the application
- `docs/GOOGLE_OAUTH_SETUP.md` - Google OAuth configuration guide
- `docs/CTT_HLD_CLAUDE.md` - High-level design document (Claude)
- `prompts/CTT_PP_CLAUDE_v2.md` - Complete implementation guide (55 prompts)
- `docs/INTERNAL_CHANGELOG.md` / `docs/PUBLIC_CHANGELOG.md` - Internal & public release notes

## Legal & Compliance

This is a **non-commercial, open-source personal project** created for educational and historical documentation purposes. It is not affiliated with any commercial entity or professional cycling organization.

### Data Privacy (GDPR/DSGVO)
- Self-hosted Inter & IBM Plex Mono fonts (no Google Fonts CDN)
- Transparent data collection and processing
- User authentication via Google OAuth (Single Sign-On)
- JWT tokens stored in browser LocalStorage
- No tracking cookies or analytics
- Full compliance with German data protection law (DSGVO)

See `frontend/src/pages/ImprintPage.jsx` for complete Impressum and Datenschutzerklärung (German legal notices).

### Open Source Licenses

ChainLines is a dual-licensed project:
- **Code**: Licensed under the [GNU Affero General Public License v3.0](LICENSE) (AGPLv3).
- **Data**: The curated database of team lineages is licensed under [Creative Commons Attribution-ShareAlike 4.0 International](NOTICE) (CC-BY-SA 4.0).

See the [LICENSE](LICENSE) and [NOTICE](NOTICE) files for full details and third-party attributions.

Key dependencies:
- **Inter & IBM Plex Mono fonts** (OFL-1.1) - Self-hosted typefaces
- **psycopg2-binary** (LGPL-3.0) - PostgreSQL adapter
- **Beautiful Soup 4** (MIT) - Web scraping library
- All other dependencies listed in `NOTICE`

## Contributing

Contributions are welcome! This is a community-driven project that benefits from diverse input.

### How to Contribute
1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Make your changes with clear commit messages
4. Add/update tests as needed
5. Ensure all tests pass (`pytest` for backend, `npm test` for frontend)
6. Update documentation if needed
7. Submit a pull request

### Contribution Guidelines
- Follow existing code style and conventions
- Write tests for new features
- Update documentation for user-facing changes
- Keep commits focused and atomic
- Reference issues in commit messages when applicable

### Code of Conduct
Be respectful, inclusive, and constructive. This is a learning project and a welcoming space for contributors of all skill levels.

## Support & Contact

- **Repository**: https://github.com/fjungplan/chainlines
- **Issues**: https://github.com/fjungplan/chainlines/issues
- **Project Owner**: fjungplan

For licensing questions or attribution clarifications, please open an issue on GitHub.

## Acknowledgments

- Seed data sourced from CyclingFlash, Wikipedia, Mémoires du Cyclisme, CyclingRanking, and FirstCycling
- Inspired by the rich history of professional cycling and its complex team genealogies
- Built with open-source tools and libraries (see `NOTICE` for complete attributions)
