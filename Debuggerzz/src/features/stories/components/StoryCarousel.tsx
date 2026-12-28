'use client';

import React, { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import { Plus, User, Play } from 'lucide-react';
import { fetchStoryFeed } from '@/features/stories/actions/stories';
import { createClient } from '@/lib/supabase/client';
import type { Story, StoryItem } from '@/types/database';
import './StoryCarousel.css';

const StoryComposerSheet = dynamic(() => import('./StoryComposerSheet'), { ssr: false });
const StoryViewerCanvas = dynamic(() => import('./StoryViewerCanvas'), { ssr: false });

interface StoryFeedData {
  myStory: Story | null;
  activeStories: Story[];
}

export default function StoryCarousel({ currentUserId, currentUserAvatar }: { currentUserId?: string, currentUserAvatar?: string }) {
  const [feed, setFeed] = useState<StoryFeedData>({ myStory: null, activeStories: [] });
  const [loading, setLoading] = useState(true);
  const [userAvatar, setUserAvatar] = useState<string | null>(currentUserAvatar || null);
  const [brokenUrls, setBrokenUrls] = useState<Record<string, boolean>>({});

  const markUrlBroken = (url?: string | null) => {
    if (!url) return;
    setBrokenUrls((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  };
  
  // Internal State
  const [composeOpen, setComposeOpen] = useState(false);
  const [viewerActive, setViewerActive] = useState(false);
  const [viewerStartIndex, setViewerStartIndex] = useState(0);

  const playableStories = feed.myStory ? [feed.myStory, ...feed.activeStories] : feed.activeStories;

  const loadFeed = async () => {
    try {
      const data = await fetchStoryFeed();
      setFeed(data);
    } catch(e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFeed();
    
    const fetchUserAvatar = async () => {
      try {
        const supabase = createClient();
        const { data: userData } = await supabase.auth.getUser();
        if (userData?.user) {
          const { data: profile } = await supabase
            .from('profiles')
            .select('avatar_url, name')
            .eq('id', userData.user.id)
            .single();

          const avatar = profile?.avatar_url || userData.user.user_metadata?.avatar_url;
          if (avatar) {
            setUserAvatar(avatar);
          } else if (profile?.name) {
            setUserAvatar(`https://ui-avatars.com/api/?name=${encodeURIComponent(profile.name)}&background=0D8ABC&color=fff`);
          }
        }
      } catch (e) {
        console.error('Failed to fetch avatar:', e);
      }
    };

    fetchUserAvatar();
    
    const handleRefresh = () => setTimeout(loadFeed, 300);
    window.addEventListener('story-added', handleRefresh);
    window.addEventListener('story-deleted', handleRefresh);
    return () => {
      window.removeEventListener('story-added', handleRefresh);
      window.removeEventListener('story-deleted', handleRefresh);
    };
  }, [currentUserAvatar]);
  
  if (loading) {
     return (
       <div className="w-full flex gap-3 overflow-x-hidden px-4 mb-6">
         {[1,2,3,4].map(idx => (
           <div key={idx} className="w-[105px] h-[155px] bg-slate-200 dark:bg-slate-800 rounded-2xl animate-pulse flex-shrink-0" />
         ))}
       </div>
     );
  }

  const hasMyStory = !!feed.myStory && (feed.myStory.items?.length || 0) > 0;
  
  // Ring Computation Logic
  const getRingColor = (story: Story) => {
     if (!story || !story.items) return 'border-transparent';
     if (story.user_id === currentUserId) return 'border-[#25D366]'; // Own story is green
     
     // Is it Unread or completely Read?
     // Unread if ANY item lacks currentUserId in its views
     const isViewedcompletely = story.items.every(item => 
       item.views?.some(v => v.viewer_id === currentUserId)
     );
     
     if (isViewedcompletely) return 'border-slate-400 dark:border-slate-600'; // Gray ring
     return 'border-[#25D366]'; // Gradient/Green for unread currently
  };

  const getRingColorHex = (story: Story) => {
     if (!story || !story.items) return 'transparent';
     if (story.user_id === currentUserId) return '#25D366';
     
     const isViewed = story.items.every(item => 
       item.views?.some(v => v.viewer_id === currentUserId)
     );
     return isViewed ? 'rgba(255, 255, 255, 0.25)' : '#25D366';
  };

  return (
    <>
      <div className="relative mb-6 w-full">
        <h3 className="text-[16px] font-medium text-slate-700 dark:text-slate-200 mb-2 px-1">Progress</h3>
        
        <div className="story-carousel-container w-full overflow-x-auto no-scrollbar flex items-center gap-3 py-1 relative z-10 pl-1 pb-4 border-b border-slate-200 dark:border-slate-800" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', overflowX: 'auto', scrollSnapType: 'x mandatory' }}>
          
          {/* My Progress */}
          <div 
            className={`relative w-[105px] h-[155px] rounded-2xl overflow-hidden flex-shrink-0 cursor-pointer group shadow-sm bg-slate-800 transition-all ${hasMyStory ? 'ring-2 ring-offset-2 ring-offset-white dark:ring-offset-slate-900 ring-[#25D366]' : 'border border-slate-200 dark:border-slate-700'}`}
            style={{ position: 'relative', width: '105px', height: '155px', borderRadius: '1rem', overflow: 'hidden', flexShrink: 0 }}
            onClick={() => {
              if (hasMyStory) {
                const myIndex = playableStories.findIndex(s => s.user_id === currentUserId);
                setViewerStartIndex(myIndex);
                setViewerActive(true);
              } else {
                setComposeOpen(true);
              }
            }}
          >
             {/* Thumbnail background logic without mounting heavy video elements in carousel */}
             {(() => {
               const myAvatarRaw = userAvatar || feed.myStory?.profile?.avatar_url || currentUserAvatar;
               const myAvatar = myAvatarRaw && !brokenUrls[myAvatarRaw] ? myAvatarRaw : null;
               const myFirstItem = hasMyStory ? feed.myStory?.items?.[0] : undefined;
               const myStoryThumb =
                 myFirstItem?.media_type === 'image'
                   ? myFirstItem.media_url
                   : myFirstItem?.media_type === 'video'
                   ? myFirstItem.thumbnail_url
                   : null;
               const validStoryThumb = myStoryThumb && !brokenUrls[myStoryThumb] ? myStoryThumb : null;

               return (
                 <>
                   {validStoryThumb ? (
                      <Image
                        src={validStoryThumb}
                        alt="My Progress"
                        fill
                        sizes="105px"
                        className="object-cover opacity-80"
                        style={{ objectFit: 'cover', opacity: 0.8 }}
                        decoding="async"
                        onError={() => markUrlBroken(validStoryThumb)}
                        unoptimized
                      />
                   ) : myAvatar ? (
                      <Image
                        src={myAvatar}
                        alt="My Avatar"
                        fill
                        sizes="105px"
                        className="object-cover opacity-60 backdrop-blur-sm grayscale-[30%]"
                        style={{ objectFit: 'cover', opacity: 0.6, filter: 'blur(4px) grayscale(30%)' }}
                        decoding="async"
                        onError={() => markUrlBroken(myAvatar)}
                        unoptimized
                      />
                   ) : null}
                   {myFirstItem?.media_type === 'video' && (
                     <div
                       style={{
                         position: 'absolute',
                         top: '0.5rem',
                         right: '0.5rem',
                         width: '22px',
                         height: '22px',
                         borderRadius: '50%',
                         background: 'rgba(0,0,0,0.65)',
                         display: 'flex',
                         alignItems: 'center',
                         justifyContent: 'center',
                         zIndex: 15,
                         border: '1px solid rgba(255,255,255,0.25)',
                       }}
                     >
                       <Play size={11} className="text-white fill-white" style={{ marginLeft: '1px' }} />
                     </div>
                   )}
                   <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent z-0" style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to top, rgba(0,0,0,0.8), transparent)', zIndex: 0 }}></div>

                    {/* Avatar Area */}
                    <div className="absolute top-2 left-2 z-10" style={{ position: 'absolute', top: '0.5rem', left: '0.5rem', zIndex: 10 }}>
                      <div 
                        className="w-10 h-10" 
                        style={{ 
                          width: '2.5rem', 
                          height: '2.5rem', 
                          borderRadius: '50%', 
                          position: 'relative', 
                          display: 'flex', 
                          alignItems: 'center', 
                          justifyContent: 'center', 
                          padding: '2px', 
                          background: 'var(--bg-elevated)',
                          border: hasMyStory ? '2px solid #25D366' : '2px solid rgba(255,255,255,0.4)',
                          boxShadow: '0 2px 8px rgba(0,0,0,0.35)'
                        }}
                      >
                        <div style={{ width: '100%', height: '100%', borderRadius: '50%', overflow: 'hidden', position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-card)' }}>
                          {myAvatar ? (
                             <Image
                               src={myAvatar}
                               alt="My Avatar"
                               fill
                               sizes="40px"
                               style={{ objectFit: 'cover', borderRadius: '50%' }}
                               decoding="async"
                               onError={() => markUrlBroken(myAvatar)}
                               unoptimized
                             />
                          ) : (
                             <User size={20} className="text-slate-500" />
                          )}
                        </div>
                        {!hasMyStory && (
                          <div 
                            className="absolute bottom-0 right-0 w-3.5 h-3.5 bg-[#25D366] rounded-full border-2 border-white dark:border-slate-800 flex items-center justify-center translate-x-0.5 translate-y-0.5 z-20"
                            style={{ position: 'absolute', bottom: 0, right: 0, width: '14px', height: '14px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '2px solid var(--bg-elevated)', background: '#25D366', zIndex: 20 }}
                            onClick={(e) => { e.stopPropagation(); setComposeOpen(true); }}
                          >
                            <Plus size={10} className="text-white stroke-[3px]" />
                          </div>
                        )}
                      </div>
                    </div>
                 </>
               );
             })()}

             <span className="absolute bottom-2 left-2 text-[13px] font-medium text-white drop-shadow-md z-30" style={{ position: 'absolute', bottom: '0.5rem', left: '0.5rem', fontSize: '13px', fontWeight: 500, color: 'white', zIndex: 30, textShadow: '0 1px 2px rgba(0,0,0,0.8)' }}>My progress</span>
          </div>

          {/* Active Stories */}
          {feed.activeStories.map((story) => {
            const firstItem = story.items?.[0];
            const globalIndex = playableStories.findIndex(s => s.id === story.id);

            return (
              <div 
                key={story.id} 
                className="relative w-[105px] h-[155px] rounded-2xl bg-slate-800 overflow-hidden flex-shrink-0 cursor-pointer group shadow-sm transition-transform hover:scale-[1.02]"
                style={{ position: 'relative', width: '105px', height: '155px', borderRadius: '1rem', overflow: 'hidden', flexShrink: 0 }}
                onClick={() => {
                  setViewerStartIndex(globalIndex);
                  setViewerActive(true);
                }}
              >
                {/* Background Media: never pre-load <video> decoders inside the horizontal strip */}
                {(() => {
                  const previewUrl =
                    firstItem?.media_type === 'image'
                      ? firstItem.media_url
                      : firstItem?.media_type === 'video'
                      ? firstItem.thumbnail_url
                      : null;
                  const validPreview = previewUrl && !brokenUrls[previewUrl] ? previewUrl : null;
                  const validStoryAvatar =
                    story.profile?.avatar_url && !brokenUrls[story.profile.avatar_url]
                      ? story.profile.avatar_url
                      : null;

                  return validPreview ? (
                    <Image
                      src={validPreview}
                      alt="Progress"
                      fill
                      sizes="105px"
                      className="object-cover"
                      decoding="async"
                      onError={() => markUrlBroken(validPreview)}
                      unoptimized
                    />
                  ) : validStoryAvatar ? (
                    <Image
                      src={validStoryAvatar}
                      alt="Avatar Fallback"
                      fill
                      sizes="105px"
                      className="object-cover opacity-40 blur-sm grayscale-[50%]"
                      decoding="async"
                      onError={() => markUrlBroken(validStoryAvatar)}
                      unoptimized
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-slate-700 to-slate-900" />
                  );
                })()}
                {firstItem?.media_type === 'video' && (
                  <div
                    style={{
                      position: 'absolute',
                      top: '0.5rem',
                      right: '0.5rem',
                      width: '22px',
                      height: '22px',
                      borderRadius: '50%',
                      background: 'rgba(0,0,0,0.65)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      zIndex: 15,
                      border: '1px solid rgba(255,255,255,0.25)',
                    }}
                  >
                    <Play size={11} className="text-white fill-white" style={{ marginLeft: '1px' }} />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-transparent to-transparent z-0"></div>
                
                 {/* Avatar */}
                 <div className="absolute top-2 left-2 z-10" style={{ position: 'absolute', top: '0.5rem', left: '0.5rem', zIndex: 10 }}>
                   <div 
                     style={{ 
                       width: '2.5rem', 
                       height: '2.5rem', 
                       borderRadius: '50%', 
                       padding: '2px', 
                       background: 'var(--bg-elevated)',
                       border: `2px solid ${getRingColorHex(story)}`,
                       display: 'flex',
                       alignItems: 'center',
                       justifyContent: 'center',
                       position: 'relative',
                       boxShadow: '0 2px 8px rgba(0,0,0,0.35)'
                     }}
                   >
                     <div style={{ width: '100%', height: '100%', borderRadius: '50%', overflow: 'hidden', position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-card)' }}>
                       {story.profile?.avatar_url && !brokenUrls[story.profile.avatar_url] ? (
                         <Image
                           src={story.profile.avatar_url}
                           alt="avatar"
                           fill
                           sizes="40px"
                           style={{ objectFit: 'cover', borderRadius: '50%' }}
                           decoding="async"
                           onError={() => markUrlBroken(story.profile?.avatar_url)}
                           unoptimized
                         />
                       ) : (
                         <User size={20} className="text-slate-500" />
                       )}
                     </div>
                   </div>
                 </div>
                
                <span className="absolute bottom-2 left-2 text-[13px] font-medium text-white drop-shadow-md z-30 truncate w-[85%]" style={{ position: 'absolute', bottom: '0.5rem', left: '0.5rem', fontSize: '13px', fontWeight: 500, color: 'white', zIndex: 30, textShadow: '0 1px 2px rgba(0,0,0,0.8)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', width: '85%' }}>
                  {story.profile?.name || 'User'}
                </span>
              </div>
            );
          })}
          
        </div>
      </div>

      {/* Overlays */}
      {composeOpen && (
        <StoryComposerSheet
          isOpen={composeOpen}
          onClose={() => setComposeOpen(false)}
          onStoryAdded={() => window.dispatchEvent(new Event('story-added'))}
        />
      )}
      
      {viewerActive && playableStories.length > 0 && (
        <StoryViewerCanvas 
          stories={playableStories} 
          initialStoryIndex={viewerStartIndex} 
          currentUserId={currentUserId}
          onClose={() => setViewerActive(false)}
          onOpenCompose={() => {
            setViewerActive(false);
            setComposeOpen(true);
          }}
          onRefreshFeed={loadFeed}
        />
      )}
    </>
  );
}
