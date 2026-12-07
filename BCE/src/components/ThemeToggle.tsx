"use client";

import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

export function ThemeToggle() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return (
      <div
        aria-hidden="true"
        style={{
          width: "34px",
          height: "34px",
          borderRadius: "var(--radius-md)",
          border: "1px solid var(--border)",
          background: "var(--card)",
        }}
      />
    );
  }

  const isDark = (resolvedTheme || theme) === 'dark';

  return (
    <button
      type="button"
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
      style={{
        padding: 0,
        margin: 0,
        background: "var(--card)",
        border: "1px solid var(--border)",
        color: "var(--foreground)",
        borderRadius: "var(--radius-md)",
        boxShadow: "none",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "pointer",
        transition: "background-color var(--transition-fast), border-color var(--transition-fast), color var(--transition-fast)",
        width: "34px",
        height: "34px",
      }}
      className="theme-toggle-btn"
      aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
      title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
    >
      {isDark ? (
        <Sun size={16} strokeWidth={2} style={{ color: "var(--warning)" }} aria-hidden="true" />
      ) : (
        <Moon size={16} strokeWidth={2} style={{ color: "var(--foreground)" }} aria-hidden="true" />
      )}
    </button>
  );
}
