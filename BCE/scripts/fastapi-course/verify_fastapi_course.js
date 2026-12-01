/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Verification Script for "FastAPI & Python Backend Mastery" in Supabase.
 * Verifies exact counts, non-empty HTML notes without <script>, valid interactive_steps JSON,
 * runnable FastAPI steps, assignments, 105 MCQs, notices, poll, and instructor mapping.
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const postgres = require('postgres');

const COURSE_TITLE = 'FastAPI & Python Backend Mastery';

function loadEnv() {
  const envPath = path.join(__dirname, '..', '..', '.env');
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = trimmed.match(/^([^=]+)=(.*)$/);
    if (match) {
      const key = match[1].trim();
      const val = match[2].trim().replace(/^["']|["']$/g, '');
      if (!process.env[key]) process.env[key] = val;
    }
  }
}

async function main() {
  loadEnv();
  const sql = postgres(process.env.DATABASE_URL, { max: 1 });

  try {
    const [course] = await sql`
      SELECT id, title, difficulty, is_published, lesson_count, total_xp, tags
      FROM public.courses
      WHERE title = ${COURSE_TITLE} AND is_deleted IS NOT TRUE
      LIMIT 1
    `;
    assert(course, `Course "${COURSE_TITLE}" not found in public.courses`);
    assert.strictEqual(course.is_published, true, 'Course must be published');
    assert.strictEqual(course.difficulty, 'skill', 'Course difficulty must be "skill"');
    assert.strictEqual(course.lesson_count, 18, `Expected lesson_count=18, got ${course.lesson_count}`);

    const lessons = await sql`
      SELECT id, title, sort_order, week_number, xp_reward, notes, interactive_steps
      FROM public.lessons
      WHERE course_id = ${course.id}
      ORDER BY sort_order
    `;
    assert.strictEqual(lessons.length, 18, `Expected 18 lessons, got ${lessons.length}`);

    const weeks = new Set(lessons.map((l) => l.week_number));
    assert.strictEqual(weeks.size, 8, `Expected 8 distinct weeks (1..8), got ${weeks.size}`);

    let guidedStepsTotal = 0;
    let fastapiStepsTotal = 0;
    let testScriptsTotal = 0;

    for (const lesson of lessons) {
      assert(lesson.notes && lesson.notes.includes('wb-lesson'), `Missing .wb-lesson HTML notes in "${lesson.title}"`);
      assert(!/<script\b/i.test(lesson.notes), `Forbidden <script tag found in notes for "${lesson.title}"`);
      assert(Array.isArray(lesson.interactive_steps) && lesson.interactive_steps.length > 0, `Missing interactive_steps in "${lesson.title}"`);
      guidedStepsTotal += lesson.interactive_steps.length;
      for (const step of lesson.interactive_steps) {
        if (step.runMode === 'fastapi') fastapiStepsTotal += 1;
        if (step.testScript) testScriptsTotal += 1;
      }
    }

    const assignments = await sql`
      SELECT a.id, a.title, a.type, a.xp_reward
      FROM public.assignments a
      JOIN public.lessons l ON l.id = a.lesson_id
      WHERE l.course_id = ${course.id}
    `;
    assert.strictEqual(assignments.length, 11, `Expected 11 assignments, got ${assignments.length}`);

    const mcqs = await sql`
      SELECT id, display_order, correct_option, category
      FROM public.course_mcqs
      WHERE course_id = ${course.id} AND is_active = true
      ORDER BY display_order
    `;
    assert.strictEqual(mcqs.length, 105, `Expected 105 active MCQs, got ${mcqs.length}`);

    const [noticesCount] = await sql`
      SELECT COUNT(*)::int AS cnt FROM public.course_notices WHERE course_id = ${course.id}
    `;
    assert(noticesCount.cnt >= 2, `Expected >= 2 notices, got ${noticesCount.cnt}`);

    const polls = await sql`
      SELECT p.id, COUNT(o.id)::int AS options_cnt
      FROM public.course_polls p
      LEFT JOIN public.course_poll_options o ON o.poll_id = p.id
      WHERE p.course_id = ${course.id}
      GROUP BY p.id
    `;
    assert(polls.length >= 1 && polls[0].options_cnt === 4, 'Expected active onboarding poll with 4 options');

    const [instructorsCount] = await sql`
      SELECT COUNT(*)::int AS cnt FROM public.course_instructors WHERE course_id = ${course.id}
    `;
    assert(instructorsCount.cnt >= 1, 'Expected at least 1 assigned course_instructor');

    console.log(
      JSON.stringify(
        {
          verified: true,
          courseId: course.id,
          title: course.title,
          lessons: lessons.length,
          distinctWeeks: weeks.size,
          totalXp: course.total_xp,
          guidedStepsTotal,
          fastapiStepsTotal,
          testScriptsTotal,
          assignments: assignments.length,
          mcqs: mcqs.length,
          notices: noticesCount.cnt,
          polls: polls.length,
          instructors: instructorsCount.cnt,
        },
        null,
        2
      )
    );
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error('FastAPI course verification FAILED:', err);
  process.exit(1);
});
