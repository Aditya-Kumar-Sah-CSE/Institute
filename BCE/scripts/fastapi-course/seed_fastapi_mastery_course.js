/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Idempotent Database Seeder for:
 * "FastAPI & Python Backend Mastery"
 *
 * - Safe on repeated runs: never drops/truncates tables and never touches other courses or users.
 * - Populates 18 interactive lessons across Weeks 1-8 (Vol. 1 Ch 1-10 + Vol. 2 Projects 1-5 + Capstone + Appendix),
 *   matching Workbook HTML (`notes`) + `interactive_steps` (JSONB), 12 graded assignments,
 *   105 verified MCQs, course notices, and an onboarding poll.
 */

const fs = require('fs');
const path = require('path');
const postgres = require('postgres');

const CREATOR_ID = 'd175f6b1-ef9d-428a-8a26-14365a624ae9';
const COURSE_TITLE = 'FastAPI & Python Backend Mastery';
const COURSE_DESCRIPTION =
  '100% practical Python 3.12 & FastAPI backend engineering course: virtual environments (.venv), live Swagger /docs & ReDoc, REST APIs, Pydantic v2 validation, persistent SQLite databases, PyJWT + bcrypt authentication, RBAC middleware, 5 real-world backend projects, a 6-router Unified Capstone API, and 105 verified MCQs.';
const COURSE_TAGS = [
  'fastapi',
  'python',
  'backend',
  'swagger',
  'openapi',
  'pydantic',
  'jwt',
  'sqlite',
  'rbac',
  'rest-api',
];

function loadEnv() {
  const envPath = path.join(__dirname, '..', '..', '.env');
  if (!fs.existsSync(envPath)) {
    throw new Error(`.env file not found at ${envPath}`);
  }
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
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL missing in BCE/.env');
  }
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function compactHtml(parts) {
  return parts
    .join('')
    .replace(/>\s+</g, '><')
    .trim();
}

function renderStepHtml(step) {
  const html = [];
  html.push('<div class="wb-card" style="margin-bottom:16px;">');
  if (step.badge) {
    html.push(`<div class="wb-badge">${esc(step.badge)}</div>`);
  }
  html.push(`<h3>${esc(step.stepNumber ? `${step.stepNumber}. ` : '')}${esc(step.title)}</h3>`);
  if (step.summary) {
    html.push(`<p><strong>Summary:</strong> ${esc(step.summary)}</p>`);
  }
  if (step.definition) {
    html.push(`<p>${esc(step.definition)}</p>`);
  }
  if (Array.isArray(step.keywords) && step.keywords.length > 0) {
    html.push('<div style="display:flex;flex-wrap:wrap;gap:6px;margin:8px 0;">');
    for (const kw of step.keywords) {
      html.push(`<span class="wb-chip"><code>${esc(kw)}</code></span>`);
    }
    html.push('</div>');
  }
  if (step.syntax) {
    html.push(
      `<h4>Syntax</h4><pre class="wb-code"><code>${esc(step.syntax)}</code></pre>`
    );
  }
  if (Array.isArray(step.examples) && step.examples.length > 0) {
    for (const ex of step.examples) {
      html.push('<div class="wb-callout">');
      if (ex.title) html.push(`<strong>${esc(ex.title)}</strong>`);
      if (ex.code) {
        html.push(`<pre class="wb-code"><code>${esc(ex.code)}</code></pre>`);
      }
      if (ex.explanation) {
        html.push(`<p>${esc(ex.explanation)}</p>`);
      }
      html.push('</div>');
    }
  }
  if (Array.isArray(step.sections) && step.sections.length > 0) {
    for (const sec of step.sections) {
      if (sec.heading) html.push(`<h4>${esc(sec.heading)}</h4>`);
      if (Array.isArray(sec.points) && sec.points.length > 0) {
        html.push('<ul>');
        for (const pt of sec.points) {
          html.push(`<li>${esc(pt)}</li>`);
        }
        html.push('</ul>');
      }
    }
  }
  if (Array.isArray(step.tableRows) && step.tableRows.length > 0) {
    html.push('<table class="wb-table"><thead><tr><th>Command / Pattern</th><th>Purpose</th><th>Expected Outcome</th></tr></thead><tbody>');
    for (const row of step.tableRows) {
      html.push(
        `<tr><td><code>${esc(row.col1)}</code></td><td>${esc(row.col2)}</td><td>${esc(row.col3)}</td></tr>`
      );
    }
    html.push('</tbody></table>');
  }
  if (Array.isArray(step.keyPoints) && step.keyPoints.length > 0) {
    html.push('<h4>Key Takeaways</h4><ul>');
    for (const kp of step.keyPoints) {
      html.push(`<li>${esc(kp)}</li>`);
    }
    html.push('</ul>');
  }
  if (Array.isArray(step.testCases) && step.testCases.length > 0) {
    html.push('<h4>Verification Cases</h4><ul>');
    for (const tc of step.testCases) {
      html.push(`<li>${esc(typeof tc === 'string' ? tc : `${tc.input || ''} -> ${tc.expected || ''}`)}</li>`);
    }
    html.push('</ul>');
  }
  if (step.starterCode && step.runMode && step.runMode !== 'none') {
    html.push(
      '<p><em>Interactive IDE Tip: Switch to Guided Mode to edit <code>main.py</code>, launch Swagger <code>/docs</code>, inspect SQLite tables, or run Smart Terminal checks.</em></p>'
    );
  }
  if (Array.isArray(step.hints) && step.hints.length > 0) {
    html.push('<details><summary>Show Hints</summary><ul>');
    for (const h of step.hints) {
      html.push(`<li>Step ${esc(h.step)}: ${esc(h.text)}</li>`);
    }
    html.push('</ul></details>');
  }
  if (step.solutionCode) {
    html.push(`<details><summary>Reference Solution</summary><pre class="wb-code"><code>${esc(step.solutionCode)}</code></pre></details>`);
  }
  html.push('</div>');
  return compactHtml(html);
}

