import type { Config } from 'tailwindcss';

/** Every colour, size and radius comes from src/styles/tokens.css. */
export default {
  content: ['./entrypoints/**/*.{html,tsx}', './src/**/*.tsx'],
  theme: {
    colors: {
      transparent: 'transparent',
      current: 'currentColor',
      bg: 'var(--bg)',
      card: 'var(--card)',
      raised: 'var(--raised)',
      high: 'var(--high)',
      line: 'var(--line)',
      ink: 'var(--ink)',
      sub: 'var(--sub)',
      faint: 'var(--faint)',
      pale: 'var(--pale)',
      accent: 'var(--accent)',
      mid: 'var(--mid)',
      deep: 'var(--deep)',
      'on-accent': 'var(--on-accent)',
      warn: 'var(--warn)',
      bad: 'var(--bad)',
      code: 'var(--code)',
      logo: 'var(--logo)',
    },
    fontFamily: {
      display: ['"Space Grotesk Variable"', 'system-ui', 'sans-serif'],
      sans: ['"Inter Variable"', 'system-ui', 'sans-serif'],
      mono: ['"Fira Code Variable"', 'ui-monospace', 'monospace'],
    },
    extend: {
      transitionTimingFunction: { out: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      transitionDuration: { fast: '120ms', normal: '220ms' },
    },
  },
} satisfies Config;
