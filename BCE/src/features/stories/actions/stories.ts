'use server';

import { createClient, createAdminClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';
import type { Story, StoryItem, StoryPrivacyLevel, StoryMediaType } from '@/types/database';

// ─── Constants ──────────────────────────────────────────────────────────────
const STORY_BUCKET = 'story_media';
const MAX_VIDEO_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB via direct signed upload
const MAX_IMAGE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB before/after compression
const ALLOWED_MIME_TYPES = [
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'video/mp4', 'video/webm', 'video/quicktime',
];

import { uploadSingleFileWithFallback } from '@/lib/storage-service';

async function ensureStoryBucket(adminSb: Awaited<ReturnType<typeof createAdminClient>>) {
  try {
    const { error } = await adminSb.storage.getBucket(STORY_BUCKET);
    if (error) {
      await adminSb.storage.createBucket(STORY_BUCKET, {
        public: true,
        fileSizeLimit: MAX_VIDEO_SIZE_BYTES,
      });
    }
  } catch {
    // Ignore non-fatal bucket metadata lookup failures
  }
}

/**
 * Generates a short-lived signed upload URL directly to Supabase Storage so bulky
 * videos and images upload directly from the browser without hitting Next.js 5MB
 * Server Action limits or buffering large files in serverless memory.
 */
export async function createStorySignedUploadUrl(params: {
  filename: string;
  mimeType: string;
  fileSize: number;
}): Promise<{
  path: string;
  token: string;
  publicUrl: string;
  mediaType: StoryMediaType;
}> {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData?.user) throw new Error('Not authenticated');

  const { filename, mimeType, fileSize } = params;
  if (!ALLOWED_MIME_TYPES.includes(mimeType)) {
    throw new Error(`File type "${mimeType}" is not allowed.`);
  }

  const isVideo = mimeType.startsWith('video/');
  const maxBytes = isVideo ? MAX_VIDEO_SIZE_BYTES : MAX_IMAGE_SIZE_BYTES;
  if (!fileSize || fileSize > maxBytes) {
    const limitMb = Math.round(maxBytes / (1024 * 1024));
    throw new Error(`File is too large. Maximum for ${isVideo ? 'videos' : 'images'} is ${limitMb}MB.`);
  }

  const adminSb = await createAdminClient();
  await ensureStoryBucket(adminSb);

  const rawExt = filename.split('.').pop()?.toLowerCase() || (isVideo ? 'mp4' : 'webp');
  const safeExt = rawExt.replace(/[^a-z0-9]/g, '') || 'bin';
  const filePath = `${userData.user.id}/${crypto.randomUUID()}-${Date.now()}.${safeExt}`;

  const { data, error } = await adminSb.storage
    .from(STORY_BUCKET)
    .createSignedUploadUrl(filePath);

  if (error || !data?.token) {
    throw new Error(error?.message || 'Failed to prepare direct upload.');
  }

  const {
    data: { publicUrl },
  } = adminSb.storage.from(STORY_BUCKET).getPublicUrl(filePath);

  return {
    path: filePath,
    token: data.token,
    publicUrl,
    mediaType: isVideo ? 'video' : 'image',
  };
}

// ─── Server-Side Upload Action ───────────────────────────────────────────────
/**
 * Receives a raw File object from the client, validates it, then uploads it
 * server-side using the centralized storage abstraction service.
 */
export async function uploadStoryMedia(formData: FormData): Promise<{ url: string; mediaType: StoryMediaType }> {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData?.user) throw new Error('Not authenticated');

  const file = formData.get('file') as File | null;
  if (!file || file.size === 0) throw new Error('No file provided');

  // Validate type
  if (!ALLOWED_MIME_TYPES.includes(file.type)) {
    throw new Error(`File type "${file.type}" is not allowed. Allowed: ${ALLOWED_MIME_TYPES.join(', ')}`);
  }

  // Validate size
  const maxSizeBytes = file.type.startsWith('video/')
    ? 10 * 1024 * 1024 // 10 MB for videos
    : 20 * 1024 * 1024; // 20 MB for images
  if (file.size > maxSizeBytes) {
    const limitMb = file.type.startsWith('video/') ? 10 : 20;
    throw new Error(`File is too large (${(file.size / 1024 / 1024).toFixed(1)}MB). Maximum is ${limitMb}MB.`);
  }

  const userId = userData.user.id;
  const mediaType: StoryMediaType = file.type.startsWith('video/') ? 'video' : 'image';

  const ext = file.name.split('.').pop()?.toLowerCase() || 'bin';
  const uniqueName = `${crypto.randomUUID()}-${Date.now()}.${ext}`;

  const uploadResult = await uploadSingleFileWithFallback({
    file,
    filename: uniqueName,
    mimeType: file.type,
    bucketName: STORY_BUCKET,
    pathPrefix: userId,
    category: 'Activity History',
    userId,
    supabaseClient: supabase,
  });

  if (!uploadResult.success || !uploadResult.url) {
    throw new Error(uploadResult.error || 'Failed to upload story media.');
  }

  return { url: uploadResult.url, mediaType };
}

