# ChainLines Project Change Log

### v1.2.2 - 2026-12-26: Season Rollover Lineage Matching Fix
- **Smarter Lineage Matching**: Improved season rollover matching when a team's history spans an earlier predecessor team and a single active team from the previous season.
- **Ambiguous Match Handling**: Fixed a bug that prevented ambiguous rollover matches from being queued cleanly for moderation review.

### v1.2.1 - 2026-12-25: Admin Assistant Model & Reliability Update
- **Updated Language Models**: Switched the admin season-rollover assistant to current fast and reasoning models for better cost efficiency and reliability.
- **Single-Provider Fallback**: Improved resilience so rollover assistance continues seamlessly if only one AI provider key is configured.

### v1.2.0 - 2026-12-25: Safe Season Rollover Workflow
- **Protected Season Updates**: Replaced the legacy admin importer with a safe Season Rollover workflow that defaults to dry-run preview mode, preserves curated past seasons, and routes new or changed teams through the moderation queue for review.
- **Historical Continuity & Saved-Archive Import**: Added promotion/relegation continuity checks, full history backfill for newly promoted teams, and optional `.zip` archive upload for admin-reviewed season imports.

### v1.1.2 - 2026-12-25: Filtered Timeline & Minimap Bounds Fix
- **Filtered Viewport Framing**: Filtering the timeline (e.g. by tier or year range) now keeps the viewport and minimap box cleanly inside bounds with consistent ruler clearance instead of starting scrolled into empty space below the teams.

### v1.1.1 - 2026-12-25: Favicon Cache Fix, Sitemap Reliability & Release Pipeline
- **Updated Favicon & Header Logo**: Fixed a 1-year cache rule so browsers and CDN edges immediately serve the new 5-line ChainLines icon instead of the old placeholder.
- **Sitemap Crawler Support**: Added `HEAD /sitemap.xml` handling so search engine probes receive `200 OK` instead of `405 Method Not Allowed`.
- **Safer Releases**: Moved production deployment to a tag-gated workflow with automated version/changelog parity checks, pre-deploy database backups, and post-deploy health verification.

### v1.1.0 - 2026-12-25: Complete Visual Redesign, Editorial Timeline & Proportional Connectors
- **New Visual System**: Redesigned the entire interface in a clean, understated Deep Navy & Bone aesthetic with sharp `0px` corners, flat surfaces, and self-hosted `Inter` and `IBM Plex Mono` typography.
- **Unified Components & Editing Screens**: Restyled navigation, minimap, filter strip, tooltips, public pages, and every maintenance/CRUD screen around shared button, badge, sponsor chip, and modal primitives — and added a direct Edit Team action for editors.
- **Editorial Timeline Bars & Hyphenation**: Switched timeline bars to crisp uppercase typography with zero drop shadows, a hairline year grid, a color-agnostic Bone Frame hover highlight, and multi-language TeX hyphenation (EN/DE/FR/IT/ES/NL/DA/NB) routed by team country.
- **Pixel-Exact Adaptive Label Ink**: Long team labels crossing light/dark era boundaries now flip ink color cleanly right at the color seam instead of using stroke halos.
- **Redesigned Lineage Connectors**: Replaced thick filled blobs with proportional thin S-curve connectors using smooth team-color gradients, pure vertical Bone seam markers for same-swimlane transitions (solid for legal transfers, dashed for spiritual successions), generous hover hitboxes, and raise-and-dim focus highlighting.
- **Cleaner Tooltips**: Replaced raw sponsor percentages in tooltips with unified sponsor chips separated into primary and secondary groups by a subtle hairline divider.

### v1.0.1 - 2026-12-23: Timeline Readability, Physical-Pixel LOD & Zoom Polish
- **Readable Sponsor Bands**: Sponsor names now scale naturally with bar height across all screen sizes, and long unchanged sponsor runs (like `Leopard` and `Riwal`) merge cleanly into a single continuous label.
- **Smarter Zoom Transitions (LOD)**: Switching between team names, era blocks, jersey slices, and sponsor names now responds to actual rendered pixel size — staying crisp on smaller screens and small datasets alike.
- **Deeper Zoom & Cleaner Edges**: You can now zoom in 2.5× closer on recent seasons, single-season team names stay neatly inside their bars, edge labels are no longer clipped by the collapsed minimap/filter strips, and the copyright bar tucks away after 2 seconds when idle.