function renderLessonNotesHtml(lesson) {
  const parts = [];
  parts.push('<div class="wb-lesson">');
  parts.push(
    `<div class="wb-hero"><span class="wb-badge">Week ${esc(lesson.week)} • FastAPI Mastery</span><h2>${esc(lesson.title)}</h2><p>XP Reward: ${esc(lesson.xp)} XP • Practice with live Swagger UI (/docs), Pyodide FastAPI runtime, and local .venv labs.</p></div>`
  );
  if (lesson.assignment) {
    parts.push(
      `<div class="wb-callout"><strong>Graded Deliverable: ${esc(lesson.assignment.title)} (+${esc(lesson.assignment.xp_reward)} XP)</strong><p>${esc(lesson.assignment.description)}</p></div>`
    );
  }
  for (const step of lesson.steps || []) {
    parts.push(renderStepHtml(step));
  }
  parts.push('</div>');
  return compactHtml(parts);
}

function buildAllLessons(meta, mcqs) {
  const { makeOrientationSteps, chaptersPart1 } = require('./data/chapters_vol1_part1');
  const { chaptersPart2 } = require('./data/chapters_vol1_part2');
  const { projectsVol2, makeAppendixLesson } = require('./data/projects_vol2');

  const orientationLesson = {
    week: 1,
    title: '0. Course Setup, Virtual Env (.venv) & Swagger Studio',
    xp: 30,
    steps: makeOrientationSteps(meta),
  };

  const appendixLesson = makeAppendixLesson(meta, mcqs);

  return [
    orientationLesson,
    ...chaptersPart1,
    ...chaptersPart2,
    ...projectsVol2,
    appendixLesson,
  ];
}

function deriveMcqDifficulty(num) {
  if (num <= 25) return 'easy';
  if ((num >= 65 && num <= 80) || num >= 96) return 'hard';
  return 'medium';
}