/**
 * Ensures a user has an active 24h story container, creating one if it doesn't exist or is expired.
 */
async function getOrCreateActiveStoryContainer(supabase: any, userId: string, visibility: StoryPrivacyLevel = 'everyone') {
  // First, check if there's an active one (not expired, not deleted)
  const { data: existingStory } = await supabase
    .from('stories')
    .select('id')
    .eq('user_id', userId)
    .is('deleted_at', null)
    .gt('expires_at', new Date().toISOString())
    .single();

  if (existingStory) {
    // Optionally update visibility if requested differently (optional implementation)
    return existingStory.id;
  }

  // Create new active story container
  // Because of unique(user_id) constraint from older versions, we must ensure old ones are marked deleted
  await supabase
    .from('stories')
    .update({ deleted_at: new Date().toISOString() })
    .eq('user_id', userId)
    .is('deleted_at', null);

  const { data: newStory, error } = await supabase
    .from('stories')
    .insert({
      user_id: userId,
      visibility,
      expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
    })
    .select('id')
    .single();

  if (error) throw error;
  return newStory.id;
}

export async function createStoryItem(params: {
  mediaUrl: string | null;
  thumbnailUrl: string | null;
  mediaType: StoryMediaType;
  caption: string | null;
  duration?: number;
  visibility?: StoryPrivacyLevel;
}) {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData?.user) throw new Error('Not authenticated');

  const storyId = await getOrCreateActiveStoryContainer(supabase, userData.user.id, params.visibility || 'everyone');

  const { data, error } = await supabase
    .from('story_items')
    .insert({
      story_id: storyId,
      media_url: params.mediaUrl,
      thumbnail_url: params.thumbnailUrl,
      media_type: params.mediaType,
      caption: params.caption,
      duration: params.duration || 5, // Default 5 seconds for images
      expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
    })
    .select('*')
    .single();

  if (error) throw error;
  return data;
}

export async function fetchStoryFeed() {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  const currentUserId = userData?.user?.id;

  // Expired stories are excluded via .gt('expires_at', ...) below and cleaned up by /api/cron/cleanup-stories
  const { data: rawStories, error } = await supabase
    .from('stories')
    .select(`
      *,
      profile:public_profiles(id, name, avatar_url),
      items:story_items(
        *,
        views:story_views(viewer_id),
        reactions:story_reactions(id, emoji, user_id, profile:public_profiles(id, name, avatar_url))
      )
    `)
    .is('deleted_at', null)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false });

  if (error) {
    console.error("fetchStoryFeed error:", error);
    return { myStory: null, activeStories: [] };
  }

  const stories = (rawStories || []) as unknown as Story[];
  
  // Also filter items to only active ones internally
  for (const story of stories) {
    if (story.items) {
      story.items = story.items
        .filter(item => !item.deleted_at && new Date(item.expires_at).getTime() > Date.now())
        .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    }
  }

  // Filter out stories with 0 active items
  const validStories = stories.filter(s => s.items && s.items.length > 0);

  const myStoryNode = validStories.find(s => s.user_id === currentUserId) || null;
  
  // Sort others: Not viewed first, then viewed
  // A story is viewed if ALL items are viewed by me
  const othersStories = validStories.filter(s => s.user_id !== currentUserId);

  othersStories.sort((a, b) => {
    // If current user is not logged in, just sort by updated_at
    if (!currentUserId) return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();

    const aAllViewed = a.items?.every(item => item.views?.some(v => v.viewer_id === currentUserId));
    const bAllViewed = b.items?.every(item => item.views?.some(v => v.viewer_id === currentUserId));
    
    if (aAllViewed === bAllViewed) {
      return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
    }
    
    return aAllViewed ? 1 : -1;
  });

  return { 
    myStory: myStoryNode, 
    activeStories: othersStories 
  };
}

