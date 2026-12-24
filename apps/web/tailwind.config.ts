import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  // Class-based dark mode toggled via the `ThemeToggle` button; the root
  // class is set in `RootLayout`'s no-flash inline script.
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        ink: '#0f172a',
        paper: '#ffffff',
        muted: '#64748b',
        // Randy's Wrench brand blue (was KeeprSteady purple #6B3FA0 until the
        // 2026-12 rebrand). DEFAULT drives bg-accent / text-accent /
        // border-accent / bg-accent/N tints. `dark` is the button hover
        // (darker blue); `light` is the dark-mode text shade (readable on
        // slate-950). The `violet` key name is kept so existing class names
        // (bg-accent-violet/…) keep working; it now holds the bright blue.
        accent: {
          DEFAULT: '#1D4ED8',
          dark: '#1E3A8A',
          light: '#93C5FD',
          soft: '#EFF6FF',
          violet: '#3B82F6',
          glow: '#60A5FA',
        },
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        display: ['var(--font-display)', 'var(--font-sans)', 'sans-serif'],
      },
      boxShadow: {
        card: '0 12px 32px -12px rgba(15,23,42,0.16)',
        'card-hover': '0 28px 56px -18px rgba(29,78,216,0.34)',
        glow: '0 24px 70px -18px rgba(29,78,216,0.5)',
      },
      backgroundImage: {
        'brand-gradient': 'linear-gradient(135deg,#1E3A8A 0%,#1D4ED8 42%,#3B82F6 76%,#60A5FA 100%)',
        'brand-sheen': 'linear-gradient(120deg,#1D4ED8 0%,#3B82F6 50%,#60A5FA 100%)',
      },
      keyframes: {
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(18px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        float: {
          '0%,100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-14px)' },
        },
        blob: {
          '0%,100%': { transform: 'translate(0,0) scale(1)' },
          '33%': { transform: 'translate(24px,-30px) scale(1.08)' },
          '66%': { transform: 'translate(-20px,20px) scale(0.95)' },
        },
        sheen: {
          '0%,100%': { backgroundPosition: '0% 50%' },
          '50%': { backgroundPosition: '100% 50%' },
        },
      },
      animation: {
        'fade-up': 'fade-up 0.7s cubic-bezier(0.2,0.7,0.2,1) both',
        float: 'float 7s ease-in-out infinite',
        blob: 'blob 16s ease-in-out infinite',
        sheen: 'sheen 6s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};

export default config;
