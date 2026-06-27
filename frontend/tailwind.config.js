/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      colors: {
        fab: {
          bg: '#0f1117',
          header: '#0a0d14',
          panel: '#ffffff',
          border: '#e2e8f0',
          accent: '#3b82f6',
          critical: '#ef4444',
          warning: '#f59e0b',
          ok: '#10b981',
          muted: '#64748b',
        },
      },
      animation: {
        'flash-in': 'flashIn 0.35s ease-out',
      },
      keyframes: {
        flashIn: {
          '0%':   { opacity: 0, transform: 'translateY(-6px)' },
          '100%': { opacity: 1, transform: 'translateY(0)' },
        },
      },
    },
  },
  plugins: [],
}

