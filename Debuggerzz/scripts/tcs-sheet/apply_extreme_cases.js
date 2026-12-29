// Debuggerzz/scripts/tcs-sheet/apply_extreme_cases.js
const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

// 1. Parse .env
const envPath = path.resolve(__dirname, '../../.env');
const envContent = fs.readFileSync(envPath, 'utf8');
const env = {};
envContent.split('\n').forEach(line => {
  const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
  if (match) {
    let value = match[2] || '';
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    env[match[1]] = value.trim();
  }
});

const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL;
const supabaseKey = env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error('Missing Supabase credentials in .env');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

async function applyExtremeCases() {
  console.log('Loading extreme test cases JSON...');
  const jsonFilePath = path.join(__dirname, 'extreme_test_cases.json');
  const extremeData = JSON.parse(fs.readFileSync(jsonFilePath, 'utf8'));
  const items = extremeData.items;

  console.log(`Loaded ${items.length} extreme case definitions.`);
  if (items.length !== 220) {
    console.error(`Expected 220 items, got ${items.length}!`);
    process.exit(1);
  }

  // Fetch all 220 TCS problems
  console.log('Fetching TCS problems from Supabase...');
  const { data: dbProblems, error: fetchErr } = await supabase
    .from('coding_problems')
    .select('id, title, slug, external_problem_id, constraints, metadata, hints')
    .like('external_problem_id', 'tcs-%')
    .order('external_problem_id', { ascending: true });

  if (fetchErr) {
    console.error('Error fetching problems:', fetchErr);
    process.exit(1);
  }

  console.log(`Found ${dbProblems.length} TCS problems in DB.`);
  if (dbProblems.length !== 220) {
    console.warn(`Warning: DB has ${dbProblems.length} problems, expected 220.`);
  }

  const {
    isGenericAssumption,
    isGenericOrInvalidEdgeCases,
    isGenericOrContradictoryExtremeCase,
    getValidProblemHints,
  } = await import('../../src/features/code-arena/lib/problemContentValidator.ts');

  const dryRun = !process.argv.includes('--apply');
  if (dryRun) {
    console.log('DRY RUN mode enabled. Re-run with --apply to write validated updates.');
  }

  // Write ONLY problem-specific fields validated against each problem's real constraints.
  // Never inject generic assumptions, contradictory N=200,000 stress cases, or duplicate boilerplate hints.
  let updatedCount = 0;
  let skippedCount = 0;
  const BATCH_SIZE = 15;

  for (let i = 0; i < dbProblems.length; i += BATCH_SIZE) {
    const chunk = dbProblems.slice(i, i + BATCH_SIZE);

    for (const prob of chunk) {
      const numMatch = prob.external_problem_id.match(/tcs-(\d+)/);
      const probNum = numMatch ? parseInt(numMatch[1], 10) : (i + 1);
      const extItem = items.find(it => it.id === probNum);

      if (!extItem) {
        skippedCount++;
        continue;
      }

      const nextMeta = {
        ...(prob.metadata || {}),
        source: 'TCS',
        group_topic: extItem.topic || (prob.metadata && prob.metadata.group_topic) || 'TCS Preparation',
        question_number: extItem.id,
      };

      // Delete generic/contradictory fields instead of writing misleading boilerplate
      if (!isGenericOrInvalidEdgeCases(extItem.edge_cases, prob.constraints)) {
        nextMeta.edge_cases = extItem.edge_cases.trim();
      } else {
        delete nextMeta.edge_cases;
      }

      if (!isGenericOrContradictoryExtremeCase(extItem.extreme_test_case, prob.constraints)) {
        nextMeta.extreme_test_case = extItem.extreme_test_case.trim();
      } else {
        delete nextMeta.extreme_test_case;
      }

      if (!isGenericAssumption(extItem.assumptions)) {
        nextMeta.assumptions = extItem.assumptions.trim();
      } else {
        delete nextMeta.assumptions;
      }

      // Do not stamp unverified "optimal" complexity without a verified solution
      if (!nextMeta.complexity_verified) {
        delete nextMeta.optimal_worst_case_time;
        delete nextMeta.optimal_auxiliary_space;
      }

      const existingValidHints = getValidProblemHints({
        constraints: prob.constraints,
        text_solution: prob.text_solution,
        metadata: nextMeta,
        hints: prob.hints,
        external_problem_id: prob.external_problem_id,
      });

      if (dryRun) {
        updatedCount++;
        continue;
      }

      const { error: updateErr } = await supabase
        .from('coding_problems')
        .update({
          metadata: nextMeta,
          hints: existingValidHints,
        })
        .eq('id', prob.id);

      if (updateErr) {
        console.error(`Error updating problem ${prob.external_problem_id}:`, updateErr);
      } else {
        updatedCount++;
      }
    }

    console.log(`Processed ${Math.min(i + BATCH_SIZE, dbProblems.length)} / ${dbProblems.length} problems...`);
  }

  console.log(`\nDone (${dryRun ? 'DRY RUN' : 'APPLIED'}): validated=${updatedCount}, skipped=${skippedCount}`);
}

applyExtremeCases().catch(err => {
  console.error('Fatal error applying extreme cases:', err);
  process.exit(1);
});

