import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ExternalLink, Lock, PlayCircle, Search } from 'lucide-react';
import { getCodeArenaActor, getOptionalAdminClient } from '@/features/code-arena/server';
import { parseYouTubeVideoUrl } from '@/features/code-arena/utils/youtube';

export default async function ProblemVideoViewerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ sheet?: string }>;
}) {
  const { id } = await params;
  const search = await searchParams;
  const sheetId = search?.sheet || null;
  const { supabase, user, isInstructor } = await getCodeArenaActor();
  if (!user) return null;

  const { data: problem } = await supabase
    .from('coding_problems')
    .select('id, title, difficulty, created_by, is_published')
    .eq('id', id)
    .eq('is_published', true)
    .maybeSingle();

  if (!problem) {
    notFound();
  }

  // Match Code Arena battle embargo protection: never reveal video solutions during active battles.
  let lockedByBattle = false;
  if (!isInstructor && problem.created_by !== user.id) {
    const adminClient = await getOptionalAdminClient();
    const { data: activeLinks } = await (adminClient || supabase)
      .from('coding_battle_problems')
      .select('coding_battles!inner(status)')
      .eq('problem_id', id)
      .in('coding_battles.status', ['LOBBY', 'SCHEDULED', 'LIVE'])
      .limit(1);
    lockedByBattle = Array.isArray(activeLinks) && activeLinks.length > 0;
  }

  let youtubeUrl: string | null = null;
  if (!lockedByBattle) {
    if (sheetId) {
      const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sheetId);
      let sheetQuery = supabase.from('coding_sheets').select('id');
      sheetQuery = isUUID ? sheetQuery.eq('id', sheetId) : sheetQuery.eq('slug', sheetId);
      const { data: sheet } = await sheetQuery.maybeSingle();
      if (sheet?.id) {
        const { data: link } = await supabase
          .from('coding_sheet_problems')
          .select('youtube_url')
          .eq('sheet_id', sheet.id)
          .eq('problem_id', id)
          .maybeSingle();
        youtubeUrl = link?.youtube_url || null;
      }
    }

    if (!youtubeUrl) {
      const { data: anyLink } = await supabase
        .from('coding_sheet_problems')
        .select('youtube_url')
        .eq('problem_id', id)
        .not('youtube_url', 'is', null)
        .limit(1)
        .maybeSingle();
      youtubeUrl = anyLink?.youtube_url || null;
    }
  }

  const parsedVideo = parseYouTubeVideoUrl(youtubeUrl);
  const backHref = `/code-arena/problems/${encodeURIComponent(id)}${sheetId ? `?sheet=${encodeURIComponent(sheetId)}` : ''}`;
  const diffColor =
    problem.difficulty === 'HARD' ? '#ef4444' : problem.difficulty === 'MEDIUM' ? '#eab308' : '#22c55e';
  const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(problem.title || 'DSA solution')}`;

  return (
    <main
      style={{
        minHeight: '100dvh',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        padding: '16px',
        background: 'var(--background, #0c0e0d)',
        color: 'var(--foreground, #f4f6f4)',
      }}
    >
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
          padding: '12px 16px',
          borderRadius: '12px',
          border: '1px solid var(--border, #2a302c)',
          background: 'var(--card, #141816)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: '1 1 240px' }}>
          <Link
            href={backHref}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 12px',
              borderRadius: '8px',
              border: '1px solid var(--border, #2a302c)',
              background: 'var(--secondary, #1c211e)',
              color: 'var(--foreground, #f4f6f4)',
              fontSize: '12.5px',
              fontWeight: 600,
              textDecoration: 'none',
              whiteSpace: 'nowrap',
            }}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            Back to Problem
          </Link>

          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <PlayCircle size={16} style={{ color: 'var(--primary, #22c55e)', flexShrink: 0 }} aria-hidden="true" />
              <h1
                style={{
                  margin: 0,
                  fontSize: '1rem',
                  fontWeight: 800,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {problem.title}
              </h1>
              {problem.difficulty && (
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: '999px',
                    color: diffColor,
                    border: `1px solid ${diffColor}55`,
                    background: `${diffColor}1a`,
                  }}
                >
                  {problem.difficulty}
                </span>
              )}
            </div>
          </div>
        </div>

        {parsedVideo && (
          <a
            href={parsedVideo.watchUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 12px',
              borderRadius: '8px',
              border: '1px solid rgba(34, 197, 94, 0.4)',
              background: 'rgba(34, 197, 94, 0.12)',
              color: 'var(--primary, #22c55e)',
              fontSize: '12.5px',
              fontWeight: 700,
              textDecoration: 'none',
              whiteSpace: 'nowrap',
            }}
          >
            Open on YouTube
            <ExternalLink size={13} aria-hidden="true" />
          </a>
        )}
      </header>

      <section
        style={{
          flex: '1 1 auto',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: '100%',
          maxWidth: '1200px',
          margin: '0 auto',
        }}
      >
        {lockedByBattle ? (
          <div
            style={{
              padding: '32px',
              borderRadius: '14px',
              border: '1px solid var(--border, #2a302c)',
              background: 'var(--card, #141816)',
              textAlign: 'center',
              maxWidth: '460px',
            }}
          >
            <Lock size={28} style={{ color: '#eab308', marginBottom: '10px' }} aria-hidden="true" />
            <h2 style={{ margin: '0 0 6px', fontSize: '1.05rem' }}>Video Solution Locked</h2>
            <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted, #9aa39d)' }}>
              Video explanations are unavailable while this problem is part of an active battle.
            </p>
          </div>
        ) : !parsedVideo ? (
          <div
            style={{
              padding: '32px',
              borderRadius: '14px',
              border: '1px dashed var(--border, #2a302c)',
              background: 'var(--card, #141816)',
              textAlign: 'center',
              maxWidth: '460px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <PlayCircle size={32} style={{ color: 'var(--text-muted, #9aa39d)' }} aria-hidden="true" />
            <h2 style={{ margin: 0, fontSize: '1.05rem' }}>No video solution available</h2>
            <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted, #9aa39d)' }}>
              This problem does not have a linked walkthrough video yet.
            </p>
            <a
              href={searchUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                borderRadius: '8px',
                border: '1px solid var(--primary, #22c55e)',
                background: 'rgba(34, 197, 94, 0.12)',
                color: 'var(--primary, #22c55e)',
                fontSize: '13px',
                fontWeight: 700,
                textDecoration: 'none',
              }}
            >
              <Search size={14} aria-hidden="true" />
              Search YouTube
            </a>
          </div>
        ) : (
          <div
            style={{
              position: 'relative',
              width: '100%',
              aspectRatio: '16 / 9',
              background: '#000',
              borderRadius: '14px',
              overflow: 'hidden',
              border: '1px solid var(--border, #2a302c)',
            }}
          >
            <iframe
              src={parsedVideo.embedUrl}
              title={`Video Solution: ${problem.title}`}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 'none' }}
            />
          </div>
        )}
      </section>
    </main>
  );
}

