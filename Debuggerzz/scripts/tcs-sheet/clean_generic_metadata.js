/**
 * Safely strips generic, copy-pasted, or constraint-contradicting metadata & hints
 * from TCS / Beginner coder problems WITHOUT deleting valid problem statements,
 * constraints, examples, external links, or genuine hints.
 *
 * Defaults to --dry-run (read-only audit). Pass --apply ONLY after explicit approval.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createClient } = require('@supabase/supabase-js');

function loadEnv() {
  const envPath = path.resolve(__dirname, '../../.env');
  const env = {};
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
    if (!match) continue;
    let value = (match[2] || '').trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    env[match[1]] = value;
  }
  return env;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const env = loadEnv();
  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL;
  const supabaseKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseKey) {
    console.error('Missing Supabase credentials in .env');
    process.exit(1);
  }

  const validatorUrl = new URL('../../src/features/code-arena/lib/problemContentValidator.ts', `file://${__filename.replace(/\\/g, '/')}`);
  const {
    isGenericAssumption,
    isGenericOrInvalidEdgeCases,
    isGenericOrContradictoryExtremeCase,
    getValidProblemHints,
  } = await import(validatorUrl.href);

  const supabase = createClient(supabaseUrl, supabaseKey);
  const { data: problems, error } = await supabase
    .from('coding_problems')
    .select('id, external_problem_id, title, constraints, metadata, hints')
    .like('external_problem_id', 'tcs-%')
    .order('external_problem_id', { ascending: true });

  if (error) {
    console.error('Failed to query coding_problems:', error);
    process.exit(1);
  }

  let wouldUpdate = 0;
  let removedAssumptions = 0;
  let removedEdgeCases = 0;
  let removedExtremeCases = 0;
  let removedUnverifiedComplexity = 0;
  let removedHints = 0;
  let applied = 0;

  for (const prob of problems || []) {
    const meta = { ...(prob.metadata || {}) };
    let changed = false;

    if (meta.assumptions && isGenericAssumption(meta.assumptions)) {
      delete meta.assumptions;
      removedAssumptions++;
      changed = true;
    }
    if (meta.edge_cases && isGenericOrInvalidEdgeCases(meta.edge_cases, prob.constraints)) {
      delete meta.edge_cases;
      removedEdgeCases++;
      changed = true;
    }
    if (meta.extreme_test_case && isGenericOrContradictoryExtremeCase(meta.extreme_test_case, prob.constraints)) {
      delete meta.extreme_test_case;
      removedExtremeCases++;
      changed = true;
    }
    if (!meta.complexity_verified && (meta.optimal_worst_case_time || meta.optimal_auxiliary_space)) {
      delete meta.optimal_worst_case_time;
      delete meta.optimal_auxiliary_space;
      removedUnverifiedComplexity++;
      changed = true;
    }

    const oldHints = Array.isArray(prob.hints) ? prob.hints : [];
    const newHints = getValidProblemHints({
      constraints: prob.constraints,
      text_solution: prob.text_solution,
      metadata: prob.metadata,
      hints: oldHints,
      external_problem_id: prob.external_problem_id,
    });
    if (newHints.length !== oldHints.length) {
      removedHints += oldHints.length - newHints.length;
      changed = true;
    }

    if (!changed) continue;
    wouldUpdate++;

    if (apply) {
      const { error: updateErr } = await supabase
        .from('coding_problems')
        .update({ metadata: meta, hints: newHints })
        .eq('id', prob.id);
      if (updateErr) {
        console.error(`Update failed for ${prob.external_problem_id}:`, updateErr.message);
      } else {
        applied++;
      }
    }
  }

  console.log({
    mode: apply ? 'APPLY' : 'DRY_RUN',
    scanned: (problems || []).length,
    wouldUpdate,
    applied,
    removedAssumptions,
    removedEdgeCases,
    removedExtremeCases,
    removedUnverifiedComplexity,
    removedHints,
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