### v1.0.0 - 2026-12-23: Sponsor History Pages, Filters & Discoverability
- **Sponsor Details Pages**: Click any sponsor on a team page — or directly on zoomed-in timeline bars — to explore its year-by-year sponsorship history across teams and sibling brands, with brand filter chips.
- **Interactive Timeline Filters**: Filter the timeline by tier, country, sponsor, team, year range, and active status, with shareable URL links and improved minimap scaling.
- **Richer Tooltips & Labels**: Added country flags, UCI codes, and historically accurate tier labels to timeline tooltips; long team and sponsor labels now stay visible inside the viewport while panning; single-season teams display a single year.
- **Merged Timeline Engine**: Chain and family layout calculation now runs from one canonical backend source, eliminating frontend/backend desync bugs.
- **Legal & Privacy Refresh**: Replaced the imprint and privacy policy with a concise, accurate bilingual (DE/EN) DDG & GDPR statement reflecting ChainLines' zero-tracker, self-hosted setup.
- **Search & AI Discoverability**: Added `sitemap.xml`, `robots.txt`, `llms.txt`, Open Graph tags, structured JSON-LD data, and crawler-friendly HTML snapshots for team and sponsor pages.

### v0.9.7 - 2026-12-22: Performance, Caching & Infrastructure Hygiene
- **Performance**: Faster timeline loading with database-level filtering, response compression (GZip), and automatic caching with instant updates after edits.
- **Reliability**: Fixed an infinite re-render bug in the filter control panel and prevented stalled API requests if a login session expires during concurrent calls.
- **Security**: Updated frontend and backend dependencies to patch known security advisories.
- **Quality & Docs**: Added automated frontend testing in CI, cleaned up legacy test/debug files, and refreshed project documentation.

### v0.9.6 - 2026-12-22: Runtime Reliability & Cleanup
- **Reliability**: Fixed year-rollover defaults so new seasons appear automatically without restarting the server.
- **Optimizer**: Ensured saved optimization profiles survive server updates and fixed stale in-progress status tracking.
- **Validation & Stability**: Hardened ID/payload validation across edit history and moderation endpoints, and prevented accidental in-memory snapshot mutation.
- **Cleanup**: Removed debug console output, modernized UTC timestamps, and fixed a stylesheet syntax warning.

### v0.9.5 - 2026-12-21: Security Hardening
- **Security**: Locked down admin configuration and cache endpoints, hardened JWT/OAuth/CORS configuration, and protected optimizer log access.
- **Privacy (GDPR)**: Removed the last external icon CDN dependency in favor of bundled local icons and added a local favicon.
- **Headers & Auth**: Upgraded JWT handling to `PyJWT`, removed unused legacy auth libraries, and added baseline HTTP security headers.
- **Versioning**: Synchronized version reporting across backend, frontend, timeline footer, and changelogs.

### v0.9.4 - 2026-02-07: Timeline & Optimizer Refinement
- **Timeline**: Implemented "Sort by End Year" toggle with secondary sorting criteria for improved visual flow.
- **Timeline**: Fixed Minimap synchronization to guarantee layout consistency with the main timeline view.
- **Timeline**: Added adaptive velocity-based zoom for smoother navigation at deep zoom levels.
- **Optimizer**: Decoupled Live vs Profile settings and refined chain building logic for strict temporal continuity.
- **Data**: Enhanced Team Creation with Dissolution Year support and Source URL tracking.
- **Stability**: Enforced lineage link uniqueness and resolved Sponsor creation reliability issues.

### v0.9.3 - 2026-02-06: Versioning & Transparency
- **Versioning**: Integrated project versioning transparency and this dedicated Change Log page.
- **UI Geometry**: Pushed timeline copyright 20px inwards to prevent overlap with the collapsed minimap border.
- **Optimizer**: Implemented structural pruning in the Family Discovery Service to automatically eliminate redundant layouts during component mergers.
- **Maintenance**: Completed lineage invalidation hooks and added TeamEra year-change events to ensure layout freshness.

