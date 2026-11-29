"use client";

import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

export function ThemeToggle() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  // Avoid hydration mismatch by waiting for mount
  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return <div style={{ width: "26px", height: "26px" }} />; // Placeholder to stop layout shift
  }

  const isDark = (resolvedTheme || theme) === 'dark';
  const iconSrc = isDark
    ? 'https://api.iconify.design/line-md/sunny-filled-loop.svg?color=%23fbbf24'
    : 'https://api.iconify.design/line-md/moon-filled-alt-loop.svg?color=%236366f1';

  return (
    <button
      type="button"
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
      style={{
        padding: 0,
        margin: 0,
        background: "transparent",
        border: "none",
        boxShadow: "none",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "pointer",
        transition: "transform 0.25s ease",
        width: "26px",
        height: "26px",
      }}
      className="theme-toggle-btn"
      aria-label="Toggle Theme"
      title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
      onMouseEnter={(e) => { e.currentTarget.style.transform = 'scale(1.15) rotate(12deg)'; }}
      onMouseLeave={(e) => { e.currentTarget.style.transform = 'scale(1) rotate(0deg)'; }}
    >
      <img
        src={iconSrc}
        alt={isDark ? 'Sun' : 'Moon'}
        width={24}
        height={24}
        style={{ display: 'block', pointerEvents: 'none' }}
      />
    </button>
  );
}
