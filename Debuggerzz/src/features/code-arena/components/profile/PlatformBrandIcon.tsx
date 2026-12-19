import React from 'react';
import { BriefcaseBusiness, ChefHat, Code2, Globe2, Link2, Swords, Trophy } from 'lucide-react';

interface PlatformBrandIconProps {
  tone: string;
  size?: number;
}

export default function PlatformBrandIcon({ tone, size = 16 }: PlatformBrandIconProps) {
  switch (tone) {
    case 'linkedin':
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z" />
          <rect x="2" y="9" width="4" height="12" />
          <circle cx="4" cy="4" r="2" />
        </svg>
      );
    case 'github':
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
          <path d="M9 18c-4.51 2-5-2-7-2" />
        </svg>
      );
    case 'x':
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
      );
    case 'leetcode':
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
          <path d="M16.102 17.93l-2.697 2.607c-.466.45-1.211.45-1.677 0l-8.579-8.286A4.894 4.894 0 011.75 8.76a4.894 4.894 0 011.4-3.491 4.98 4.98 0 013.525-1.447c1.32-.012 2.585.501 3.51 1.424l4.24 4.1a1.214 1.214 0 001.71 0 1.189 1.189 0 000-1.696l-4.24-4.1A7.447 7.447 0 006.666 1.5 7.42 7.42 0 001.39 3.666a7.35 7.35 0 00-2.11 5.093c-.015 2.004.773 3.916 2.19 5.293l8.58 8.287a3.633 3.633 0 002.502 1.01 3.633 3.633 0 002.503-1.01l2.697-2.606a1.2 1.2 0 000-1.697 1.213 1.213 0 00-1.71 0z" />
        </svg>
      );
    case 'codeforces':
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
          <path d="M4.5 7.5h3v14h-3zM10.5 2.5h3v19h-3zM16.5 11.5h3v10h-3z" />
        </svg>
      );
    case 'youtube':
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2.5 17a24.12 24.12 0 0 1 0-10 2 2 0 0 1 1.4-1.4 49.56 49.56 0 0 1 16.2 0A2 2 0 0 1 21.5 7a24.12 24.12 0 0 1 0 10 2 2 0 0 1-1.4 1.4 49.55 49.55 0 0 1-16.2 0A2 2 0 0 1 2.5 17" />
          <polygon points="10 15 15 12 10 9" />
        </svg>
      );
    case 'instagram':
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
          <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
          <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
        </svg>
      );
    case 'codechef':
      return <ChefHat size={size} aria-hidden="true" />;
    case 'gfg':
      return <Code2 size={size} aria-hidden="true" />;
    case 'codingninjas':
      return <Swords size={size} aria-hidden="true" />;
    case 'codolio':
      return <Trophy size={size} aria-hidden="true" />;
    case 'portfolio':
      return <Globe2 size={size} aria-hidden="true" />;
    case 'naukri':
      return <BriefcaseBusiness size={size} aria-hidden="true" />;
    default:
      return <Link2 size={size} aria-hidden="true" />;
  }
}

