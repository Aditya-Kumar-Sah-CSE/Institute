'use client';

import { useEffect, useMemo, useState } from 'react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { createClient } from '@/lib/supabase/client';
import { Check, Copy } from 'lucide-react';

interface ShareSnippetModalProps {
  isOpen: boolean;
  onClose: () => void;
  code: string;
  language: string;
  title: string;
}

export default function ShareSnippetModal({
  isOpen,
  onClose,
  code,
  language,
  title,
}: ShareSnippetModalProps) {
  const [courses, setCourses] = useState<any[]>([]);
  const [selectedCourse, setSelectedCourse] = useState('');
  const [lessons, setLessons] = useState<any[]>([]);
  const [selectedLesson, setSelectedLesson] = useState('');
  const [loadingCourses, setLoadingCourses] = useState(false);
  const [loadingLessons, setLoadingLessons] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const supabase = useMemo(() => createClient(), []);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;

    async function fetchEnrolledCourses() {
      setLoadingCourses(true);
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user || !active) return;

        const { data: enrollments } = await supabase
          .from('enrollments')
          .select('course_id, courses(id, title)')
          .eq('user_id', user.id);

        if (!active) return;
        const enrolled = enrollments
          ? enrollments.map((e: any) => e.courses).filter(Boolean)
          : [];
        setCourses(enrolled);
      } catch (e) {
        console.error(e);
      } finally {
        if (active) setLoadingCourses(false);
      }
    }
    void fetchEnrolledCourses();
    return () => {
      active = false;
    };
  }, [isOpen, supabase]);

  useEffect(() => {
    if (!selectedCourse) {
      setLessons([]);
      setSelectedLesson('');
      return;
    }
    let active = true;

    async function fetchLessons() {
      setLoadingLessons(true);
      try {
        const { data } = await supabase
          .from('lessons')
          .select('id, title, sort_order')
          .eq('course_id', selectedCourse)
          .order('sort_order', { ascending: true });
        if (active && data) {
          setLessons(data);
        }
      } catch (e) {
        console.error(e);
      } finally {
        if (active) setLoadingLessons(false);
      }
    }
    void fetchLessons();
    return () => {
      active = false;
    };
  }, [selectedCourse, supabase]);

  const handleCopyLink = () => {
    const baseUrl = window.location.origin + window.location.pathname;
    const shareUrl = `${baseUrl}?code=${encodeURIComponent(code)}&lang=${encodeURIComponent(language)}&title=${encodeURIComponent(title)}`;
    void navigator.clipboard.writeText(shareUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleShareToDoubt = () => {
    if (!selectedCourse || !selectedLesson) return alert('Select course and lesson first');
    localStorage.setItem('bce:shared-code', code);
    localStorage.setItem('bce:shared-language', language);
    const targetUrl = new URL(`/courses/${selectedCourse}/${selectedLesson}`, window.location.origin);
    targetUrl.searchParams.set('askDoubt', 'true');
    window.open(targetUrl.toString(), '_blank', 'noopener,noreferrer');
  };

  const handleShareToAssignment = () => {
    if (!selectedCourse || !selectedLesson) return alert('Select course and lesson first');
    localStorage.setItem('bce:shared-code', code);
    localStorage.setItem('bce:shared-language', language);
    const targetUrl = new URL(`/courses/${selectedCourse}/${selectedLesson}`, window.location.origin);
    targetUrl.searchParams.set('fromCompiler', 'true');
    window.open(targetUrl.toString(), '_blank', 'noopener,noreferrer');
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Share Snippet Workspace">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
        <p style={{ fontSize: 'var(--text-sm)', color: 'var(--muted-foreground)', margin: 0 }}>
          Generate a shareable playground link or attach your code directly to your course materials:
        </p>

        <Button type="button" size="sm" variant="secondary" onClick={handleCopyLink}>
          {copiedLink ? <Check size={14} /> : <Copy size={14} />}
          {copiedLink ? 'Link Copied' : 'Copy Playground Link'}
        </Button>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--space-sm)',
            background: 'var(--secondary)',
            padding: 'var(--space-sm)',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border)',
          }}
        >
          <div
            style={{
              fontWeight: 700,
              fontSize: 'var(--text-xs)',
              textTransform: 'uppercase',
              color: 'var(--muted-foreground)',
            }}
          >
            Share to Enrolled Course / Lesson
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-xs)' }}>
            <label htmlFor="share-course-select" style={{ fontSize: 'var(--text-xs)', color: 'var(--muted-foreground)' }}>
              Course
            </label>
            <select
              id="share-course-select"
              style={{
                padding: '8px',
                background: 'var(--input)',
                border: '1px solid var(--border)',
                color: 'var(--foreground)',
                borderRadius: '4px',
                outline: 'none',
              }}
              value={selectedCourse}
              onChange={(e) => setSelectedCourse(e.target.value)}
              disabled={loadingCourses}
            >
              <option value="">{loadingCourses ? 'Loading courses...' : '-- Choose Course --'}</option>
              {courses.map((course: any) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </select>
          </div>

          {selectedCourse && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-xs)' }}>
              <label htmlFor="share-lesson-select" style={{ fontSize: 'var(--text-xs)', color: 'var(--muted-foreground)' }}>
                Lesson
              </label>
              <select
                id="share-lesson-select"
                style={{
                  padding: '8px',
                  background: 'var(--input)',
                  border: '1px solid var(--border)',
                  color: 'var(--foreground)',
                  borderRadius: '4px',
                  outline: 'none',
                }}
                value={selectedLesson}
                onChange={(e) => setSelectedLesson(e.target.value)}
                disabled={loadingLessons}
              >
                <option value="">{loadingLessons ? 'Loading lessons...' : '-- Choose Lesson --'}</option>
                {lessons.map((lesson: any) => (
                  <option key={lesson.id} value={lesson.id}>
                    {lesson.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div style={{ display: 'flex', gap: 'var(--space-sm)', marginTop: 'var(--space-xs)', flexWrap: 'wrap' }}>
            <Button
              size="sm"
              variant="primary"
              onClick={handleShareToDoubt}
              disabled={!selectedCourse || !selectedLesson}
            >
              Ask Doubt with Code
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={handleShareToAssignment}
              disabled={!selectedCourse || !selectedLesson}
            >
              Submit to Assignment
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

