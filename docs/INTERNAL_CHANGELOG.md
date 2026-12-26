# Exhaustive Technical History (v0.1.0 - v1.2.2)

### [Unreleased]

### v1.2.2 - 2026-12-26
- **Rollover Lineage Tie-Breaker & Ambiguous Handler Fix (#134)**: Added `_single_active_prev_year_node()` in `rollover_matcher.py` so edition histories spanning dissolved predecessor nodes and a single active `target_year - 1` node resolve cleanly as `EXACT` (leaving 2+ active matches `AMBIGUOUS`). Fixed missing `scraped=` keyword argument in `season_rollover.py` when staging `PENDING` edits for ambiguous matches (`dry_run=False`).

### v1.2.1 - 2026-12-25
- **LLM Routing & Fallback (#132)**: Replaced legacy model aliases with explicit live model IDs (`deepseek-flash` / `deepseek-v4-pro` primary, `gemini-3.1-flash-lite` / `gemini-3.5-flash-lite` fallback) in `model_config.py`, `deepseek.py`, and `gemini.py`. Extracted shared `build_llm_clients()` helper used by both `admin/scraper.py` and `cli.py`, and updated `LLMService` to route directly to the registered fallback client when the primary client is missing (raising `ValueError` only when neither is registered).

### v1.2.0 - 2026-12-25
- **Season Rollover Workflow (#130)**: Added `SeasonRolloverService` and deterministic `rollover_matcher` with strict `dry_run=True` default, zero silent overwrites of past eras, lifetime eligibility checks for relegated teams, backfill of historical eras for newly discovered/promoted teams, optional fault-tolerant LLM enrichment, and audit-logged auto-approval only for exact unchanged carry-forwards (changed/new/ambiguous items route to `PENDING`).
- **Saved-Archive Import & Parser (#130)**: Added structured embedded-payload parsing (with legacy HTML fallback), `LocalFolderScraper` adapter (supporting extensionless dotted filenames), CLI `--rollover-dir` / `--check-existing-updates` flags, and admin-only `POST /api/v1/admin/scraper/rollover/upload` (50 MB zip / 150 MB extracted limits, zip-slip protection, temp-dir cleanup).
- **Admin Safety Hardening (#130)**: Replaced legacy destructive scraper controls in `ScraperMaintenancePage` with the Season Rollover form (Dry Run ON by default, opt-in target-year update check, optional `.zip` upload), renamed admin tile to `Season Rollover`, and disabled legacy `POST /api/v1/admin/scraper/start` with `410 Gone`.
- **Audit Log & Parser Fixes (#130)**: Normalized `team_era`/`teamera` in `AuditLogService._apply_create`, extracted dialect-safe node lookup and sponsor-link replacement helpers, expanded `node.founding_year` downward for backfilled eras, removed `"uci proteam"` from `TIER_HEADERS[1]`, and guarded optional `python-dotenv` loading in `cli.py`. Updated `tests/api/test_scraper_admin.py::test_start_scraper_run` for the `410` + `/rollover` contract.

### v1.1.2 - 2026-12-25
- **Filter Viewport & Minimap Bounds (#128)**: Replaced mismatched world-unit vertical padding (`600` in `TimelineGraph.jsx` vs `50` in `Minimap.jsx`) with shared screen-pixel bounds clamping (`src/utils/viewportBounds.js`, `VERTICAL_PADDING_PX = 44`). Initial load, filter/year-range zooms (`zoomToYearRange`), `d3.zoom().constrain(...)`, layout recalculation, and minimap dragging now all share the exact same bounds so filtered views never start scrolled past the bottom edge into empty space.
- **Deploy Workflow Hardening (#126, #127)**: Executed remote deploy script via a temp file (`</dev/null` on `docker compose exec -T` to prevent stdin consumption of the SSH heredoc) and added a 30s retry loop to the post-deploy backend smoke test while startup migrations bind `:8000`.

### v1.1.1 - 2026-12-25
- **Favicon & Header Logo Caching (#124)**: Added exact `location = /favicon.svg` (`no-cache, must-revalidate` + baseline security headers) in `frontend/nginx.conf` and versioned references (`/favicon.svg?v=2`) in `frontend/index.html` and `MainLayout.jsx` to bypass stale 1-year browser and Cloudflare edge caches. Updated `tests/noExternalCdn.test.js` to strip query strings when verifying local favicon existence.
- **SEO / Sitemap (#124)**: Added `@router.head("/sitemap.xml")` in `backend/app/api/seo.py` returning `200 OK` (`application/xml`, `max-age=3600`) with empty body so crawler `HEAD` probes stop receiving `405 Method Not Allowed`.
- **Release & Deploy Pipeline (#124)**: Added tag-gated `.github/workflows/deploy.yml` (`vMAJOR.MINOR.PATCH` tags + `workflow_dispatch`), `scripts/check_release_parity.py` (+ 9 unit tests), `.github/pull_request_template.md`, and stripped hardcoded IP/`root@` from `deploy.ps1`. Deploys now run pre-migration gzipped `pg_dump` backups (retaining last 10), detach-checkout immutable tags, and smoke-test `/` version parity and `/health`.

### v1.1.0 - 2026-12-25
- **Design System Foundation & Public/Chrome Restyle (#118)**: Replaced Montserrat with self-hosted `Inter` + `IBM Plex Mono`, introduced the Deep Navy / Bone `0px` sharp minimal token system in `src/index.css`, added `EraMetaPills`, removed drop shadows and decorative left-edge accents, and restyled timeline chrome (`MainLayout`, `HamburgerMenu`, `ControlPanel`, `Minimap`, `SearchBar`, `Tooltip`, `UserMenu`) plus public pages (`HomePage`, `AboutPage`, `ImprintPage`, `TeamDetailPage`, `SponsorDetailPage`, `LoginPage`, `NotFoundPage`). Removed legacy raw-data view sections.
- **Maintenance, CRUD Editors & Admin Restyle (#119)**: Extended the design system across team, era, sponsor, lineage, user, audit log, moderation, scraper, and optimizer screens; aligned field heights, section header hierarchy, number-field stepper controls, toggle geometry, and added the missing `Edit Team` action for authenticated editors on `TeamDetailPage`.
- **Shared UI Primitives & Tooltip Cleanup (#120)**: Centralized button styling via `--btn-*` tokens in `Button.css` (fixing `.btn-sm.btn-icon` / `.btn-lg.btn-icon` padding collapse); added `Badge`, `SponsorBadge` (single matte chip with color swatch, optional link, and LOD highlight state), and `Modal` (Escape/overlay close, focus-on-mount, `flush` option); migrated modals and maintenance editors onto the shared primitives; deleted duplicated CSS across 12 files; and updated `tooltipBuilder.jsx` to render `SponsorBadge` chips without percentages, split into primary (`>0%`) and secondary (`0%`) groups with a hairline divider.
- **Editorial Timeline Bars, Hover Frame & Hyphenation (#121)**: Switched bars to sharp `0px` corners with subtle `1px` top edge highlight, seamless `.era-segment` (`stroke="none"`), solid Bone hairline grid, color-agnostic Bone Frame hover overlay (`#0E131B` gap + `#E8E5DD` outline), and `#E8E5DD` navigation pulses. Installed `hyphen@1.14.1` and added `src/utils/hyphenator.js` (CamelCase compound priority + 8 inline CTAN TeX dictionaries: `en-us`, `de`, `fr`, `it`, `es`, `nl`, `da`, `nb`, routed by `era.country_code`); wired into `sponsorBands.js` with uppercase width estimation, two-line candidate selection, multi-line `<tspan>` pan clamping, and scaled `yearFontSize`.
- **Proportional S-Curve Connectors, Seam Markers & Split-Color Label Ink (#122)**: Replaced filled viscous semicircle connector paths in `layoutCalculator.js` with open cubic S-curves and exported `getConnectorDimensions(nodeHeight)` (`7%` rest / `10%` hover stroke, dynamic casing/dash/hitbox ≥ `35%` of `nodeHeight`). Rewrote `markerRenderer.js` as pure full-height vertical `#E8E5DD` Bone seam lines (solid = `LEGAL_TRANSFER`, dashed = `SPIRITUAL_SUCCESSION`, zero `<circle>` elements) with generous hover hitboxes and `{ onHover, onHoverEnd }` callbacks. Added smooth 2-stop `userSpaceOnUse` link gradients, behind-bars resting order with raise-and-dim hover (`g.link-hover-active`, `.hover-link-layer`) in `TimelineGraph.jsx`, and pixel-exact hard-edge `userSpaceOnUse` horizontal SVG label gradients (`buildSplitLabelGradientStops` in `jerseyRenderer.js`) with zero stroke halos. Updated `TimelineGraphLabels.test.jsx` mock to preserve `getConnectorDimensions` via `importOriginal`.

### v1.0.1 - 2026-12-23
- **Timeline Sponsor Bands**: Removed the hardcoded `12` world-unit font-size ceiling in `getSponsorBandLabelMetrics()` so sponsor labels scale proportionally to slice/node height across all resolutions and team counts, and tracked unrounded `rawEndX` in `computeSponsorBands()` to eliminate floating-point drift splitting long identical runs (e.g. `Leopard 2014–2022`, `Riwal 2015–2020`).
- **Narrow Team Labels**: Lowered `minFontSize` floor from `0.6` → `0.28` and added ellipsis truncation (`truncateToFit`) in `JerseyRenderer.addNodeLabel()` so single-season team names never overflow their bars.
- **Physical-Pixel LOD**: Replaced zoom-range percentage interpolation in `calculateThresholds()` with screen-pixel thresholds (`DETAIL_VISIBLE: 16 px/yr`, `ANNUAL_GRID: 18 px/yr`, `HIGH_DETAIL: >= 48px` bar height & `>= 48 px/yr`, `GRID_DENSITY` / `RULER_DETAIL: 60 px/yr`) and hid individual sponsor labels below `10px` tall / `28px` wide on screen.
- **Zoom & UX Polish**: Allowed deeper horizontal zoom (`MAX_ZOOM_YEAR_SPAN: 10 → 4`, `MAX_ZOOM_SWIMLANES: 2 → 1.5`), added `user-select: none` on timeline SVG labels, inset `.timeline-graph-container` by `16px` left/right so collapsed sidebars never clip edge labels, and auto-retracted `.timeline-copyright` details after 2 seconds (flush at `left: 0` against the minimap strip).

### v1.0.0 - 2026-12-23
- **Tooltips (GH #77)**: Added `country_code` to timeline era DTO/schema and rendered country flag/fallback, UCI code, and historically accurate tier pills in both node and era tooltips (#106).
- **Timeline Filters (GH #75)**: Implemented client-side timeline filter panel (year range, tiers, countries, sponsors, teams, active-only, include-dissolved, lineage BFS dimming), shareable URL query sync, latch handles, and fixed `Minimap` vertical clamping and bar heights on filtered/small datasets (#107).
- **Backend-Driven Chains (GH #71)**: Migrated chain construction and family layout computation to the backend API (`chains` + `families`), switched the frontend renderer to consume them directly, enabled by default, and removed the legacy JS `chainBuilder` solver (#108, #109, #110).
- **Label UX Polish**: Added viewport-clamped ("rubber-banded") node labels for long zoomed-in bars via `computeClampedLabelX` and collapsed single-season year ranges (`YYYY–YYYY` → `YYYY`) via `formatYearRange` (#111).
- **Sponsor Details & Bands (GH #70)**: Added public unauthenticated `GET /api/v1/sponsors/masters/{master_id}/history` (with canonical weak ETag + `Cache-Control: max-age=300`), `/sponsor/:masterId` page with multi-brand filter chips and descending year-by-year team rows, universal `TeamDetailPage` sponsor links, `brand_id`/`master_id` on timeline sponsor payloads, and zoomed-in clickable merged sponsor bands with name-only clamped labels and hovered-sponsor tooltip highlight (#112, #113).
- **Legal & Privacy**: Replaced the online generator template in `ImprintPage` with concise bilingual (DE/EN) § 5 DDG / § 18 Abs. 2 MStV / GDPR text matching actual data flows (self-hosted assets, Hetzner hosting, `localStorage` auth tokens, Google SSO Limited Use, account deletion anonymization), shrinking the JS bundle by ~42 kB (#114).
- **SEO & AI Discoverability (GEO)**: Added `public/robots.txt`, `public/llms.txt`, baseline meta/OG/Twitter tags and `WebSite` + `Dataset` JSON-LD in `index.html`, per-route `useDocumentMeta` hook, dynamic `GET /sitemap.xml`, and escaped semantic HTML + JSON-LD snapshots at `/seo/team/{node_id}` and `/seo/sponsor/{master_id}` (#115).

### v0.9.7 - 2026-12-22
- **CI**: Added GitHub Actions `Frontend CI` workflow (Node 22, Vitest + Vite build) and cleaned up all 18 legacy quarantined test files to **73/73 passing (324 tests)** with no quarantine config (#99, #100).
- **Bugfix**: Hoisted `DEFAULT_TIERS` to module scope in `ControlPanel.jsx` to fix an infinite `useEffect` render loop when `initialTiers` is omitted (#100).
- **Performance**: Added SQL `start_year`/`end_year`/`tiers` filtering and dropped unused 4-level eager loads in `TimelineRepository`, added post-commit automatic cache invalidation hooks across timeline-rendered models, enabled `TIMELINE_CACHE_ENABLED=true` in Compose, added `GZipMiddleware(minimum_size=1000)`, standardized `/teams/{id}/history` ETag to weak SHA-256 `compute_etag()`, and switched Postgres layout invalidation to `JSONB @>` containment (#101).
- **Security & Deps**: Ran non-breaking `npm audit fix` (total 26 → 8, prod 6 → 2), bumped core backend pins in `requirements.txt` (compatible with Starlette 0.36+ `Middleware.kwargs`), and silenced Dockerfile/Compose warnings (#102).
- **Hygiene & Docs**: Removed 22 dead tracked debug/ad-hoc files and refreshed `README.md` to match the live architecture (#103).
- **Stability**: Fixed `axios` 401 refresh-token queue so concurrent requests reject cleanly on refresh failure, mark `_retry = true`, and reset `isRefreshing` in `finally` (#104).

### v0.9.6 - 2026-12-22
- **Bugfix**: Replaced import-time `end_year` default in `/api/v1/timeline` and hardcoded `current_year = 2026` in `optimizer.py` and `family_discovery.py` with dynamic `datetime.now(timezone.utc).year` (#93).
- **Bugfix**: Fixed `active_hashes` leak when `family_hash` changes during optimization and removed redundant `session.begin()` in `run_optimization_wrapper` (#94).
- **Stability**: Typed `edit_id: UUID` across audit log, my-edits, and moderation routes, enforced `RevertRequest`/`ReapplyRequest` schemas, and logged unexpected account deletion errors (#95).
- **Refactor**: Extracted `AuditLogService.hydrate_snapshot()` using `copy.deepcopy()` and removed duplicated shallow-copy helpers from `audit_log.py` and `my_edits.py` (#96).
- **Ops**: Persisted optimizer `profiles.json` in a dedicated `optimizer_data` Docker volume via `OPTIMIZER_PROFILES_PATH` with automatic seeding and atomic JSON writes (#97).
- **Hygiene**: Replaced remaining `datetime.utcnow()` calls with `utc_now()` / timezone-aware UTC, replaced hot-path `print()` calls with `logger.debug()`, removed stray trailing quote in `SponsorEditor.css`, and synced versions to `0.9.6`.

### v0.9.5 - 2026-12-21
- **Security**: Required `ADMIN` auth on all `optimizer_config` routes and `POST /api/v1/admin/cache/invalidate` (#87).
- **Security**: Added `resolve_optimizer_log_path()` SHA-256 validation and `is_relative_to()` containment check to prevent log path traversal (#88).
- **Security**: Failed closed on weak/placeholder `JWT_SECRET_KEY` when `DEBUG=false`, guarded empty `GOOGLE_CLIENT_ID`, switched `print()` to structured logging, and tightened CORS allowlists + `ETag` exposure (#89).
- **Security**: Aligned `POST /api/v1/sponsors/brands/{brand_id}/merge` with `require_editor` and removed redundant exception re-raise (#90).
- **GDPR**: Removed `cdn.jsdelivr.net` Bootstrap Icons stylesheet, swapped all 9 usages to `lucide-react`, and added local `public/favicon.svg` (#91).
- **Security**: Migrated from unmaintained `python-jose` to `PyJWT`, removed unused `passlib`, and added baseline security headers to both Nginx location blocks (#92).
- **Versioning**: Synced backend `APP_VERSION`, `frontend/package.json`, and `TimelineGraph` footer to `0.9.5` (footer now reads from `package.json`) with automated parity tests (#92).

### v0.9.4 - 2026-02-07
- **Feature**: Timeline Sorting Toggle (Start/End Year) with secondary criteria for improved visual flow.
- **Fix**: Synchronized Minimap layout calculation to guarantee consistency with the main timeline view.
- **Feature**: Adaptive Velocity-Based Zoom for smoother navigation at deep zoom levels.
- **Refactor**: Decoupled Live vs Profile optimizer settings and refined chain building logic for strict temporal continuity.
- **Feature**: Enhanced Team Creation with Dissolution Year support and Source URL/Notes tracking.
- **Stability**: Enforced lineage link uniqueness and resolved Sponsor creation reliability issues.

### v0.9.3 - 2026-02-06
- **Feature**: Integrated Project Change Log and versioning transparency in UI.
- **Improved**: Normalized UI layout by pushing timeline copyright 20px inwards to clear minimap frame.
- **Fix**: Implemented `_prune_superseded_layouts` in `FamilyDiscoveryService` to eliminate redundant family layouts during structural mergers.
- **Fix**: Completed `invalidate_on_link_delete` hook and added `TeamEra` year-change invalidation events.

### v0.9.0 - 2026-02-05
- **Feature**: Multi-profile Layout Optimization system (A/B/C profiles) with independent config persistence.
- **Feature**: Genetic Algorithm detail stats and penalty breakdown (blockers, crossings, family splay).
- **Feature**: Persistent GA logging system with backend retrieval API.
- **Fix**: Scrubbed redundant sponsor color overrides in frontend UI.
- **Fix**: Resolved optimizer discovery service failure.
- **Improvement**: Enhanced family naming logic based on predominant nodal membership.
- **Fix**: Normalized optimizer Y-indices to eliminate unnecessary swimlane gaps.
- **Fix**: Resolved CI test regressions regarding logging, discovery thresholds, and migration schema.

### v0.8.6 - 2026-02-03
- **Fix**: Resolved critical layout alignment regressions appearing after the January deployment.
- **Fix**: Restored node tooltip interactivity.
- **Fix**: Base URL normalization for API client (removed hardcoded localhost).
- **Fix**: Use `apiClient` for optimizer config to ensure correct base URL and auth headers.

### v0.8.5 - 2026-01-16
- **Feature**: Implemented Era Transfer and Swap UI buttons for lineage correction.
- **Fix**: Resolved encoding and syntax issues in database synchronization scripts.
- **Feature**: "My Edits" page with robust entity resolution fallback.
- **Feature**: GDPR-compliant account deletion workflow.
- **Feature**: Focus Mode for team lineage filtering (Ancestors + Descendants).
- **Improved**: Proportional canvas scaling with bottom-aligned initial view.
- **Improved**: Dynamic node and row heights based on `pixelsPerYear`.
- **Improved**: Drawer slide-over behavior for sidebars.
- **Fix**: Minimap drag jump elimination and bounded dragging logic.
- **Fix**: Visual size of lineage link markers made dynamic based on zoom level.
- **Fix**: Relaxed UCI validation to allow alphanumeric codes (backend + DB).
- **Feature**: Detailed lineage event timeline with icons and merging logic.

### v0.8.4 - 2026-01-13
- **Improved**: Refined timeline UI aesthetics and sidebar toggle subtle visibility.
- **Fix**: Resolved node label positioning and contrast issues with drop shadows.

### v0.8.3 - 2026-01-12
- **Improved**: Enhanced scraper accuracy with Phase 1 & 2 structural safeguards.
- **Feature**: Added progress logging to scraper discovery loop.
- **Fix**: Resolved country attribute error in team assembly phase.

### v0.8.2 - 2026-01-09
- **Fix**: Optimized sponsor extraction and persistence logic in scraper pipeline.
- **Fix**: Implemented `CountryMapper` for IOC/UCI ISO code normalization (206 countries).

### v0.8.1 - 2026-01-06
- **Feature**: Integrated Title Sponsor extraction and tier-based list optimization.
- **Feature**: Added hyper-granular logging across all 3 scraper phases.
- **Fix**: Updated `tier_mapper` with CyclingFlash-specific era mappings.

### v0.8.0 - 2026-01-05
- **Feature**: Smart Scraper Core (Phases 1-3) implementation.
- **Feature**: LLM-based Lineage Decision Engine (LEGAL_TRANSFER, MERGE, SPLIT).
- **Feature**: Scraper Admin UI with live log streaming and run history.
- **Feature**: Secondary source scrapers (CyclingRanking, Wikipedia, Memoire).
- **Feature**: `WorkerPool` with semaphore-based concurrency limits.
- **Feature**: Checkpoint/resume system using JSON persistence.

### v0.7.2 - 2025-12-29
- **Feature**: Finalized Audit Log moderation workflow and UI polish.
- **Improved**: Added logging for moderation actions and user promotions.
- **Fix**: Resolved async lazy loading issues in lineage relationship traversal.

### v0.7.1 - 2025-12-29
- **Feature**: Audit Log UI with notification badge and polling mechanism.
- **Improvement**: Enhanced metadata validation for community edits.

### v0.7.0 - 2025-12-28
- **Feature**: Complete User Maintenance UI with role management.
- **Refactor**: Streamlined Button component system and standardized CSS variables.

### v0.6.5 - 2025-12-23
- **Feature**: Role-Based Editing workflow implementation.
- **Improved**: Data cleanup tools for sponsor maintenance.

### v0.6.4 - 2025-12-22
- **Improvement**: Enhanced "New Era" creation workflow and UX.
- **Maintenance**: Global sponsor data cleanup engine via brand transfer modal.

### v0.6.3 - 2025-12-18
- **Feature**: Google OAuth and Admin assignment persistence.
- **Fix**: Implemented Google OAuth callback security and .env protection.
- **Improved**: Frontend build arguments for Google Client ID injection.

### v0.6.2 - 2025-12-18
- **🚀 DEPLOY**: Production Infrastructure Setup (Nginx, Caddy, SSL).
- **Fix**: Reverted Tailwind CSS integration to resolve production build complexity.
- **Fix**: Resolved deployment permissions and nginx MIME type mapping.
- **Feature**: Integrated Global Country Codes and SVG Flag consistency.

### v0.6.1 - 2025-12-18
- **Fix**: Resolved nginx cache invalidation issues on production.
- **Improvement**: Refactored rendering logic for node color stability.

### v0.6.0 - 2025-12-17
- **Structure**: Core Data Model refactor for schema consistency.
- **Fix**: Resolved deployment lockfile issues.

### v0.5.5 - 2025-12-16
- **Feature**: Fictional timeline seed generation script for testing.
- **Fix**: Resolved node coordinate drift in multi-year lineages.

### v0.5.4 - 2025-12-13
- **Feature**: Swimlane crossing optimization and viscous connector transition markers.
- **Feature**: Viscous connector implementation for smooth lineage transitions.

### v0.5.3 - 2025-12-10
- **Infrastructure**: Automated VPS deployment and database backup automation.
- **Improved**: Log collection scripts for remote troubleshooting.

### v0.5.2 - 2025-12-08
- **Branding**: Rebranded project to ChainLines.
- **Legal**: GDPR-compliant self-hosted font system and official legal docs.

### v0.5.1 - 2025-12-08
- **🚀 DEPLOY**: First internal production push.
- **Infrastructure**: Updated seed files and production environment definitions.

### v0.5.0 - 2025-12-07
- **Feature**: Global Dark Theme application across entire UI.
- **Fix**: Stabilized test infrastructure for SQLite/Postgres parity.

### v0.4.5 - 2025-12-05
- **Fix**: Integrated structural edit wizards into TimelineGraph UI.
- **Improved**: React wizard success handlers with user feedback.

### v0.4.4 - 2025-12-05
- **Feature**: Implementation of Moderation Queue for community contributions.
- **Feature**: Backend moderation endpoints with stats and filtering.

### v0.4.3 - 2025-12-05
- **Feature**: Implemented Split Wizard React component (3-step flow).
- **Fix**: Multi-team split validation handles up to 5 resulting teams.
- **Feature**: Automatic manual override flag on split-created eras.

### v0.4.2 - 2025-12-05
- **Feature**: Implemented Merge Wizard React component (3-step flow).
- **Fix**: Validator implementation for team names and merge reasoning.
- **Feature**: Eager-loading for merge relationships to prevent async lazy-load issues.

### v0.4.1 - 2025-12-05
- **Feature**: Collaborative Edit Metadata Wizard implementation.
- **Feature**: Edit model with JSONB change tracking and version history.
- **Fix**: Resolved DuplicateTableError in migrations with idempotency checks.

### v0.4.0 - 2025-12-05
- **Feature**: Google OAuth + JWT Authentication integration.
- **Feature**: Role-Based Access Control (RBAC) with user banning support.

### v0.3.5 - 2025-11-30
- **Performance**: Frontend Virtualization (ViewportManager) implementation.
- **Performance**: LOD (Level of Detail) rendering and Performance Monitor utility.
- **Fix**: Upgraded to Node 20 for Vite 7.2.4 compatibility.

### v0.3.4 - 2025-11-29
- **Feature**: Integrated SearchBar with fuzzy ranking (exact > starts-with > contains).
- **Feature**: GraphNavigation utility for animated focus and path highlighting.

### v0.3.3 - 2025-11-29
- **Feature**: Interactive Controls for zoom levels and year-range filtering.
- **Feature**: DetailRenderer for zoom-dependent arrowheads and textures.

### v0.3.2 - 2025-11-29
- **Feature**: Advanced Tooltip system and Builder pattern implementation.
- **Feature**: Jersey Slice rendering using sponsor color proportions.

### v0.3.1 - 2025-11-29
- **Feature**: Sankey-style layout algorithm implementation.
- **Feature**: Initial React Frontend shell with Loading/Error handling.

### v0.3.0 - 2025-11-29
- **Feature**: ProCyclingStats team data scraper.
- **Feature**: D3.js setup with basic zoom/pan container.

### v0.2.1 - 2025-11-28
- **Fix**: ETag/If-None-Match conditional headers and mobile-optimized views.

### v0.2.0 - 2025-11-28
- **API**: Public Read API implementation for team history.
- **UI**: Initial Timeline display and Team Detail mobile views.

### v0.1.3 - 2025-11-26
- **Structure**: Sponsor data model and service implementation.
- **Fix**: SQLite-safe constraints and relationship stabilization.

### v0.1.2 - 2025-11-26
- **Feature**: Canonicalization of single-leg MERGE/SPLIT events.

### v0.1.1 - 2025-11-26
- **Structure**: Unified Database Migration System using Alembic.
- **Fix**: Async migration tests with isolated engine support.

### v0.1.0 - 2025-11-26
- **Foundation**: Dual-stack Docker setup (Postgres/alpine, FastAPI, Vite).
- **Model**: Managerial Node and Team Era schema initialization.