export async function deleteStory(storyId: string) {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData?.user) throw new Error('Not authenticated');

  const adminSb = await createAdminClient();

  // Verify ownership or privileged role
  const { data: story } = await adminSb
    .from('stories')
    .select('id, user_id')
    .eq('id', storyId)
    .single();

  if (!story) return true;

  const { data: profile } = await adminSb
    .from('profiles')
    .select('role')
    .eq('id', userData.user.id)
    .single();

  const isPrivileged = profile && ['admin', 'super_admin', 'instructor', 'developer'].includes(profile.role);
  if (story.user_id !== userData.user.id && !isPrivileged) {
    throw new Error('Forbidden: you do not own this story');
  }

  // Delete all items under this story container first
  const { data: items } = await adminSb
    .from('story_items')
    .select('id')
    .eq('story_id', storyId);

  if (items && items.length > 0) {
    for (const item of items) {
      try {
        await deleteStoryItem(item.id);
      } catch (e) {
        console.warn(`Failed to delete item ${item.id} during story container delete:`, e);
      }
    }
  }

  const { error } = await adminSb
    .from('stories')
    .delete()
    .eq('id', storyId);

  if (error) {
    await adminSb
      .from('stories')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', storyId);
  }

  revalidatePath('/dashboard');
  revalidatePath('/leaderboard');
  revalidatePath('/');
  return true;
}

export async function deleteStoryItem(itemId: string) {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData?.user) throw new Error('Not authenticated');

  const adminSb = await createAdminClient();

  // Explicitly verify that this item belongs to the current user via story ownership or privileged role
  const { data: item } = await adminSb
    .from('story_items')
    .select('id, media_url, story_id, story:stories(user_id)')
    .eq('id', itemId)
    .single();

  if (!item) throw new Error('Story item not found');

  const ownerId = (item.story as any)?.user_id;

  const { data: profile } = await adminSb
    .from('profiles')
    .select('role')
    .eq('id', userData.user.id)
    .single();

  const isPrivileged = profile && ['admin', 'super_admin', 'instructor', 'developer'].includes(profile.role);
  if (ownerId !== userData.user.id && !isPrivileged) {
    throw new Error('Forbidden: you do not own this item');
  }

  // 1. Delete dependent child records with admin client to bypass foreign key and RLS blocks
  await adminSb.from('story_views').delete().eq('story_item_id', itemId);
  await adminSb.from('story_reactions').delete().eq('story_item_id', itemId);
  await adminSb.from('story_replies').delete().eq('story_item_id', itemId);

  // 2. Remove media file from Supabase storage if present
  if (item.media_url) {
    try {
      const match = item.media_url.match(/\/storage\/v1\/object\/public\/story_media\/(.+)$/);
      if (match && match[1]) {
        await adminSb.storage.from(STORY_BUCKET).remove([decodeURIComponent(match[1])]);
      }
    } catch (e) {
      console.warn('Notice cleaning up storage during story delete:', e);
    }
  }

  // 3. Delete story item row directly with admin client
  const { error } = await adminSb
    .from('story_items')
    .delete()
    .eq('id', itemId);

  if (error) {
    // Fallback: soft delete
    const { error: updateErr } = await adminSb
      .from('story_items')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', itemId);

    if (updateErr) throw error;
  }

  // 4. If story container has no items left, clean it up
  if (item.story_id) {
    const { count } = await adminSb
      .from('story_items')
      .select('id', { count: 'exact', head: true })
      .eq('story_id', item.story_id)
      .is('deleted_at', null);

    if (!count || count === 0) {
      await adminSb.from('stories').delete().eq('id', item.story_id);
    }
  }
  
  // Revalidate to ensure UI refreshes immediately
  revalidatePath('/dashboard');
  revalidatePath('/leaderboard');
  revalidatePath('/');
  return true;
}

export async function registerView(storyItemId: string) {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData?.user) return; // Silent return for unauthenticated views

  // Avoid violating unique constraints if already viewed, ignoring error
  await supabase
    .from('story_views')
    .insert({
      story_item_id: storyItemId,
      viewer_id: userData.user.id
    })
    .select('id')
    .single();
    
  return true;
}

export async function toggleReaction(storyItemId: string, emoji: string) {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData?.user) throw new Error('Not authenticated');

  // Look for existing reaction by this user on this item
  const { data: existing } = await supabase
    .from('story_reactions')
    .select('id, emoji')
    .eq('story_item_id', storyItemId)
    .eq('user_id', userData.user.id)
    .single();

  if (existing) {
    if (existing.emoji === emoji) {
       // Toggle OFF
       await supabase.from('story_reactions').delete().eq('id', existing.id);
       return false;
    } else {
       // Update to new emoji
       await supabase.from('story_reactions').update({ emoji }).eq('id', existing.id);
       return true;
    }
  }

  // Insert new
  await supabase.from('story_reactions').insert({
    story_item_id: storyItemId,
    user_id: userData.user.id,
    emoji
  });

  return true;
}

