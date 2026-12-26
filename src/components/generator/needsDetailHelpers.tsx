import React from 'react';
import { Compass, Heart, MessageSquare, ShieldOff } from 'lucide-react';

export type NoticeVariant = 'neutral' | 'off_topic' | 'not_allowed' | 'needs_support';

export interface ReasonPresentation {
  heading: string | null;
  variant: NoticeVariant;
  examplesLabel: string | null;
  allowExamples: boolean;
  allowOverride: boolean;
}

export const DEFAULT_PRESENTATION: ReasonPresentation = {
  heading: null,
  variant: 'neutral',
  examplesLabel: null,
  allowExamples: true,
  allowOverride: true,
};

const REASON_PRESENTATION: Record<string, ReasonPresentation> = {
  empty: DEFAULT_PRESENTATION,
  no_letters: DEFAULT_PRESENTATION,
  greeting: DEFAULT_PRESENTATION,
  test_text: DEFAULT_PRESENTATION,
  keyboard_mash: DEFAULT_PRESENTATION,
  not_a_request: DEFAULT_PRESENTATION,
  off_topic: {
    heading: "That's outside what Bedrock does",
    variant: 'off_topic',
    examplesLabel: 'Try something like:',
    allowExamples: true,
    allowOverride: true,
  },
  not_allowed: {
    heading: "Bedrock can't help with this",
    variant: 'not_allowed',
    examplesLabel: null,
    allowExamples: false,
    allowOverride: false,
  },
  needs_support: {
    heading: "You're not alone",
    variant: 'needs_support',
    examplesLabel: null,
    allowExamples: false,
    allowOverride: false,
  },
};

export const VARIANT_STYLES: Record<
  NoticeVariant,
  {
    card: string;
    iconWrap: string;
    heading: string;
    body: string;
    Icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  }
> = {
  neutral: {
    card: 'border-white/15 bg-sf-0c0e14/90',
    iconWrap: 'border-white/15 bg-white/[0.06] text-zinc-200',
    heading: 'text-zinc-100',
    body: 'text-zinc-100',
    Icon: MessageSquare,
  },
  off_topic: {
    card: 'border-white/15 bg-sf-0c0e14/90',
    iconWrap: 'border-white/15 bg-white/[0.06] text-zinc-200',
    heading: 'text-zinc-100',
    body: 'text-zinc-200',
    Icon: Compass,
  },
  not_allowed: {
    card: 'border-slate-500/35 bg-slate-950/95',
    iconWrap: 'border-slate-500/30 bg-slate-500/15 text-slate-200',
    heading: 'text-slate-100',
    body: 'text-slate-200',
    Icon: ShieldOff,
  },
  needs_support: {
    card: 'border-amber-200/20 bg-stone-950/95',
    iconWrap: 'border-amber-200/25 bg-amber-200/10 text-amber-200',
    heading: 'text-amber-50',
    body: 'text-stone-100',
    Icon: Heart,
  },
};

export function getReasonPresentation(reason?: string | null): ReasonPresentation {
  const key = typeof reason === 'string' ? reason.trim() : '';
  return REASON_PRESENTATION[key] || DEFAULT_PRESENTATION;
}

const SUPPORT_TOKEN_RE = /(14416|https?:\/\/findahelpline\.com|findahelpline\.com)/gi;

export function renderSupportMessage(message: string): React.ReactNode {
  const parts = message.split(SUPPORT_TOKEN_RE);
  return parts.map((part, idx) => {
    const lower = part.toLowerCase();
    if (part === '14416') {
      return (
        <a
          key={`tel-${idx}`}
          href="tel:14416"
          className="underline underline-offset-2 font-semibold text-amber-200 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 rounded-sm"
        >
          14416
        </a>
      );
    }
    if (lower === 'findahelpline.com' || lower === 'https://findahelpline.com' || lower === 'http://findahelpline.com') {
      return (
        <a
          key={`help-${idx}`}
          href="https://findahelpline.com"
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2 font-semibold text-amber-200 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 rounded-sm"
        >
          findahelpline.com
        </a>
      );
    }
    return <React.Fragment key={`txt-${idx}`}>{part}</React.Fragment>;
  });
}
