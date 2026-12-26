import React from 'react';
import CenteredPageLayout from '../components/layout/CenteredPageLayout';
import Card from '../components/common/Card';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import './AboutPage.css'; // Reuse AboutPage styles for consistency

export default function ChangeLogPage() {
    useDocumentMeta({
        title: 'Change Log — ChainLines',
        description: 'Release history and recent improvements to the ChainLines cycling team lineage timeline.',
        canonicalPath: '/changelog',
    });
    return (
        <CenteredPageLayout>
            <Card title="Project Change Log">
                <section>
                    <h2>v1.2.2 - 2026-12-26: Season Rollover Lineage Matching Fix</h2>
                    <ul>
                        <li><strong>Smarter Lineage Matching</strong>: Improved season rollover matching when a team's history spans an earlier predecessor team and a single active team from the previous season.</li>
                        <li><strong>Ambiguous Match Handling</strong>: Fixed a bug that prevented ambiguous rollover matches from being queued cleanly for moderation review.</li>
                    </ul>
                </section>

                <section>
                    <h2>v1.2.1 - 2026-12-25: Admin Assistant Model &amp; Reliability Update</h2>
                    <ul>
                        <li><strong>Updated Language Models</strong>: Switched the admin season-rollover assistant to current fast and reasoning models for better cost efficiency and reliability.</li>
                        <li><strong>Single-Provider Fallback</strong>: Improved resilience so rollover assistance continues seamlessly if only one AI provider key is configured.</li>
                    </ul>
                </section>

                <section>
                    <h2>v1.2.0 - 2026-12-25: Safe Season Rollover Workflow</h2>
                    <ul>
                        <li><strong>Protected Season Updates</strong>: Replaced the legacy admin importer with a safe Season Rollover workflow that defaults to dry-run preview mode, preserves curated past seasons, and routes new or changed teams through the moderation queue for review.</li>
                        <li><strong>Historical Continuity &amp; Saved-Archive Import</strong>: Added promotion/relegation continuity checks, full history backfill for newly promoted teams, and optional <code>.zip</code> archive upload for admin-reviewed season imports.</li>
                    </ul>
                </section>

                <section>
                    <h2>v1.1.2 - 2026-12-25: Filtered Timeline &amp; Minimap Bounds Fix</h2>
                    <ul>
                        <li><strong>Filtered Viewport Framing</strong>: Filtering the timeline (e.g. by tier or year range) now keeps the viewport and minimap box cleanly inside bounds with consistent ruler clearance instead of starting scrolled into empty space below the teams.</li>
                    </ul>
                </section>

                <section>
                    <h2>v1.1.1 - 2026-12-25: Favicon Cache Fix, Sitemap Reliability &amp; Release Pipeline</h2>
                    <ul>
                        <li><strong>Updated Favicon &amp; Header Logo</strong>: Fixed a 1-year cache rule so browsers and CDN edges immediately serve the new 5-line ChainLines icon instead of the old placeholder.</li>
                        <li><strong>Sitemap Crawler Support</strong>: Added <code>HEAD /sitemap.xml</code> handling so search engine probes receive <code>200 OK</code> instead of <code>405 Method Not Allowed</code>.</li>
                        <li><strong>Safer Releases</strong>: Moved production deployment to a tag-gated workflow with automated version/changelog parity checks, pre-deploy database backups, and post-deploy health verification.</li>
                    </ul>
                </section>

                <section>
                    <h2>v1.1.0 - 2026-12-25: Complete Visual Redesign, Editorial Timeline &amp; Proportional Connectors</h2>
                    <ul>
                        <li><strong>New Visual System</strong>: Redesigned the entire interface in a clean, understated Deep Navy &amp; Bone aesthetic with sharp <code>0px</code> corners, flat surfaces, and self-hosted <code>Inter</code> and <code>IBM Plex Mono</code> typography.</li>
                        <li><strong>Unified Components &amp; Editing Screens</strong>: Restyled navigation, minimap, filter strip, tooltips, public pages, and every maintenance/CRUD screen around shared button, badge, sponsor chip, and modal primitives — and added a direct Edit Team action for editors.</li>
                        <li><strong>Editorial Timeline Bars &amp; Hyphenation</strong>: Switched timeline bars to crisp uppercase typography with zero drop shadows, a hairline year grid, a color-agnostic Bone Frame hover highlight, and multi-language TeX hyphenation (EN/DE/FR/IT/ES/NL/DA/NB) routed by team country.</li>
                        <li><strong>Pixel-Exact Adaptive Label Ink</strong>: Long team labels crossing light/dark era boundaries now flip ink color cleanly right at the color seam instead of using stroke halos.</li>
                        <li><strong>Redesigned Lineage Connectors</strong>: Replaced thick filled blobs with proportional thin S-curve connectors using smooth team-color gradients, pure vertical Bone seam markers for same-swimlane transitions (solid for legal transfers, dashed for spiritual successions), generous hover hitboxes, and raise-and-dim focus highlighting.</li>
                        <li><strong>Cleaner Tooltips</strong>: Replaced raw sponsor percentages in tooltips with unified sponsor chips separated into primary and secondary groups by a subtle hairline divider.</li>
                    </ul>
                </section>

                <section>
                    <h2>v1.0.1 - 2026-12-23: Timeline Readability, Physical-Pixel LOD &amp; Zoom Polish</h2>
                    <ul>
                        <li><strong>Readable Sponsor Bands</strong>: Sponsor names now scale naturally with bar height across all screen sizes, and long unchanged sponsor runs merge cleanly into a single continuous label.</li>
                        <li><strong>Smarter Zoom Transitions (LOD)</strong>: Switching between team names, era blocks, jersey slices, and sponsor names now responds to actual rendered pixel size — staying crisp on smaller screens and small datasets alike.</li>
                        <li><strong>Deeper Zoom &amp; Cleaner Edges</strong>: You can now zoom in 2.5× closer on recent seasons, single-season team names stay neatly inside their bars, edge labels are no longer clipped by the collapsed minimap/filter strips, and the copyright bar tucks away after 2 seconds when idle.</li>
                    </ul>
                </section>

                <section>
                    <h2>v1.0.0 - 2026-12-23: Sponsor History Pages, Filters &amp; Discoverability</h2>
                    <ul>
                        <li><strong>Sponsor Details Pages</strong>: Click any sponsor on a team page — or directly on zoomed-in timeline bars — to explore its year-by-year sponsorship history across teams and sibling brands, with brand filter chips.</li>
                        <li><strong>Interactive Timeline Filters</strong>: Filter the timeline by tier, country, sponsor, team, year range, and active status, with shareable URL links and improved minimap scaling.</li>
                        <li><strong>Richer Tooltips &amp; Labels</strong>: Added country flags, UCI codes, and historically accurate tier labels to timeline tooltips; long team and sponsor labels now stay visible inside the viewport while panning; single-season teams display a single year.</li>
                        <li><strong>Merged Timeline Engine</strong>: Chain and family layout calculation now runs from one canonical backend source, eliminating frontend/backend desync bugs.</li>
                        <li><strong>Legal &amp; Privacy Refresh</strong>: Replaced the imprint and privacy policy with a concise, accurate bilingual (DE/EN) DDG &amp; GDPR statement reflecting ChainLines&apos; zero-tracker, self-hosted setup.</li>
                        <li><strong>Search &amp; AI Discoverability</strong>: Added <code>sitemap.xml</code>, <code>robots.txt</code>, <code>llms.txt</code>, Open Graph tags, structured JSON-LD data, and crawler-friendly HTML snapshots for team and sponsor pages.</li>
                    </ul>
                </section>

                <section>
                    <h2>v0.9.7 - 2026-12-22: Performance, Caching &amp; Infrastructure Hygiene</h2>
                    <ul>
                        <li><strong>Performance</strong>: Faster timeline loading with database-level filtering, response compression (GZip), and automatic caching with instant updates after edits.</li>
                        <li><strong>Reliability</strong>: Fixed an infinite re-render bug in the filter control panel and prevented stalled API requests if a login session expires during concurrent calls.</li>
                        <li><strong>Security</strong>: Updated frontend and backend dependencies to patch known security advisories.</li>
                        <li><strong>Quality &amp; Docs</strong>: Added automated frontend testing in CI, cleaned up legacy test/debug files, and refreshed project documentation.</li>
                    </ul>
                </section>

                <section>
                    <h2>v0.9.6 - 2026-12-22: Runtime Reliability &amp; Cleanup</h2>
                    <ul>
                        <li><strong>Reliability</strong>: Fixed year-rollover defaults so new seasons appear automatically without restarting the server.</li>
                        <li><strong>Optimizer</strong>: Ensured saved optimization profiles survive server updates and fixed stale in-progress status tracking.</li>
                        <li><strong>Validation &amp; Stability</strong>: Hardened ID/payload validation across edit history and moderation endpoints, and prevented accidental in-memory snapshot mutation.</li>
                        <li><strong>Cleanup</strong>: Removed debug console output, modernized UTC timestamps, and fixed a stylesheet syntax warning.</li>
                    </ul>
                </section>

                <section>
                    <h2>v0.9.5 - 2026-12-21: Security Hardening</h2>
                    <ul>
                        <li><strong>Security</strong>: Locked down admin configuration and cache endpoints, hardened JWT/OAuth/CORS configuration, and protected optimizer log access.</li>
                        <li><strong>Privacy (GDPR)</strong>: Removed the last external icon CDN dependency in favor of bundled local icons and added a local favicon.</li>
                        <li><strong>Headers &amp; Auth</strong>: Upgraded JWT handling to <code>PyJWT</code>, removed unused legacy auth libraries, and added baseline HTTP security headers.</li>
                        <li><strong>Versioning</strong>: Synchronized version reporting across backend, frontend, timeline footer, and changelogs.</li>
                    </ul>
                </section>

                <section>
                    <h2>v0.9.4 - 2026-02-07: Timeline & Optimizer Refinement</h2>
                    <ul>
                        <li><strong>Timeline</strong>: Implemented "Sort by End Year" toggle with secondary sorting criteria for improved visual flow.</li>
                        <li><strong>Timeline</strong>: Fixed Minimap synchronization to guarantee layout consistency with the main timeline view.</li>
                        <li><strong>Timeline</strong>: Added adaptive velocity-based zoom for smoother navigation at deep zoom levels.</li>
                        <li><strong>Optimizer</strong>: Decoupled Live vs Profile settings and refined chain building logic for strict temporal continuity.</li>
                        <li><strong>Data</strong>: Enhanced Team Creation with Dissolution Year support and Source URL tracking.</li>
                        <li><strong>Stability</strong>: Enforced lineage link uniqueness and resolved Sponsor creation reliability issues.</li>
                    </ul>
                </section>

                <section>
                    <h2>v0.9.3 - 2026-02-06: Versioning & Transparency</h2>
                    <ul>
                        <li><strong>Versioning</strong>: Integrated project versioning transparency and this dedicated Change Log page.</li>
                        <li><strong>UI Geometry</strong>: Pushed timeline copyright 20px inwards to prevent overlap with the collapsed minimap border.</li>
                        <li><strong>Optimizer</strong>: Implemented structural pruning in the Family Discovery Service to automatically eliminate redundant layouts during component mergers.</li>
                        <li><strong>Maintenance</strong>: Completed lineage invalidation hooks and added TeamEra year-change events to ensure layout freshness.</li>
                    </ul>
                </section>

                <section>
                    <h2>v0.9.0 - 2026-02-05: Multi-Profile Optimization Engine</h2>
                    <ul>
                        <li><strong>Optimizer</strong>: Implemented a multi-profile optimization system (A/B/C configurations) allowing independent persistence of layout settings.</li>
                        <li><strong>Analytics</strong>: Added GA detail stats and a comprehensive penalty breakdown (blockers, crossings, family splay).</li>
                        <li><strong>Diagnostics</strong>: Integrated a persistent optimizer logging system with real-time log retrieval.</li>
                        <li><strong>Refinement</strong>: Normalized Y-indices to eliminate unnecessary swimlane gaps and improved family naming heuristics.</li>
                        <li><strong>Sponsorship</strong>: Scrubbed redundant sponsor color overrides in the UI and refined brand naming logic based on nodal membership.</li>
                        <li><strong>Stability</strong>: Resolved CI test regressions regarding logging, discovery thresholds, and migration schema.</li>
                    </ul>
                </section>

                <section>
                    <h2>v0.8.6 - 2026-02-03: Layout & API Stabilization</h2>
                    <ul>
                        <li><strong>Stability</strong>: Resolved critical layout alignment regressions appearing after the January deployment.</li>
                        <li><strong>UX</strong>: Restored node tooltip interactivity and fixed API client base URL normalization.</li>
                        <li><strong>Optimizer</strong>: Switched to <code>apiClient</code> for optimizer configurations to ensure correct base URL and authentication headers in production.</li>
                    </ul>
                </section>

                <section>
                    <h2>v0.8.5 - 2026-01-16: Scraper & Admin Deployment</h2>
                    <ul>
                        <li><strong>Smart Scraper</strong>: Implemented the full Phase 1-3 scraper pipeline with LLM-based data extraction and record assembly.</li>
                        <li><strong>Arbitration</strong>: Integrated an LLM Conflict Arbiter for automated lineage decisions (mergers, splits, transfers).</li>
                        <li><strong>Admin</strong>: Created the Scraper Admin UI with run history, background task controls, and live log streaming.</li>
                        <li><strong>Lineage</strong>: Added dedicated Era Transfer and Swap UI buttons for manual record correction.</li>
                        <li><strong>Localization</strong>: Implemented a comprehensive <code>CountryMapper</code> covering all 206 IOC countries with ISO normalization.</li>
                        <li><strong>UX</strong>: Refined the timeline minimap drag behavior, fixed coordinate mapping jumps, and restored tooltip interactions.</li>
                        <li><strong>Audit</strong>: Finalized the Audit Log moderation workflow with polling and real-time notification badges.</li>
                        <li><strong>Search</strong>: Improved SearchBar with accent-insensitivity and fuzzy ranking (exact &gt; starts-with &gt; contains).</li>
                        <li><strong>Visualization</strong>: Added viscous connector transition markers and implemented dynamic physical zoom thresholds.</li>
                        <li><strong>User Tools</strong>: Implemented "My Edits" page and a GDPR-compliant account deletion workflow.</li>
                        <li><strong>Interaction</strong>: Separated vertical scroll from zoom (Ctrl+Scroll) and added navigation hint overlays.</li>
                        <li><strong>Maintenance</strong>: Added database synchronization scripts for push/pull operations and sponsor consolidation tools.</li>
                    </ul>
                </section>

                <section>
                    <h2>v0.6.2 - 2025-12-18: Production Environment Setup</h2>
                    <ul>
                        <li><strong>Infrastructure</strong>: Finalized production-ready Nginx, Caddy, and SSL/TLS configuration.</li>
                        <li><strong>Security</strong>: Integrated Google OAuth 2.0 with JWT-based sessions and role-based access control (RBAC).</li>
                        <li><strong>Refinement</strong>: Optimized the layout engine for swimlane crossing reduction and added transition markers.</li>
                        <li><strong>Stability</strong>: Resolved production build issues by reverting Tailwind CSS to vanilla CSS and fixing nginx MIME type mappings.</li>
                        <li><strong>Assets</strong>: Integrated global country codes and standardized SVG flag icons across the UI.</li>
                        <li><strong>Improved</strong>: Refactored rendering logic for node color stability and resolved deployment lockfile issues.</li>
                        <li><strong>Workspace</strong>: Enhanced "New Era" workflow and team maintenance responsiveness.</li>
                    </ul>
                </section>

                <section>
                    <h2>v0.5.1 - 2025-12-08: Initial Production Push</h2>
                    <ul>
                        <li><strong>Launch</strong>: Initial deployment of the ChainLines platform (formerly 'Velograph') to the primary VPS.</li>
                        <li><strong>Visualization</strong>: Implemented the core Sankey-style layout algorithm with jersey slice rendering and interactive tooltips.</li>
                        <li><strong>Workspace</strong>: Created the Edit Metadata, Merge, and Split wizards for collaborative team history editing.</li>
                        <li><strong>Performance</strong>: Added viewport virtualization (ViewportManager) and Level of Detail (LOD) rendering logic to maintain 60fps.</li>
                        <li><strong>Auth</strong>: Implemented the moderation queue and administrative user promotion system.</li>
                        <li><strong>Foundation</strong>: Established the Python/FastAPI/Postgres backend with Alembic-based schema migrations and automated backup scripts.</li>
                        <li><strong>Compliance</strong>: Integrated a GDPR-compliant self-hosted font system and official legal documentation.</li>
                        <li><strong>Testing</strong>: Stabilized test infrastructure for SQLite/Postgres parity and added fictional timeline seed scripts.</li>
                    </ul>
                </section>
            </Card>
        </CenteredPageLayout>
    );
}
