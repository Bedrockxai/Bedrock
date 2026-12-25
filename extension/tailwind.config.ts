import type { Config } from 'tailwindcss';
import plugin from 'tailwindcss/plugin';

/** Every colour comes from src/styles/tokens.css. Sizes are in rem, so the text size in the settings moves them all. */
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
      text: 'var(--text)',
      sub: 'var(--sub)',
      faint: 'var(--faint)',
      pale: 'var(--pale)',
      accent: 'var(--accent)',
      mid: 'var(--mid)',
      deep: 'var(--deep)',
      tint: 'var(--tint)',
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
    fontSize: {
      title: ['1.5rem', { lineHeight: '1.875rem', letterSpacing: '-0.0225em' }],
      question: ['1.25rem', { lineHeight: '1.625rem', letterSpacing: '-0.0125em' }],
      action: ['0.9375rem', '1.25rem'],
      body: ['0.9375rem', '1.4375rem'],
      muted: ['0.875rem', '1.25rem'],
      small: ['0.8125rem', '1.25rem'],
    },
    extend: {
      animation: {
        rise: 'rise 220ms cubic-bezier(0.2, 0.8, 0.2, 1)',
        slide: 'slide 220ms cubic-bezier(0.2, 0.8, 0.2, 1)',
        fade: 'fade 120ms',
        turn: 'turn 800ms linear infinite',
        hop: 'hop 960ms ease-in-out infinite',
      },
      transitionTimingFunction: { out: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      transitionDuration: { fast: '120ms', normal: '220ms' },
    },
  },
  plugins: [
    // Less movement, asked for by the system or in our settings
    plugin(({ addVariant }) => addVariant('still', '[data-motion="less"] &')),
  ],
} satisfies Config;
