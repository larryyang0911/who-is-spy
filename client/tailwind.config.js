/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: {
          950: '#070a14',
          900: '#0b1020', // deep navy (background)
          850: '#0f1528',
          800: '#141a30',
          700: '#1c2340',
        },
        charcoal: { 900: '#14151b', 800: '#1b1d25', 700: '#25272f' },
        accent: {
          300: '#c4b5fd',
          400: '#a78bfa', // subtle purple
          500: '#8b5cf6',
          600: '#7c3aed',
        },
        soft: { DEFAULT: '#e9eaf3', muted: '#a3a8c3', dim: '#6f7593' },
        ok: '#4ade80',
        warn: '#fbbf24',
        bad: '#f87171',
      },
      fontFamily: {
        sans: [
          '-apple-system', 'BlinkMacSystemFont', '"SF Pro Text"', '"PingFang TC"', '"Noto Sans TC"',
          '"Microsoft JhengHei"', 'system-ui', 'sans-serif',
        ],
        display: ['"SF Pro Display"', '-apple-system', '"PingFang TC"', '"Noto Sans TC"', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 0 0 rgba(255,255,255,0.04) inset, 0 12px 32px -12px rgba(0,0,0,0.6)',
        glow: '0 0 0 1px rgba(167,139,250,0.35), 0 8px 28px -8px rgba(139,92,246,0.55)',
      },
      keyframes: {
        'fade-up': { from: { opacity: 0, transform: 'translateY(8px)' }, to: { opacity: 1, transform: 'none' } },
        'fade-in': { from: { opacity: 0 }, to: { opacity: 1 } },
        'scale-in': { from: { opacity: 0, transform: 'scale(0.96)' }, to: { opacity: 1, transform: 'none' } },
        'sheet-up': { from: { transform: 'translateY(100%)' }, to: { transform: 'none' } },
        pop: { '0%': { transform: 'scale(0.6)', opacity: 0 }, '60%': { transform: 'scale(1.08)', opacity: 1 }, '100%': { transform: 'scale(1)' } },
        shake: { '0%,100%': { transform: 'none' }, '20%,60%': { transform: 'translateX(-5px)' }, '40%,80%': { transform: 'translateX(5px)' } },
        pulseSoft: { '0%,100%': { opacity: 1 }, '50%': { opacity: 0.45 } },
      },
      animation: {
        'fade-up': 'fade-up 280ms cubic-bezier(.2,.8,.2,1) both',
        'fade-in': 'fade-in 200ms ease-out both',
        'scale-in': 'scale-in 220ms cubic-bezier(.2,.8,.2,1) both',
        'sheet-up': 'sheet-up 300ms cubic-bezier(.2,.8,.2,1) both',
        pop: 'pop 420ms cubic-bezier(.2,.8,.2,1) both',
        shake: 'shake 360ms ease-in-out',
        'pulse-soft': 'pulseSoft 1.6s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