export async function addStoryReply(storyItemId: string, message: string) {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData?.user) throw new Error('Not authenticated');
  if (!message.trim()) throw new Error('Message cannot be empty');

  const { data, error } = await supabase
    .from('story_replies')
    .insert({
      story_item_id: storyItemId,
      sender_id: userData.user.id,
      message: message.trim(),
    })
    .select('*')
    .single();

  if (error) throw error;

  // Attempt to find the story owner to send a chat message
  try {
    const { data: itemData } = await supabase
      .from('story_items')
      .select('id, media_url, story:stories(user_id)')
      .eq('id', storyItemId)
      .single();

    const ownerId = (itemData?.story as any)?.user_id;
    if (ownerId && ownerId !== userData.user.id) {
      // Get or create direct chat
      const { data: convId } = await supabase.rpc('get_or_create_direct_chat', { peer_id: ownerId });
      
      if (convId) {
        await supabase.from('chat_messages').insert({
          conversation_id: convId,
          sender_id: userData.user.id,
          content: `Replied to your status: "${message.trim()}"`,
          attachment_type: itemData?.media_url ? 'image' : 'text',
          attachment_link: itemData?.media_url || null
        });
        revalidatePath('/dashboard/chat');
      }
    }
  } catch (chatError) {
    console.error('Failed to send status reply to chat:', chatError);
  }

  return data;
}

export async function fetchStoryViews(storyItemId: string) {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData?.user) throw new Error('Not authenticated');

  const { data, error } = await supabase
    .from('story_views')
    .select(`
      viewer_id,
      viewed_at,
      profile:public_profiles!story_views_viewer_id_fkey(id, name, avatar_url)
    `)
    .eq('story_item_id', storyItemId)
    .order('viewed_at', { ascending: false });

  if (error) throw error;
  return data || [];
}

export async function fetchStoryReplies(storyItemId: string) {
  const supabase = await createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData?.user) throw new Error('Not authenticated');

  const { data, error } = await supabase
    .from('story_replies')
    .select(`
      id,
      message,
      created_at,
      sender_id,
      profile:public_profiles!story_replies_sender_id_fkey(id, name, avatar_url)
    `)
    .eq('story_item_id', storyItemId)
    .order('created_at', { ascending: true });

  if (error) throw error;
  return data || [];
}

/**
 * Scheduled cleanup routine: finds expired stories/items, deletes their storage assets,
 * and clears database records to maintain compliance with data-retention requirements.
 */
export async function cleanupExpiredStories() {
  try {
    const adminClient = await createAdminClient();
    const nowIso = new Date().toISOString();

    // 1. Fetch expired story items to find their media paths
    const { data: expiredItems, error: fetchError } = await adminClient
      .from('story_items')
      .select('id, media_url')
      .lt('expires_at', nowIso);

    if (fetchError) {
      console.error('Error fetching expired story items:', fetchError);
      return { success: false, error: fetchError.message };
    }

    if (expiredItems && expiredItems.length > 0) {
      const pathsToDelete: string[] = [];
      const itemIdsToDelete: string[] = [];

      for (const item of expiredItems) {
        itemIdsToDelete.push(item.id);
        if (item.media_url) {
          // Parse storage path from public URL
          // publicUrl pattern: http://.../storage/v1/object/public/story_media/{user_id}/{filename}
          const match = item.media_url.match(/\/storage\/v1\/object\/public\/story_media\/(.+)$/);
          if (match && match[1]) {
            pathsToDelete.push(decodeURIComponent(match[1]));
          }
        }
      }

      // 2. Remove files from Supabase Storage
      if (pathsToDelete.length > 0) {
        const { error: removeError } = await adminClient.storage
          .from('story_media')
          .remove(pathsToDelete);
        if (removeError) {
          console.error('Failed to remove media files from Supabase Storage:', removeError.message);
        } else {
          console.log(`Successfully purged ${pathsToDelete.length} files from story_media storage.`);
        }
      }

      // 3. Delete database story items
      const { error: deleteItemsError } = await adminClient
        .from('story_items')
        .delete()
        .in('id', itemIdsToDelete);
      if (deleteItemsError) {
        console.error('Error deleting expired story items from database:', deleteItemsError.message);
      }
    }

    // 4. Delete expired parent story containers
    const { error: deleteStoriesError } = await adminClient
      .from('stories')
      .delete()
      .lt('expires_at', nowIso);
    if (deleteStoriesError) {
      console.error('Error deleting expired stories from database:', deleteStoriesError.message);
    }

    return { success: true };
  } catch (err: any) {
    console.error('Stories cleanup job failed:', err);
    return { success: false, error: err.message };
  }
}

