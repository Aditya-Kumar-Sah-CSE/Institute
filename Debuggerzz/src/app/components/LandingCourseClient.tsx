'use client';

import React, { useState, useRef, useCallback } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { Lock, BookOpen, Layers, Star, ChevronLeft, ChevronRight, User, Compass } from 'lucide-react';
import { getPreviewCourses } from './LandingPreviewActions';

const ExploreCourseSheet = dynamic(() => import('./ExploreCourseSheet'), { ssr: false });

function getInstructorNames(course: any): string[] {
  const names: string[] = [];
  const primary = course.instructor_name || (Array.isArray(course.profiles) ? course.profiles[0]?.name : course.profiles?.name);
  if (primary && typeof primary === 'string' && primary.trim()) {
    names.push(primary.trim());
  }

  if (course.co_instructors) {
    let coList: any[] = [];
    if (Array.isArray(course.co_instructors)) {
      coList = course.co_instructors;
    } else if (typeof course.co_instructors === 'string') {
      try {
        const parsed = JSON.parse(course.co_instructors);
        if (Array.isArray(parsed)) coList = parsed;
        else coList = course.co_instructors.split(',');
      } catch {
        coList = course.co_instructors.split(',');
      }
    }
    coList.forEach((ci: any) => {
      const name = typeof ci === 'string' ? ci.trim() : ci?.name?.trim();
      if (name && !names.includes(name)) {
        names.push(name);
      }
    });
  }
  return names;
}

