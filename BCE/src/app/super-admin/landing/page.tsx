'use client';

import { FormEvent, useEffect, useState } from 'react';
import { CheckCircle2, ChevronLeft, Eye, Image as ImageIcon, Loader2, Plus, Save, Trash2, X } from 'lucide-react';
import './landing-cms.css';
import './upload-fields.css';
import { sanitizeClubPhotoUrl } from '@/lib/club-utils';
import { createClient } from '@/lib/supabase/client';

type Item = Record<string, any>;
const blank = { title: '', description: '', image_url: '', sort_order: 0, is_active: true, icon: 'Star' };
const fieldLabel = (key: string) => key.replace('hero_', '').replaceAll('_', ' ').replace(/\b\w/g, char => char.toUpperCase());

function ImageField({ name, initialUrl, required, onPreview }: { name: string; initialUrl?: string; required?: boolean; onPreview: (url: string) => void }) {
  const [url, setUrl] = useState(initialUrl || '');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setUrl(initialUrl || '');
  }, [initialUrl]);

  const upload = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) { setError('Please choose an image file.'); return; }
    if (file.size > 2 * 1024 * 1024) { setError('Keep uploads under 2 MB, or paste a lightweight WebP/SVG URL above.'); return; }
    setUploading(true); setError('');
    const extension = file.name.split('.').pop()?.toLowerCase() || 'webp';
    const path = `landing/${crypto.randomUUID()}.${extension}`;
    const supabase = createClient();
    const { data, error: uploadError } = await supabase.storage.from('branding').upload(path, file, { upsert: false, contentType: file.type });
    if (uploadError || !data) { setError(uploadError?.message || 'Upload failed.'); setUploading(false); return; }
    const { data: publicData } = supabase.storage.from('branding').getPublicUrl(data.path);
    setUrl(publicData.publicUrl); setUploading(false);
  };

  return (
    <div className="cms-upload-field">
      <div className="cms-url-row">
        <input
          type="text"
          inputMode="url"
          name={name}
          value={url}
          onChange={event => { setUrl(event.target.value); setError(''); }}
          required={required}
          placeholder="Paste image URL (https://... or /images/...)"
          aria-label="Image URL"
        />
        {url && (
          <button type="button" className="cms-clear-url-btn" onClick={() => setUrl('')} title="Clear URL" aria-label="Clear image URL">
            <X size={14} />
          </button>
        )}
      </div>
      <div className="cms-upload-actions">
        <label className="cms-upload-control">
          <input type="file" accept="image/webp,image/svg+xml,image/jpeg,image/png,image/gif" onChange={event => upload(event.target.files?.[0])} />
          {uploading ? <><Loader2 size={14} className="cms-spin" />Uploading…</> : <><ImageIcon size={14} />Upload (&lt;2MB)</>}
        </label>
        {url && (() => {
          const previewSrc = sanitizeClubPhotoUrl(url, 1200) || url;
          return (
            <button type="button" className="cms-uploaded-preview" onClick={() => onPreview(previewSrc)}>
              <img src={previewSrc} alt="Selected image" />
              <span>Preview</span>
            </button>
          );
        })()}
      </div>
      {error && <small className="cms-upload-error">{error}</small>}
    </div>
  );
}

