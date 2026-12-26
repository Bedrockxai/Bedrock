import { AlertTriangle, Heart, Lightbulb, ShieldOff } from 'lucide-react';
import { explainNodeError } from './friendlyError';
import { renderSupportMessage } from '../generator/needsDetailHelpers';

/**
 * What a failed node shows instead of the raw error text: what went wrong, and how to fix it.
 * Display only. The node still stores the original message exactly as before.
 */
export function ErrorHelp({ message, nodeType, hint, code }: { message?: string; nodeType?: string; hint?: string; code?: string }) {
  const base = explainNodeError(message, nodeType, code);
  const variant = base.variant || 'error';
  // The workflow engine already knows the exact fix for its own errors
  const friendly = variant === 'error' && hint ? { ...base, fix: hint } : base;

  if (variant === 'support') {
    return (
      <div role="status" className="ph-no-capture rounded-lg border border-amber-200/25 bg-stone-950/90 p-2.5 text-left space-y-1.5">
        <p className="flex items-start gap-1.5 text-[11px] font-semibold text-amber-100">
          <Heart className="w-3.5 h-3.5 shrink-0 mt-px text-amber-200" aria-hidden={true} />
          <span>{friendly.title}</span>
        </p>
        <p className="text-[11px] text-stone-100 leading-snug break-words">{renderSupportMessage(friendly.message)}</p>
      </div>
    );
  }

  if (variant === 'refusal') {
    return (
      <div role="status" className="ph-no-capture rounded-lg border border-slate-500/35 bg-slate-950/90 p-2.5 text-left space-y-1.5">
        <p className="flex items-start gap-1.5 text-[11px] font-semibold text-slate-100">
          <ShieldOff className="w-3.5 h-3.5 shrink-0 mt-px text-slate-300" aria-hidden={true} />
          <span>{friendly.title}</span>
        </p>
        <p className="text-[11px] text-slate-200 leading-snug break-words">{friendly.message}</p>
        <p className="text-[10px] text-slate-400 leading-snug">{friendly.fix}</p>
      </div>
    );
  }

  return (
    <div role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-left space-y-1.5">
      <p className="flex items-start gap-1.5 text-[11px] font-semibold text-rose-200">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
        <span>{friendly.title}</span>
      </p>
      <p className="text-[11px] text-rose-100/80 leading-snug break-words">{friendly.message}</p>
      <p className="flex items-start gap-1.5 text-[11px] text-amber-200/90 leading-snug">
        <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-px text-amber-300" />
        <span>
          <span className="font-semibold">How to fix: </span>
          {friendly.fix}
        </span>
      </p>
    </div>
  );
}
