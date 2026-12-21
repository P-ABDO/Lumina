import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        canvas:  'var(--color-canvas)',
        surface: 'var(--color-surface)',
        ink:     'var(--color-ink)',
        muted:   'var(--color-muted)',
        line:    'var(--color-line)',
        accent:  'var(--color-accent)',
        success: 'var(--color-success)',
        danger:  'var(--color-danger)',
      },
      fontFamily: {
        sans:    ['Inter', 'IBM Plex Sans Arabic', 'system-ui', 'sans-serif'],
        display: ['Fraunces', 'Amiri', 'Georgia', 'serif'],
      },
      borderRadius: {
        card: '12px',
        btn:  '8px',
      },
    },
  },
  plugins: [],
} satisfies Config;