export default function LandingCmsPage() {
  const [data, setData] = useState<any>({ cards: [], features: [], content: {}, branding: {} });
  const [saving, setSaving] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [adding, setAdding] = useState<'card' | 'feature' | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  const load = async () => { const response = await fetch('/api/super-admin/landing'); const result = await response.json(); if (response.ok) setData(result); else setFeedback({ type: 'error', text: result.error || 'Could not load CMS content.' }); };
  useEffect(() => { load(); }, []);
  const save = async (kind: string, value: Item) => { setSaving(`${kind}:${value.id || 'new'}`); setFeedback(null); const response = await fetch('/api/super-admin/landing', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, ...value }) }); const result = await response.json(); setSaving(null); if (!response.ok || result.error) setFeedback({ type: 'error', text: result.error || 'Could not save changes.' }); else { setFeedback({ type: 'success', text: 'Saved successfully. The public landing page has been refreshed.' }); setAdding(null); load(); } };
  const remove = async (kind: string, id: string) => { if (!confirm('Delete this item? This cannot be undone.')) return; setSaving(`${kind}:${id}`); const response = await fetch('/api/super-admin/landing', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, id }) }); setSaving(null); if (!response.ok) setFeedback({ type: 'error', text: 'Could not delete this item.' }); else { setFeedback({ type: 'success', text: 'Item deleted.' }); load(); } };
  const submit = (kind: string, item: Item) => (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const values = Object.fromEntries(new FormData(event.currentTarget)); save(kind, { ...item, ...values, is_active: (values.is_active === 'on') }); };
  const imagePreview = (src?: string, label = 'Image preview') => {
    const resolved = sanitizeClubPhotoUrl(src, 1200) || src;
    return resolved ? <button className="cms-image-preview" type="button" onClick={() => setPreview(resolved)} aria-label={`Preview ${label}`}><img src={resolved} alt="" /><span><Eye size={15} /> Preview</span></button> : <div className="cms-image-placeholder"><ImageIcon size={22} /><span>Image preview</span></div>;
  };
  const editor = (kind: 'card' | 'feature', item: Item, isNew = false) => <form className="cms-item" key={item.id || `${kind}-new`} onSubmit={submit(kind, item)}><input type="hidden" name="id" defaultValue={item.id || ''} /><div className="cms-item-top">{imagePreview(item.image_url, item.title || kind)}<div className="cms-item-actions">{item.id && <button className="cms-icon-button danger" type="button" onClick={() => remove(kind, item.id)} aria-label="Delete item"><Trash2 size={16} /></button>}</div></div><div className="cms-fields"><label>Title<input name="title" defaultValue={item.title} required placeholder="Title" /></label><label>Description (multi-paragraph support)<textarea name="description" defaultValue={item.description} placeholder="Write detailed description...\nSupports multiple paragraphs & line breaks." rows={5} style={{ whiteSpace: 'pre-wrap' }} /></label><label>Image</label><ImageField name="image_url" initialUrl={item.image_url} required={kind === 'card'} onPreview={setPreview} />{kind === 'feature' && <label>Icon name (Lucide: Cpu, Code2, Database, FileText, Swords, UserCheck, Trophy, Zap, Target, BookOpen)<input name="icon" defaultValue={item.icon || 'Cpu'} placeholder="Cpu, Code2, Database, FileText, Swords..." /></label>}<div className="cms-inline-fields"><label>Order<input name="sort_order" defaultValue={item.sort_order || 0} type="number" min="0" /></label><label className="cms-toggle-label"><span>Visibility</span><input name="is_active" type="checkbox" defaultChecked={item.is_active !== false} /><i aria-hidden="true" /></label></div></div><button className="cms-save-button" disabled={saving !== null}>{saving === `${kind}:${item.id || 'new'}` ? <Loader2 size={16} className="cms-spin" /> : <Save size={16} />}{isNew ? `Add ${kind === 'card' ? 'Card' : 'Feature'}` : 'Save changes'}</button></form>;

  return (
    <div className="cms-page-shell">
      <main className="landing-cms"><header className="cms-page-header"><a href="/super-admin" className="cms-back"><ChevronLeft size={16} /> Back to Super Admin</a><div><p className="cms-eyebrow">Public experience</p><h1>Landing Page &amp; Branding</h1><p>Manage public content, visuals and feature highlights from one place.</p></div></header>{feedback && <div className={`cms-feedback ${feedback.type}`} role="status">{feedback.type === 'success' ? <CheckCircle2 size={18} /> : <X size={18} />}{feedback.text}</div>}<div className="cms-dashboard"><section className="cms-panel cms-branding"><div className="cms-panel-heading"><div><h2>Branding</h2><p>Platform name, logo and global tagline.</p></div>{imagePreview(data.branding?.logo_url, 'logo')}</div><form className="cms-form" onSubmit={submit('branding', data.branding || {})}><label>Platform name<input name="company_name" defaultValue={data.branding?.company_name} required placeholder="Debuggerzz" /></label><label>Tagline<input name="tagline" defaultValue={data.branding?.tagline} placeholder="Your platform tagline" /></label><label>Logo image</label><ImageField name="logo_url" initialUrl={data.branding?.logo_url} onPreview={setPreview} /><button className="cms-save-button" disabled={saving !== null}>{saving === 'branding:new' ? <Loader2 size={16} className="cms-spin" /> : <Save size={16} />}Save branding</button></form></section><section className="cms-panel cms-hero"><div className="cms-panel-heading"><div><h2>Hero</h2><p>Edit the first impression shown on the public homepage.</p></div>{imagePreview(data.content?.hero_image_url, 'hero image')}</div><form className="cms-form cms-hero-form" onSubmit={submit('hero', data.content || {})}>{['hero_badge', 'hero_heading', 'hero_highlight', 'hero_description', 'hero_cta_text', 'hero_cta_link', 'hero_cta_text_2', 'hero_cta_link_2'].map(key => <label key={key}>{fieldLabel(key)}{key === 'hero_description' ? <textarea name={key} defaultValue={data.content?.[key]} rows={3} /> : <input name={key} defaultValue={data.content?.[key]} placeholder={fieldLabel(key)} />}</label>)}<label>Hero image</label><ImageField name="hero_image_url" initialUrl={data.content?.hero_image_url} onPreview={setPreview} /><button className="cms-save-button" disabled={saving !== null}>{saving === 'hero:new' ? <Loader2 size={16} className="cms-spin" /> : <Save size={16} />}Save hero</button></form></section></div><section className="cms-panel cms-collection"><div className="cms-panel-heading"><div><h2>Landing Cards</h2><p>Compact visual cards with click-to-preview images.</p></div><button type="button" className="cms-add-button" onClick={() => setAdding(adding === 'card' ? null : 'card')}><Plus size={16} /> Add Card</button></div><div className="cms-items-grid">{data.cards.map((item: Item) => editor('card', item))}{adding === 'card' && editor('card', blank, true)}</div></section><section className="cms-panel cms-collection cms-collection-features"><div className="cms-panel-heading"><div><h2>Core Features</h2><p>Real platform capabilities shown in the landing-page features grid &amp; marquee.</p></div><button type="button" className="cms-add-button" onClick={() => setAdding(adding === 'feature' ? null : 'feature')}><Plus size={16} /> Add Feature</button></div><div className="cms-items-grid">{data.features.map((item: Item) => editor('feature', item))}{adding === 'feature' && editor('feature', blank, true)}</div></section>{preview && <div className="cms-lightbox" onClick={() => setPreview(null)} role="dialog" aria-modal="true"><button className="cms-lightbox-close" onClick={() => setPreview(null)}><X size={20} /></button><img src={preview} alt="Full-size preview" onClick={event => event.stopPropagation()} /></div>}</main>
    </div>
  );
}
