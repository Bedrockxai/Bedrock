import { motion, AnimatePresence } from 'framer-motion';
import type { NeedsDetailResult } from '../../lib/api';
import { cn } from '../../lib/utils';
import {
  DEFAULT_PRESENTATION,
  VARIANT_STYLES,
  getReasonPresentation,
  renderSupportMessage,
} from './needsDetailHelpers';

interface NeedsDetailNoticeProps {
  needsDetail: NeedsDetailResult | null;
  isGenerating?: boolean;
  onSelectExample?: (example: string) => void;
  onContinueAnyway?: () => void;
  className?: string;
}

export function NeedsDetailNotice({
  needsDetail,
  isGenerating = false,
  onSelectExample,
  onContinueAnyway,
  className,
}: NeedsDetailNoticeProps) {
  const presentation = needsDetail ? getReasonPresentation(needsDetail.reason) : DEFAULT_PRESENTATION;
  const styles = VARIANT_STYLES[presentation.variant];
  const Icon = styles.Icon;
  const showExamples = Boolean(
    needsDetail && presentation.allowExamples && needsDetail.examples.length > 0 && onSelectExample
  );
  const showOverride = Boolean(
    needsDetail && presentation.allowOverride && needsDetail.canOverride === true && onContinueAnyway
  );

  return (
    <AnimatePresence>
      {needsDetail && (
        <motion.div
          initial={{ opacity: 0, y: -8, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -8, scale: 0.98 }}
          transition={{ duration: 0.22 }}
          className={cn('mt-5 ph-no-capture', className)}
          role="status"
          data-reason={needsDetail.reason}
        >
          <div className={cn('rounded-2xl p-4 sm:p-5 border backdrop-blur-xl shadow-xl', styles.card)}>
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="flex items-start gap-3.5 min-w-0">
                <div
                  className={cn(
                    'w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 mt-0.5',
                    styles.iconWrap
                  )}
                >
                  <Icon className="w-5 h-5" aria-hidden={true} />
                </div>
                <div className="min-w-0">
                  {presentation.heading && (
                    <h2 className={cn('text-sm font-display font-semibold mb-1', styles.heading)}>
                      {presentation.heading}
                    </h2>
                  )}
                  <p className={cn('text-sm leading-relaxed font-sans', styles.body)}>
                    {presentation.variant === 'needs_support'
                      ? renderSupportMessage(needsDetail.message)
                      : needsDetail.message}
                  </p>
                  {showExamples && needsDetail && (
                    <div className="mt-3">
                      {presentation.examplesLabel && (
                        <p className="text-xs font-medium text-zinc-400 mb-2">{presentation.examplesLabel}</p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        {needsDetail.examples.map((example) => (
                          <button
                            key={example}
                            type="button"
                            onClick={() => onSelectExample?.(example)}
                            className="px-3 py-1.5 rounded-xl text-xs font-mono text-zinc-200 bg-white/[0.05] hover:bg-white/[0.12] border border-white/15 hover:border-white/30 transition-colors cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-400"
                          >
                            {example}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {showOverride && (
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={onContinueAnyway}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-zinc-200 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 transition-colors cursor-pointer self-end sm:self-start shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-400 disabled:opacity-50"
                >
                  Continue anyway
                </button>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