export default function LandingCourseClient({ 
  initialCourses, 
  categories 
}: { 
  initialCourses: any[], 
  categories: string[] 
}) {
  const [courses, setCourses] = useState(initialCourses);
  const [activeCategory, setActiveCategory] = useState('All Categories');
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(initialCourses.length === 100);
  const [activeIndex, setActiveIndex] = useState(0);
  const [exploringCourseId, setExploringCourseId] = useState<string | null>(null);
  
  const observerRef = useRef<IntersectionObserver | null>(null);
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const loadingRef = useRef(false);
  
  // Drag states
  const isDragging = useRef(false);
  const startX = useRef(0);
  const containerLeftRef = useRef(0);
  const scrollLeftRef = useRef(0);
  const scrollRafRef = useRef<number | null>(null);
  const isMounted = useRef(false);

  // Scroll to target card index smoothly
  const scrollToCard = useCallback((targetIndex: number) => {
    if (!carouselRef.current || courses.length === 0) return;
    const container = carouselRef.current;
    const clampedIndex = Math.max(0, Math.min(courses.length - 1, targetIndex));
    const children = Array.from(container.children) as HTMLElement[];
    if (children[clampedIndex]) {
      const targetCard = children[clampedIndex];
      const scrollPosition = targetCard.offsetLeft - (container.offsetWidth - targetCard.offsetWidth) / 2;
      container.scrollTo({
        left: Math.max(0, scrollPosition),
        behavior: 'smooth'
      });
      setActiveIndex(clampedIndex);
    }
  }, [courses.length]);

  // Handle scroll active index calculation (rAF-throttled to avoid layout thrashing)
  const handleScroll = useCallback(() => {
    if (!isMounted.current || !carouselRef.current || courses.length === 0) return;
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const container = carouselRef.current;
      if (!container) return;
      const children = Array.from(container.children) as HTMLElement[];
      if (children.length === 0) return;

      const containerCenter = container.scrollLeft + container.offsetWidth / 2;
      let closestIndex = 0;
      let minDistance = Infinity;

      for (let idx = 0; idx < children.length; idx++) {
        const child = children[idx];
        const childCenter = child.offsetLeft + child.offsetWidth / 2;
        const distance = Math.abs(containerCenter - childCenter);
        if (distance < minDistance) {
          minDistance = distance;
          closestIndex = idx;
        }
      }

      setActiveIndex((prev) => (prev === closestIndex ? prev : closestIndex));
    });
  }, [courses.length]);

  React.useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  const loadMore = useCallback(async (currentPage: number, currentCategory: string) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    
    try {
      const nextPage = currentPage + 1;
      const { data } = await getPreviewCourses(nextPage, 100, currentCategory);
      if (data && data.length > 0) {
        setCourses(prev => {
          const newCourses = data.filter((d: any) => !prev.some(p => p.id === d.id));
          return [...prev, ...newCourses];
        });
        setPage(nextPage);
        if (data.length < 100) setHasMore(false);
      } else {
        setHasMore(false);
      }
    } catch (error) {
      console.error('Error loading more courses:', error);
      setHasMore(false);
    }
    
    loadingRef.current = false;
  }, []);

  const lastElementRef = useCallback((node: HTMLDivElement | null) => {
    if (loadingRef.current) return;
    if (observerRef.current) observerRef.current.disconnect();
    
    observerRef.current = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting && hasMore && !loadingRef.current) {
        loadMore(page, activeCategory);
      }
    });
    
    if (node) observerRef.current.observe(node);
  }, [hasMore, page, activeCategory, loadMore]);

  const handleCategoryChange = async (cat: string) => {
    if (cat === activeCategory) return;
    setActiveCategory(cat);
    setPage(0);
    setActiveIndex(0);
    const { data } = await getPreviewCourses(0, 100, cat);
    setCourses(data || []);
    setHasMore(data && data.length === 100);
    if (carouselRef.current) {
      carouselRef.current.scrollTo({ left: 0, behavior: 'smooth' });
    }
  };

  // Mouse drag handlers for desktop/tablet
  const onMouseDown = (e: React.MouseEvent) => {
    if (!carouselRef.current) return;
    isDragging.current = true;
    containerLeftRef.current = carouselRef.current.offsetLeft;
    startX.current = e.pageX - containerLeftRef.current;
    scrollLeftRef.current = carouselRef.current.scrollLeft;
  };
  const onMouseLeave = () => { isDragging.current = false; };
  const onMouseUp = () => { isDragging.current = false; };
  const onMouseMove = (e: React.MouseEvent) => {
    if (!isDragging.current || !carouselRef.current) return;
    e.preventDefault();
    const x = e.pageX - containerLeftRef.current;
    const walk = (x - startX.current) * 1.5; 
    carouselRef.current.scrollLeft = scrollLeftRef.current - walk;
  };

  // Mouse wheel handler: support horizontal swipe or Shift+Wheel without hijacking vertical scroll
  const handleWheel = (e: React.WheelEvent) => {
    if (!carouselRef.current) return;
    if (e.shiftKey && e.deltaY !== 0) {
      e.preventDefault();
      carouselRef.current.scrollLeft += e.deltaY * 1.2;
    } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      carouselRef.current.scrollLeft += e.deltaX;
    }
  };

  const allTabs = ['All Categories', ...categories];

  return (
    <>
      <div className="category-tabs-container">
        {allTabs.map(cat => (
          <button 
            key={cat} 
            className={`category-tab ${activeCategory === cat ? 'active' : ''}`}
            onClick={() => handleCategoryChange(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      {(!courses || courses.length === 0) ? (
        <div style={{ textAlign: 'center', padding: '4rem', background: 'var(--bg-card)', borderRadius: '24px', border: '1px solid var(--border-default)', maxWidth: '600px', margin: '0 auto' }}>
           <BookOpen size={48} color="var(--text-muted)" style={{ margin: '0 auto 1rem auto' }} />
           <h3 style={{ fontSize: '1.25rem', marginBottom: '0.5rem', color: 'var(--text-main)', fontWeight: 700 }}>No courses available in this category yet.</h3>
           <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>Try selecting a different category or check back later.</p>
        </div>
      ) : (
        <>
          <div className="card-slider-wrapper" style={{ position: 'relative', width: '100%' }}>
            {courses.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => scrollToCard(activeIndex - 1)}
                  disabled={activeIndex <= 0}
                  aria-label="Previous Course"
                  className="card-swap-btn card-swap-btn-left"
                >
                  <ChevronLeft size={22} />
                </button>

                <button
                  type="button"
                  onClick={() => scrollToCard(activeIndex + 1)}
                  disabled={activeIndex >= courses.length - 1}
                  aria-label="Next Course"
                  className="card-swap-btn card-swap-btn-right"
                >
                  <ChevronRight size={22} />
                </button>
              </>
            )}

            <div 
              className="preview-grid mobile-carousel"
              ref={carouselRef}
              onScroll={handleScroll}
              onWheel={handleWheel}
              onMouseDown={onMouseDown}
              onMouseLeave={onMouseLeave}
              onMouseUp={onMouseUp}
              onMouseMove={onMouseMove}
            >
            {courses.map((course, index) => {
              const isLast = index === courses.length - 1;
              const isActive = index === activeIndex;
              const instructorNames = getInstructorNames(course);
              return (
                <div 
                  key={course.id}
                  suppressHydrationWarning
                  ref={isLast ? lastElementRef : null}
                  className={`preview-course-card coverflow-card ${isActive ? 'coverflow-active' : 'coverflow-inactive'}`}
                style={{ 
                  background: 'var(--bg-card)', 
                  border: '1px solid var(--border-default)', 
                  borderRadius: '24px',
                  padding: '24px',
                  display: 'flex',
                  flexDirection: 'column',
                  minHeight: '380px',
                  maxWidth: '350px',
                  width: '100%',
                  cursor: 'default'
                }}
              >
                {/* Top Row: Category & Locked Badge */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                  <div style={{ 
                    background: 'rgba(255, 255, 255, 0.05)', 
                    color: 'var(--text-secondary)', 
                    padding: '4px 12px', 
                    borderRadius: '16px', 
                    fontSize: '0.75rem', 
                    fontWeight: 600,
                    maxWidth: '130px',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis'
                  }}>
                    {course.difficulty || 'General'}
                  </div>
                  
                  <div style={{ 
                    background: 'rgba(239, 68, 68, 0.15)', 
                    color: '#f87171', 
                    padding: '4px 10px', 
                    borderRadius: '16px', 
                    fontSize: '0.75rem', 
                    fontWeight: 700, 
                    display: 'flex', 
                    alignItems: 'center', 
                    gap: '4px',
                    boxShadow: '0 0 10px rgba(239, 68, 68, 0.1)'
                  }}>
                    <Lock size={12} /> LOCKED
                  </div>
                </div>

                {/* Text Content */}
                <h3 style={{ 
                  fontSize: '18px', 
                  fontWeight: 700, 
                  marginBottom: '8px', 
                  color: 'var(--text-primary)', 
                  lineHeight: 1.3,
                  display: '-webkit-box', 
                  WebkitLineClamp: 2, 
                  WebkitBoxOrient: 'vertical', 
                  overflow: 'hidden',
                  overflowWrap: 'break-word'
                }}>
                  {course.title}
                </h3>
                
                <p style={{ 
                  color: 'var(--text-secondary)', 
                  fontSize: '14px', 
                  lineHeight: 1.5,
                  marginBottom: '12px', 
                  flex: 1, 
                  display: '-webkit-box', 
                  WebkitLineClamp: 3, 
                  WebkitBoxOrient: 'vertical', 
                  overflow: 'hidden',
                  overflowWrap: 'break-word'
                }}>
                  {course.description || 'Curated premium course designed to boost your skills and knowledge.'}
                </p>

                {/* Instructor Name(s) */}
                {instructorNames.length > 0 && (
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontSize: '13px',
                    fontWeight: 600,
                    color: '#818cf8',
                    marginBottom: '16px'
                  }}>
                    <User size={14} style={{ flexShrink: 0 }} />
                    <span style={{ 
                      whiteSpace: 'nowrap', 
                      overflow: 'hidden', 
                      textOverflow: 'ellipsis' 
                    }}>
                      {instructorNames.length === 1 ? 'Instructor: ' : 'Instructors: '}
                      <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                        {instructorNames.join(', ')}
                      </span>
                    </span>
                  </div>
                )}

                {/* Modules Metadata & Rating Badge */}
                <div style={{ 
                  display: 'flex', 
                  alignItems: 'center', 
                  justifyContent: 'space-between',
                  marginBottom: '20px', 
                  fontSize: '13px', 
                  color: 'var(--text-muted)',
                  fontWeight: 500
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Layers size={14} color="#818cf8" /> {course.lesson_count || 0} Modules
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', background: 'rgba(245, 158, 11, 0.1)', padding: '2px 8px', borderRadius: '12px', border: '1px solid rgba(245, 158, 11, 0.25)' }}>
                    <Star size={12} style={{ color: '#f59e0b', fill: '#f59e0b' }} />
                    <span style={{ color: '#fbbf24', fontWeight: 800, fontSize: '12px' }}>
                      {course.totalReviews > 0 ? course.averageRating.toFixed(1) : 'New'}
                    </span>
                    <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>
                      ({course.totalReviews || 0})
                    </span>
                  </div>
                </div>

                {/* CTA Buttons: Explore & Login */}
                <div style={{ display: 'flex', gap: '8px', width: '100%', marginTop: 'auto' }}>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setExploringCourseId(course.id);
                    }}
                    className="explore-card-btn"
                    style={{ flex: 1 }}
                  >
                    <Compass size={15} /> Explore
                  </button>
                  <Link href="/login" style={{ flex: 1, textDecoration: 'none' }}>
                    <div className="preview-course-btn" style={{ 
                      width: '100%', 
                      height: '44px',
                      display: 'flex', 
                      alignItems: 'center', 
                      justifyContent: 'center', 
                      gap: '6px', 
                      borderRadius: '24px', 
                      border: '1px solid rgba(99, 102, 241, 0.4)',
                      background: 'rgba(99, 102, 241, 0.06)',
                      color: 'var(--text-primary)',
                      fontSize: '13.5px',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}>
                      <Lock size={14} style={{ opacity: 0.8 }} /> Login
                    </div>
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      </div>
        
        {courses.length > 0 && (
          <div className="carousel-pagination">
            {courses.map((_, i) => (
              <div 
                key={i} 
                className={`carousel-dot ${i === activeIndex ? 'active' : ''}`}
                onClick={() => scrollToCard(i)}
              />
            ))}
          </div>
        )}
      </>
      )}

      {/* Explore Course Sheet Drawer */}
      <ExploreCourseSheet 
        courseId={exploringCourseId} 
        onClose={() => setExploringCourseId(null)} 
      />
    </>
  );
}