async function main() {
  loadEnv();
  const meta = require('../../src/features/courses/data/fastapi-mastery/meta.json');
  const mcqs = require('../../src/features/courses/data/fastapi-mastery/mcqs.json');
  const lessonsData = buildAllLessons(meta, mcqs);

  if (lessonsData.length !== 18) {
    throw new Error(`Expected 18 lessons, got ${lessonsData.length}`);
  }
  if (mcqs.length !== 105) {
    throw new Error(`Expected 105 MCQs, got ${mcqs.length}`);
  }

  const sql = postgres(process.env.DATABASE_URL, { max: 1 });

  try {
    // 1. Resolve creator profile safely
    let creatorId = CREATOR_ID;
    const creatorRows = await sql`
      SELECT id FROM public.profiles WHERE id = ${CREATOR_ID} LIMIT 1
    `;
    if (creatorRows.length === 0) {
      const adminRows = await sql`
        SELECT id FROM public.profiles WHERE role IN ('admin', 'instructor') ORDER BY created_at LIMIT 1
      `;
      if (adminRows.length === 0) {
        throw new Error('No admin/instructor profile found to attach course_created_by.');
      }
      creatorId = adminRows[0].id;
    }

    // 2. Find or create target course (never touch other courses)
    let [course] = await sql`
      SELECT id, title FROM public.courses
      WHERE title = ${COURSE_TITLE} AND is_deleted IS NOT TRUE
      LIMIT 1
    `;

    if (!course) {
      [course] = await sql`
        INSERT INTO public.courses (
          title, description, difficulty, tags, is_published, enrollment_restriction, created_by
        )
        VALUES (
          ${COURSE_TITLE},
          ${COURSE_DESCRIPTION},
          'skill',
          ${COURSE_TAGS},
          true,
          'any',
          ${creatorId}
        )
        RETURNING id, title
      `;
      console.log(`Created course: ${course.title} (${course.id})`);
    } else {
      await sql`
        UPDATE public.courses
        SET
          description = ${COURSE_DESCRIPTION},
          difficulty = 'skill',
          tags = ${COURSE_TAGS},
          is_published = true,
          enrollment_restriction = 'any'
        WHERE id = ${course.id}
      `;
      console.log(`Updating existing course: ${course.title} (${course.id})`);
    }

    const courseId = course.id;

    // 3. Ensure instructor attribution
    await sql`
      INSERT INTO public.course_instructors (course_id, instructor_id)
      VALUES (${courseId}, ${creatorId})
      ON CONFLICT DO NOTHING
    `;

    // 4. Upsert all 18 lessons + assignments by sort_order
    const existingLessons = await sql`
      SELECT id, sort_order FROM public.lessons WHERE course_id = ${courseId} ORDER BY sort_order
    `;
    const lessonByOrder = new Map(existingLessons.map((r) => [r.sort_order, r.id]));

    let assignmentCount = 0;
    for (let idx = 0; idx < lessonsData.length; idx++) {
      const lesson = lessonsData[idx];
      const sortOrder = idx + 1;
      const notesHtml = renderLessonNotesHtml(lesson);
      if (/<script\b/i.test(notesHtml)) {
        throw new Error(`Unsafe <script tag detected in lesson ${lesson.title}`);
      }
      const stepsPayload = lesson.steps || [];
      let lessonId = lessonByOrder.get(sortOrder);

      if (lessonId) {
        await sql`
          UPDATE public.lessons
          SET
            title = ${lesson.title},
            notes = ${notesHtml},
            xp_reward = ${lesson.xp},
            week_number = ${lesson.week},
            interactive_steps = ${sql.json(stepsPayload)}
          WHERE id = ${lessonId}
        `;
      } else {
        const [inserted] = await sql`
          INSERT INTO public.lessons (
            course_id, title, youtube_url, notes, pdf_url, xp_reward, sort_order, week_number, interactive_steps
          )
          VALUES (
            ${courseId},
            ${lesson.title},
            null,
            ${notesHtml},
            null,
            ${lesson.xp},
            ${sortOrder},
            ${lesson.week},
            ${sql.json(stepsPayload)}
          )
          RETURNING id
        `;
        lessonId = inserted.id;
      }

      if (lesson.assignment) {
        assignmentCount += 1;
        const a = lesson.assignment;
        const existingAssign = await sql`
          SELECT id FROM public.assignments WHERE lesson_id = ${lessonId} LIMIT 1
        `;
        if (existingAssign.length > 0) {
          await sql`
            UPDATE public.assignments
            SET
              title = ${a.title},
              type = ${a.type || 'code'},
              description = ${a.description},
              xp_reward = ${a.xp_reward},
              requires_github = ${Boolean(a.requires_github)},
              requires_deploy = ${Boolean(a.requires_deploy)}
            WHERE id = ${existingAssign[0].id}
          `;
        } else {
          await sql`
            INSERT INTO public.assignments (
              lesson_id, title, type, description, xp_reward, requires_github, requires_deploy
            )
            VALUES (
              ${lessonId},
              ${a.title},
              ${a.type || 'code'},
              ${a.description},
              ${a.xp_reward},
              ${Boolean(a.requires_github)},
              ${Boolean(a.requires_deploy)}
            )
          `;
        }
      }
    }

    // 5. Upsert all 105 MCQs cleanly by display_order
    const existingMcqs = await sql`
      SELECT id, display_order FROM public.course_mcqs WHERE course_id = ${courseId}
    `;
    const mcqByOrder = new Map(existingMcqs.map((r) => [r.display_order, r.id]));

    for (const q of mcqs) {
      const difficulty = deriveMcqDifficulty(q.num);
      const existingId = mcqByOrder.get(q.num);
      if (existingId) {
        await sql`
          UPDATE public.course_mcqs
          SET
            question_text = ${q.question},
            option_a = ${q.option_a},
            option_b = ${q.option_b},
            option_c = ${q.option_c},
            option_d = ${q.option_d},
            correct_option = ${q.correct_option},
            source_type = 'scratch',
            is_active = true,
            difficulty = ${difficulty},
            marks = 1,
            category = ${q.category},
            explanation = ${q.explanation},
            updated_at = NOW()
          WHERE id = ${existingId}
        `;
      } else {
        await sql`
          INSERT INTO public.course_mcqs (
            course_id, question_text, option_a, option_b, option_c, option_d,
            correct_option, source_type, display_order, is_active, difficulty,
            marks, category, explanation, created_by
          )
          VALUES (
            ${courseId},
            ${q.question},
            ${q.option_a},
            ${q.option_b},
            ${q.option_c},
            ${q.option_d},
            ${q.correct_option},
            'scratch',
            ${q.num},
            true,
            ${difficulty},
            1,
            ${q.category},
            ${q.explanation},
            ${creatorId}
          )
        `;
      }
    }

    // 6. Seed notices idempotently
    const noticesToSeed = [
      {
        title: 'Welcome to FastAPI & Python Backend Mastery!',
        content:
          'Practice directly inside the built-in FastAPI Swagger Studio (/docs, /redoc, /openapi.json, SQLite DB Browser) or run the local Python 3.12 virtual environment lab inside BCE/fastapi-lab/. Complete all 18 lessons, 5 projects, the 6-router Capstone API, and test yourself on all 105 Course MCQs.',
      },
      {
        title: 'Virtual Environment (.venv) & Curl Workflow Guide',
        content:
          'Start every API lab by creating & activating a Python virtual environment (`python3 -m venv .venv` then `source .venv/bin/activate`), starting Uvicorn (`uvicorn main:app --reload`), and inspecting requests in Swagger `/docs` or testing endpoints directly via `curl` in the Smart Terminal.',
      },
    ];

    for (const notice of noticesToSeed) {
      const found = await sql`
        SELECT id FROM public.course_notices
        WHERE course_id = ${courseId} AND title = ${notice.title}
        LIMIT 1
      `;
      if (found.length === 0) {
        await sql`
          INSERT INTO public.course_notices (course_id, created_by, title, content)
          VALUES (${courseId}, ${creatorId}, ${notice.title}, ${notice.content})
        `;
      }
    }

    // 7. Seed poll idempotently
    const pollQuestion = 'Which FastAPI project or topic are you most excited to ship first?';
    const existingPolls = await sql`
      SELECT id FROM public.course_polls
      WHERE course_id = ${courseId} AND question = ${pollQuestion}
      LIMIT 1
    `;
    if (existingPolls.length === 0) {
      const [poll] = await sql`
        INSERT INTO public.course_polls (course_id, created_by, question, is_multiple_choice)
        VALUES (${courseId}, ${creatorId}, ${pollQuestion}, false)
        RETURNING id
      `;
      const options = [
        'Project 1 & 2: CRUD APIs + Persistent SQLite + Swagger /docs',
        'Project 3: Private Bookmark API with PyJWT + Passlib bcrypt',
        'Project 4: Mini Blog with Roles (RBAC), Depends() & IDOR Defense',
        'Project 5 & Capstone: URL Shortener (307) + 6-Router Unified API',
      ];
      for (const opt of options) {
        await sql`
          INSERT INTO public.course_poll_options (poll_id, option_text)
          VALUES (${poll.id}, ${opt})
        `;
      }
    }

    // 8. Sync course aggregates accurately
    const [stats] = await sql`
      SELECT
        COUNT(*)::int AS lesson_count,
        COALESCE(SUM(xp_reward), 0)::int AS total_xp
      FROM public.lessons
      WHERE course_id = ${courseId}
    `;
    await sql`
      UPDATE public.courses
      SET lesson_count = ${stats.lesson_count}, total_xp = ${stats.total_xp}
      WHERE id = ${courseId}
    `;

    console.log(
      JSON.stringify(
        {
          status: 'OK',
          courseId,
          courseTitle: COURSE_TITLE,
          lessonCount: stats.lesson_count,
          totalXp: stats.total_xp,
          assignments: assignmentCount,
          mcqs: mcqs.length,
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
  console.error('FastAPI course seeder failed:', err);
  process.exit(1);
});