### v0.9.0 - 2026-02-05: Multi-Profile Optimization Engine
- **Optimizer**: Implemented a multi-profile optimization system (A/B/C configurations) allowing independent persistence of layout settings.
- **Analytics**: Added GA detail stats and a comprehensive penalty breakdown (blockers, crossings, family splay).
- **Diagnostics**: Integrated a persistent optimizer logging system with real-time log retrieval.
- **Refinement**: Normalized Y-indices to eliminate unnecessary swimlane gaps and improved family naming heuristics.
- **Sponsorship**: Scrubbed redundant sponsor color overrides in the UI and refined brand naming logic based on nodal membership.
- **Stability**: Resolved CI test regressions regarding logging, discovery thresholds, and migration schema.

### v0.8.6 - 2026-02-03: Layout & API Stabilization
- **Stability**: Resolved critical layout alignment regressions appearing after the January deployment.
- **UX**: Restored node tooltip interactivity and fixed API client base URL normalization.
- **Optimizer**: Switched to `apiClient` for optimizer configurations to ensure correct base URL and authentication headers in production.

### v0.8.5 - 2026-01-16: Scraper & Admin Deployment
- **Smart Scraper**: Implemented the full Phase 1-3 scraper pipeline with LLM-based data extraction and record assembly.
- **Arbitration**: Integrated an LLM Conflict Arbiter for automated lineage decisions (mergers, splits, transfers).
- **Sources**: Added support for CyclingRanking, Wikipedia (multi-language), and Memoire du Cyclisme (via Wayback Machine proxy).
- **Admin**: Created the Scraper Admin UI with run history, background task controls, and live log streaming.
- **Lineage**: Added dedicated Era Transfer and Swap UI buttons for manual record correction.
- **Localization**: Implemented a comprehensive `CountryMapper` covering all 206 IOC countries with ISO normalization.
- **UX**: Refined the timeline minimap drag behavior, fixed coordinate mapping jumps, and restored tooltip interactions.
- **Audit**: Finalized the Audit Log moderation workflow with polling and real-time notification badges.
- **Search**: Improved SearchBar with accent-insensitivity and fuzzy ranking (exact > starts-with > contains).
- **Visualization**: Added viscous connector transition markers and implemented dynamic physical zoom thresholds.
- **User Tools**: Implemented "My Edits" page and a GDPR-compliant account deletion workflow.
- **Interaction**: Separated vertical scroll from zoom (Ctrl+Scroll) and added navigation hint overlays.
- **Maintenance**: Added database synchronization scripts for push/pull operations and sponsor consolidation tools.

### v0.6.2 - 2025-12-18: Production Environment Setup
- **Infrastructure**: Finalized production-ready Nginx, Caddy, and SSL/TLS configuration.
- **Security**: Integrated Google OAuth 2.0 with JWT-based sessions and role-based access control (RBAC).
- **Refinement**: Optimized the layout engine for swimlane crossing reduction and added transition markers.
- **Stability**: Resolved production build issues by reverting Tailwind CSS to vanilla CSS and fixing nginx MIME type mappings.
- **Assets**: Integrated global country codes and standardized SVG flag icons across the UI.
- **Improved**: Refactored rendering logic for node color stability and resolved deployment lockfile issues.
- **Workspace**: Enhanced "New Era" workflow and team maintenance responsiveness.

### v0.5.1 - 2025-12-08: Initial Production Push
- **Launch**: Initial deployment of the ChainLines platform (formerly 'Velograph') to the primary VPS.
- **Visualization**: Implemented the core Sankey-style layout algorithm with jersey slice rendering and interactive tooltips.
- **Workspace**: Created the Edit Metadata, Merge, and Split wizards for collaborative team history editing.
- **Performance**: Added viewport virtualization (ViewportManager) and Level of Detail (LOD) rendering logic to maintain 60fps.
- **Auth**: Implemented the moderation queue and administrative user promotion system.
- **Foundation**: Established the Python/FastAPI/Postgres backend with Alembic-based schema migrations and automated backup scripts.
- **Compliance**: Integrated a GDPR-compliant self-hosted font system and official legal documentation.
- **Testing**: Stabilized test infrastructure for SQLite/Postgres parity and added fictional timeline seed scripts.
