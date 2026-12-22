import { mergeConfig, defineConfig } from 'vitest/config';
import baseConfig from './vitest.config.js';

// Quarantined legacy test files that pre-date frontend CI.
// Keep this list strictly shrinking — any new test file runs in CI automatically.
const QUARANTINED_LEGACY_TESTS = [
  // Hanging test (never completes under jsdom)
  'tests/components/ControlPanel.test.jsx',

  // Empty file (no test suite)
  'tests/utils/layoutCalculator_overlap.test.js',

  // Obsolete LayoutCalculator private-method slice tests (to be retired/revisited with GH #71)
  'tests/utils/layoutAnnealing.test.js',
  'tests/utils/layoutCalculator.test.js',
  'tests/utils/layoutCalculator_precomputed.test.js',
  'tests/utils/layoutGlobalCost.test.js',
  'tests/utils/layoutGroups.test.js',
  'tests/utils/layoutRigidMove.test.js',
  'tests/utils/layoutSwaps.test.js',
  'tests/utils/layout/chainBuilder.test.js',
  'src/utils/layout/utils/__tests__/temporal_overlap.test.js',

  // Outdated component / utility assertions
  'tests/components/admin/OptimizerSettingsStructure.test.jsx',
  'tests/components/audit-log/diffs/EntityDiffs.test.jsx',
  'tests/components/moderation/ReviewModal.test.jsx',
  'tests/components/TimelineGraphLabels.test.jsx',
  'tests/components/TimelineGraphSidebar.test.jsx',
  'tests/pages/AuditLogEditor.test.jsx',
  'tests/utils/performanceMonitor.test.js',
];

export default mergeConfig(
  baseConfig,
  defineConfig({
    test: {
      exclude: ['node_modules', 'dist', ...QUARANTINED_LEGACY_TESTS],
    },
  })
);
