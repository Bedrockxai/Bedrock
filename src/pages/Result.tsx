import { useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { createPortal } from 'react-dom';
import { RefinementInput } from '../components/ui/RefinementInput';
import { ArrowLeftRight, Code2, Download, Copy, Check, PanelLeftOpen, PanelLeftClose, Undo2, Sparkles, Scissors, FileText, MessageSquare } from 'lucide-react';
import { Panel, Group as PanelGroup, Separator as PanelResizeHandle } from 'react-resizable-panels';
import { SafeMarkdown } from '../components/ui/SafeMarkdown';
import { useState, useEffect, useRef, useMemo, type ReactNode } from 'react';
import PixelCard from '../components/ui/PixelCard';
import { EncryptedText } from '../components/ui/encrypted-text';
import {
  refinePromptWithMeta,
  isRefusalError,
  type Assumption,
  type QualityReport,
  type Question,
  type TargetTypeOption,
} from '../lib/api';
import { sanitizeRenderedPrompt } from '../lib/aiPrompts';
import { splitSections, headingText, readAssumptions, type DocumentSection } from '../lib/documentSections';
import { PageTransition } from '../components/layout/PageTransition';
import { cn } from '../lib/utils';
import { openApiKeyModal } from '../lib/apiKeyEvents';
import { addPromptToHistory, getStoredGeneratorHistory, type HistoryPromptItem } from '../lib/generatorHistory';
import { usePromptQuota } from '../lib/usePromptQuota';
import { recordExecutionTrace } from '../lib/telemetry';
import { isQuotaCode } from '../lib/quotaErrors';
import { isDesktopApp } from '../lib/platform';
import { ExportModal } from '../components/ui/ExportModal';
import { GeneratorHistorySidebar } from '../components/generator/GeneratorHistorySidebar';
import { AssumptionsList } from '../components/generator/AssumptionsList';
import { RatingBar } from '../components/generator/RatingBar';
import { renderSupportMessage } from '../components/generator/needsDetailHelpers';

const TypewriterText = ({ text }: { text: string }) => {
  const words = text.split(' ');
  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={{ visible: { transition: { staggerChildren: 0.04 } } }}
      className="inline"
    >
      {words.map((word, index) => (
        <span key={index}>
          <motion.span
            variants={{
              hidden: { opacity: 0, filter: 'blur(4px)', y: 2 },
              visible: { opacity: 1, filter: 'blur(0px)', y: 0, transition: { duration: 0.2, ease: 'easeOut' } }
            }}
            className="inline-block align-top"
          >
            {word}
          </motion.span>
          {index < words.length - 1 ? ' ' : ''}
        </span>
      ))}
    </motion.div>
  );
};

export default function Result() {
  const isDesktop = isDesktopApp();
  const { recordPromptUsage } = usePromptQuota();
  const location = useLocation();
  const navigate = useNavigate();

  const [activeHistoryId, setActiveHistoryId] = useState<string | null>(() => {
    if (location.state?.historyId) return location.state.historyId;
    const history = getStoredGeneratorHistory();
    const latest = history.find(h => Boolean(h.promptText));
    return latest?.id || null;
  });

  const [currentIdea, setCurrentIdea] = useState<string>(() => {
    if (location.state?.idea) return location.state.idea;
    const history = getStoredGeneratorHistory();
    const latest = history.find(h => Boolean(h.promptText));
    return latest?.ideaText || latest?.title || 'Initial Project Request';
  });

  const [promptText, setPromptText] = useState<string>(() => {
    if (location.state?.promptText) {
      return sanitizeRenderedPrompt(location.state.promptText);
    }
    const history = getStoredGeneratorHistory();
    const latestWithPrompt = history.find(h => Boolean(h.promptText));
    if (latestWithPrompt?.promptText) {
      return sanitizeRenderedPrompt(latestWithPrompt.promptText);
    }
    return '';
  });

  const [chatHistory, setChatHistory] = useState<Array<{ role: string; content: string; isRefusal?: boolean; reason?: string }>>(() => [
    {
      role: 'user',
      content: location.state?.idea || (getStoredGeneratorHistory().find(h => Boolean(h.promptText))?.ideaText) || 'Initial Project Request',
    },
    {
      role: 'ai',
      content: "Here is the standalone prompt covering your requirements. You can hand this to an AI coding agent without it trying to rebuild things that already exist.",
    },
  ]);

  const [targetType, setTargetType] = useState<TargetTypeOption | undefined>(location.state?.targetType);
  const [generationId, setGenerationId] = useState<string | undefined>(location.state?.generationId);
  const [quality, setQuality] = useState<QualityReport | undefined>(location.state?.quality);
  const [assumptions, setAssumptions] = useState<Assumption[]>(() =>
    Array.isArray(location.state?.assumptions) ? location.state.assumptions : []
  );
  const [truncated, setTruncated] = useState<boolean>(Boolean(location.state?.truncated));
  const [questions, setQuestions] = useState<Question[]>(() =>
    Array.isArray(location.state?.questions) ? location.state.questions : []
  );
  const [dismissedQuality, setDismissedQuality] = useState(false);
  const [previousPromptText, setPreviousPromptText] = useState<string | null>(null);
  const [highlightedSections, setHighlightedSections] = useState<string[]>([]);
  const [editingSection, setEditingSection] = useState<string | null>(null);
  const [sectionDraft, setSectionDraft] = useState('');
  const promptScrollRef = useRef<HTMLDivElement>(null);
  const highlightTimerRef = useRef<number | null>(null);

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('bedrock_generator_sidebar_collapsed');
      if (saved !== null) return saved === 'true';
      return typeof window !== 'undefined' && window.innerWidth < 768;
    } catch {
      return false;
    }
  });

  const toggleSidebar = () => {
    setIsSidebarCollapsed(prev => {
      const next = !prev;
      try {
        localStorage.setItem('bedrock_generator_sidebar_collapsed', String(next));
      } catch (e) {
        console.error(e);
      }
      return next;
    });
  };

  // Sync state when location.state updates (e.g. navigating from Wizard)
  useEffect(() => {
    if (location.state?.promptText) {
      setPromptText(sanitizeRenderedPrompt(location.state.promptText));
      const incomingIdea = location.state.idea || 'Initial Project Request';
      setCurrentIdea(incomingIdea);
      setActiveHistoryId(location.state.historyId || null);
      setTargetType(location.state.targetType);
      setGenerationId(location.state.generationId);
      setQuality(location.state.quality);
      setAssumptions(Array.isArray(location.state.assumptions) ? location.state.assumptions : []);
      setTruncated(Boolean(location.state.truncated));
      setQuestions(Array.isArray(location.state.questions) ? location.state.questions : []);
      setDismissedQuality(false);
      setPreviousPromptText(null);
      setHighlightedSections([]);
      setEditingSection(null);
      setMobilePane('prompt');
      setChatHistory([
        { role: 'user', content: incomingIdea },
        { role: 'ai', content: "Here is the standalone prompt covering your requirements. You can hand this to an AI coding agent without it trying to rebuild things that already exist." },
      ]);
    }
  }, [location.state]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    };
  }, []);

  const handleSelectPrompt = (prompt: HistoryPromptItem) => {
    if (prompt.promptText) {
      setPromptText(sanitizeRenderedPrompt(prompt.promptText));
      const ideaTitle = prompt.ideaText || prompt.title;
      setCurrentIdea(ideaTitle);
      setActiveHistoryId(prompt.id);
      setTargetType(prompt.targetType);
      setGenerationId(undefined);
      setQuality(undefined);
      setAssumptions([]);
      setTruncated(false);
      setQuestions([]);
      setDismissedQuality(false);
      setPreviousPromptText(null);
      setHighlightedSections([]);
      setEditingSection(null);
      setMobilePane('prompt');
      setChatHistory([
        { role: 'user', content: ideaTitle },
        { role: 'ai', content: "Here is the standalone prompt covering your requirements. You can hand this to an AI coding agent without it trying to rebuild things that already exist." },
      ]);
    } else {
      navigate('/app/generator', {
        state: { idea: prompt.ideaText, targetType: prompt.targetType, id: prompt.id },
      });
    }
  };

  const handleNewPrompt = () => {
    navigate('/app/generator');
  };

  const [isRefining, setIsRefining] = useState(false);
  const [isSwapped, setIsSwapped] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [mobilePane, setMobilePane] = useState<'prompt' | 'chat'>('prompt');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const updateViewport = () => setIsMobileViewport(window.innerWidth < 768);
    updateViewport();
    if (typeof window.matchMedia !== 'function') {
      window.addEventListener('resize', updateViewport);
      return () => window.removeEventListener('resize', updateViewport);
    }
    const mql = window.matchMedia('(max-width: 767px)');
    const onMediaChange = (e: MediaQueryListEvent) => setIsMobileViewport(e.matches);
    mql.addEventListener('change', onMediaChange);
    window.addEventListener('resize', updateViewport);
    return () => {
      mql.removeEventListener('change', onMediaChange);
      window.removeEventListener('resize', updateViewport);
    };
  }, []);

  const [copied, setCopied] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);

  const cleanDoc = useMemo(() => (promptText ? sanitizeRenderedPrompt(promptText) : ''), [promptText]);
  const docSections = useMemo(
    () => (cleanDoc ? splitSections(cleanDoc).filter((s) => s.level === 2 || s.level === 3) : []),
    [cleanDoc]
  );

  if (!promptText) {
    return (
      <div className="flex items-center justify-center min-h-screen text-white">
        <p>No prompt found. <button onClick={() => navigate('/')} className="text-copper-400 hover:text-copper-300 underline ml-1 transition-colors">Start over</button></p>
      </div>
    );
  }

  const handleCopy = () => {
    navigator.clipboard.writeText(sanitizeRenderedPrompt(promptText));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const cleanContent = sanitizeRenderedPrompt(promptText);
    const blob = new Blob([cleanContent], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bedrock-prompt.md';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const findSectionByLabel = (label: string): DocumentSection | undefined => {
    const clean = label.trim().toLowerCase();
    return docSections.find(
      (s) => headingText(s.heading).toLowerCase() === clean || s.heading.toLowerCase() === clean
    );
  };

  const nodeText = (node: ReactNode): string => {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(nodeText).join('');
    if (node && typeof node === 'object' && 'props' in node) {
      return nodeText((node as { props?: { children?: ReactNode } }).props?.children);
    }
    return '';
  };

  const applyRefinement = async (
    instruction: string,
    options?: { section?: string; clearQuality?: boolean; clearTruncated?: boolean }
  ) => {
    const nextHistory = [...chatHistory, { role: 'user', content: instruction }];
    setChatHistory(nextHistory);
    setIsRefining(true);
    const savedScrollTop = promptScrollRef.current?.scrollTop ?? 0;
    try {
      const { updatedMarkdown, summary, changedSections } = await refinePromptWithMeta(
        promptText,
        instruction,
        nextHistory,
        { section: options?.section, targetType }
      );
      const cleanMarkdown = sanitizeRenderedPrompt(updatedMarkdown);
      setPreviousPromptText(promptText);
      setPromptText(cleanMarkdown);
      if (assumptions.length > 0) {
        setAssumptions(readAssumptions(cleanMarkdown));
      }
      if (options?.clearQuality) setDismissedQuality(true);
      if (options?.clearTruncated) setTruncated(false);
      if (changedSections && changedSections.length > 0) {
        setHighlightedSections(changedSections);
        if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = window.setTimeout(() => setHighlightedSections([]), 6000);
      }
      setChatHistory(prev => [...prev, { role: 'ai', content: summary }]);
      if (!isDesktop) {
        recordPromptUsage(1);
      }
      if (currentIdea || activeHistoryId) {
        addPromptToHistory({
          id: activeHistoryId || undefined,
          title: (currentIdea && currentIdea.length > 36 ? currentIdea.slice(0, 36) + '...' : currentIdea) || 'Refined Prompt',
          ideaText: currentIdea || 'Refined Prompt',
          promptText: cleanMarkdown,
          isPinned: false,
        });
      }
      recordExecutionTrace({
        node: 'PROMPT_REFINE',
        model: 'gemini-2.5-flash',
        tokens: Math.round((updatedMarkdown.length / 4) + (instruction.length / 4)),
        latency: 480,
        status: 'OK',
      });
      requestAnimationFrame(() => {
        if (promptScrollRef.current) promptScrollRef.current.scrollTop = savedScrollTop;
      });
    } catch (err: any) {
      console.error('Refinement failed:', err);
      if (isRefusalError(err)) {
        setChatHistory(prev => [
          ...prev,
          { role: 'ai', content: err.message, isRefusal: true, reason: err?.reason },
        ]);
        if (isMobileViewport) setMobilePane('chat');
        return;
      }
      const isKeyError = Boolean(
        err?.isApiKeyError ||
        err?.message?.toLowerCase().includes('api key') ||
        err?.message?.toLowerCase().includes('api_key')
      );
      if (isKeyError && isDesktopApp()) {
        openApiKeyModal('API key rejected: Please update your key to continue.');
        setChatHistory(prev => [...prev, {
          role: 'ai',
          content: "⚠️ API Key Error: Your API key is invalid or not configured. Please enter a valid API key in Settings > API Keys to continue refinement."
        }]);
      } else if (isQuotaCode(err?.code) || err?.statusCode === 429) {
        setChatHistory(prev => [...prev, { role: 'ai', content: err?.message || 'You have reached your usage limit for now. Please try again in a little while.' }]);
      } else if (err?.code === 'AI_BUSY') {
        setChatHistory(prev => [...prev, { role: 'ai', content: err.message }]);
      } else {
        setChatHistory(prev => [...prev, { role: 'ai', content: err?.message || "Sorry, I couldn't update the document just now. Please try again." }]);
      }
    } finally {
      setIsRefining(false);
    }
  };

  const handleUndo = () => {
    if (!previousPromptText) return;
    const savedScrollTop = promptScrollRef.current?.scrollTop ?? 0;
    const restored = previousPromptText;
    setPromptText(restored);
    setPreviousPromptText(null);
    setHighlightedSections([]);
    if (assumptions.length > 0) {
      setAssumptions(readAssumptions(restored));
    }
    requestAnimationFrame(() => {
      if (promptScrollRef.current) promptScrollRef.current.scrollTop = savedScrollTop;
    });
  };

  const renderSectionHeading = (Tag: 'h2' | 'h3', children: ReactNode) => {
    const label = nodeText(children).trim();
    const match = findSectionByLabel(label);
    const titleOnly = match ? headingText(match.heading) : label;
    const isHighlighted = highlightedSections.some(
      (s) => s.toLowerCase() === titleOnly.toLowerCase()
    );
    const isEditing = Boolean(match && editingSection === match.heading);

    if (!match) {
      return <Tag>{children}</Tag>;
    }

    return (
      <div className={cn('group not-prose mt-7 mb-3', isHighlighted && 'border-l-2 border-copper-400 pl-3 transition-colors')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Tag className={cn('font-display font-semibold text-white m-0', Tag === 'h2' ? 'text-xl' : 'text-lg')}>
            {children}
          </Tag>
          <button
            type="button"
            disabled={isRefining}
            onClick={() => {
              setEditingSection(isEditing ? null : match.heading);
              setSectionDraft('');
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-copper-300 hover:text-white bg-white/[0.04] hover:bg-copper-500/20 border border-white/10 hover:border-copper-400/35 transition-all opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-400 cursor-pointer disabled:opacity-50"
            aria-label={`Improve section ${titleOnly}`}
          >
            <Sparkles className="w-3 h-3" aria-hidden={true} />
            <span>Improve</span>
          </button>
        </div>

        {isEditing && (
          <form
            className="mt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 ph-no-capture"
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = sectionDraft.trim();
              if (!trimmed) return;
              const targetHeading = match.heading;
              setEditingSection(null);
              setSectionDraft('');
              void applyRefinement(trimmed, { section: targetHeading });
            }}
          >
            <input
              type="text"
              value={sectionDraft}
              onChange={(e) => setSectionDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setEditingSection(null);
                  setSectionDraft('');
                }
              }}
              placeholder="What should change here?"
              aria-label={`What should change in ${titleOnly}`}
              autoFocus
              className="flex-1 min-w-0 bg-black/60 border border-white/15 focus:border-copper-500 rounded-lg px-3 py-1.5 text-sm text-white placeholder:text-zinc-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-400/60"
            />
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="submit"
                disabled={isRefining || !sectionDraft.trim()}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-zinc-950 bg-copper-400 hover:bg-copper-300 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-300 disabled:opacity-50"
              >
                Update
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingSection(null);
                  setSectionDraft('');
                }}
                className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-400"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    );
  };

  const firstOpenIssue = quality?.status === 'needs_attention' ? quality.issues[0] : undefined;
  const issueQuestionText = firstOpenIssue?.questionId
    ? questions.find((q) => q.id === firstOpenIssue.questionId)?.questionText
    : undefined;

  const historyToggleButton = !isDesktop ? (
    <button
      type="button"
      onClick={toggleSidebar}
      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-neutral-400 hover:text-white bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 transition-colors cursor-pointer mr-1 group shadow-sm shrink-0"
      title={isSidebarCollapsed ? "Show previous prompts (History)" : "Hide history sidebar"}
    >
      {isSidebarCollapsed ? (
        <PanelLeftOpen className="w-4 h-4 text-copper-400 group-hover:scale-110 transition-transform" />
      ) : (
        <PanelLeftClose className="w-4 h-4 text-neutral-400 group-hover:scale-110 transition-transform" />
      )}
      <span className="text-xs font-mono text-neutral-300">History</span>
    </button>
  ) : null;

  const chatPaneContent = (
    <>
      {/* Header */}
      <div className="flex-none px-3 sm:p-4 py-3 border-b border-white/5 flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2 text-sm font-medium text-gray-300 min-w-0">
          {!isSwapped && !isMobileViewport && historyToggleButton}
          <span className="truncate">Interactive prompt refinement</span>
        </div>
        {!isMobileViewport && (
          <button
            type="button"
            onClick={() => setIsSwapped(!isSwapped)}
            title="Swap Panels"
            aria-label="Swap Panels"
            className="p-1.5 text-gray-400 hover:text-white transition-colors rounded-lg hover:bg-white/5 border border-white/5 flex items-center justify-center cursor-pointer"
          >
            <ArrowLeftRight className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Chat History */}
      <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 sm:py-8 custom-scrollbar space-y-10" data-lenis-prevent="true">
        {chatHistory.map((msg, idx) => (
          <div key={idx}>
            {msg.role === 'user' && msg.content && (
              <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex justify-end">
                <div className="bg-white/5 border border-white/10 text-gray-300 px-5 py-3.5 rounded-3xl rounded-tr-sm max-w-[85%] text-[15px] leading-relaxed shadow-sm">
                  {msg.content}
                </div>
              </motion.div>
            )}
            
            {msg.role === 'ai' && (
              <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex justify-start">
                <div className="flex flex-col gap-4 max-w-[95%]">
                  <div className="text-xs font-mono text-copper-400 font-semibold uppercase tracking-wider">
                    {msg.isRefusal ? 'Bedrock' : idx === 1 ? 'Prompt Synthesized' : 'Prompt Refined'}
                  </div>
                  <div className={cn('text-[15.5px] leading-relaxed text-gray-300', msg.isRefusal && 'ph-no-capture')}>
                    {msg.isRefusal && msg.reason === 'needs_support'
                      ? renderSupportMessage(msg.content || '')
                      : <TypewriterText text={msg.content || ""} />}
                  </div>
                </div>
              </motion.div>
            )}
          </div>
        ))}
        
        {/* Loading State */}
        {isRefining && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex justify-start">
            <div className="flex flex-col gap-4 max-w-[95%]">
              <div className="text-xs font-mono text-copper-400 font-medium">
                Thinking...
              </div>
              <div className="text-[15.5px] leading-relaxed text-gray-300 flex items-center gap-1.5 h-6">
                <motion.div className="w-2 h-2 bg-copper-500 rounded-full" animate={{ y: [0, -5, 0] }} transition={{ duration: 0.6, repeat: Infinity, delay: 0 }} />
                <motion.div className="w-2 h-2 bg-copper-500 rounded-full" animate={{ y: [0, -5, 0] }} transition={{ duration: 0.6, repeat: Infinity, delay: 0.2 }} />
                <motion.div className="w-2 h-2 bg-copper-500 rounded-full" animate={{ y: [0, -5, 0] }} transition={{ duration: 0.6, repeat: Infinity, delay: 0.4 }} />
              </div>
            </div>
          </motion.div>
        )}

        {/* Spacer for bottom input */}
        <div className="h-32"></div>
      </div>

      {/* Bottom Chat Input */}
      <div className="absolute bottom-0 left-0 right-0 p-4 bg-gradient-to-t from-sf-0a0a0a via-sf-0a0a0a to-transparent">
        <RefinementInput
          onSubmit={async (text) => {
            await applyRefinement(text);
          }}
        />
      </div>
    </>
  );

  const docPaneContent = (
    <div className="relative w-full h-full flex flex-col overflow-hidden">
      {/* Document Header */}
      <div className="flex-none px-3 sm:p-4 py-3 border-b border-white/5 bg-transparent flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          {isSwapped && !isMobileViewport && historyToggleButton}
          <div className="font-display font-medium text-white text-[15px]">
            Bedrock App Prompt <span className="font-mono text-xs text-gray-500 ml-1 px-1.5 py-0.5 rounded bg-white/5 border border-white/10">MD</span>
          </div>
        </div>
        
        <div className="flex flex-wrap items-center gap-2">
          <button 
            type="button"
            onClick={() => setIsExportModalOpen(true)}
            className="px-3.5 py-1.5 bg-copper-500/15 border border-copper-500/30 hover:border-copper-500/60 text-copper-300 hover:text-white transition-all rounded-lg text-xs font-semibold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer shadow-sm active:scale-[0.98]"
            title="Export as .cursorrules, CLAUDE.md, Vercel AI SDK, Python, or API payload"
          >
            <Code2 className="w-3.5 h-3.5 text-copper-400" />
            <span>Export Blueprint</span>
          </button>
          <button 
            type="button"
            onClick={handleCopy} 
            className={cn(
              "px-3 py-1.5 border transition-colors rounded-lg text-xs font-semibold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer",
              copied 
                ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300" 
                : "bg-sf-222222 border-white/10 hover:bg-white/10 text-gray-200"
            )}
          >
            {copied ? (
              <>
                <Check className="w-3 h-3 text-emerald-400" />
                <span>Copied!</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3 text-gray-400" />
                <span>Copy</span>
              </>
            )}
          </button>
          <button 
            type="button"
            onClick={handleDownload} 
            className="px-3 py-1.5 bg-sf-222222 border border-white/10 hover:bg-white/10 transition-colors rounded-lg text-xs font-semibold text-gray-200 uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3 h-3 text-gray-400" />
            <span>Download</span>
          </button>
        </div>
      </div>

      {/* Document Content */}
      <div
        ref={promptScrollRef}
        className="flex-1 overflow-y-auto p-4 sm:p-8 custom-scrollbar relative"
        data-lenis-prevent="true"
      >
        <div className="max-w-4xl mx-auto">
          {/* Quality check status notice (D1) */}
          {quality?.status === 'improved' && !dismissedQuality && (
            <div
              role="status"
              className="mb-5 inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-emerald-400/25 bg-emerald-500/10 text-xs font-medium text-emerald-200"
            >
              <Check className="w-3.5 h-3.5" aria-hidden={true} />
              <span>Checked and improved</span>
            </div>
          )}

          {firstOpenIssue && !dismissedQuality && (
            <div
              role="status"
              data-testid="quality-needs-attention"
              className="mb-5 rounded-2xl border border-amber-200/25 bg-stone-950/90 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ph-no-capture"
            >
              <p className="text-sm text-stone-100 leading-snug">
                {firstOpenIssue.section ? (
                  <>
                    One thing to check:{' '}
                    {issueQuestionText
                      ? `your answer about "${issueQuestionText}" may be missing in ${firstOpenIssue.section}.`
                      : `please check ${firstOpenIssue.section}.`}
                  </>
                ) : (
                  'One thing to check: please review your answers against this prompt.'
                )}
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isRefining}
                  onClick={() => {
                    const instruction = issueQuestionText
                      ? `Make sure my answer about "${issueQuestionText}" is clearly included in this section without contradicting any other choice.`
                      : 'Fix the open issue in this section while keeping everything else unchanged.';
                    void applyRefinement(instruction, {
                      section: firstOpenIssue.section,
                      clearQuality: true,
                    });
                  }}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-zinc-950 bg-amber-200 hover:bg-amber-100 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 disabled:opacity-50"
                >
                  Fix it
                </button>
                <button
                  type="button"
                  onClick={() => setDismissedQuality(true)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-400"
                >
                  It&apos;s fine
                </button>
              </div>
            </div>
          )}

          {truncated && (
            <div
              role="status"
              data-testid="truncated-notice"
              className="mb-5 rounded-2xl border border-white/15 bg-white/[0.04] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 text-sm text-zinc-100">
                <Scissors className="w-4 h-4 text-copper-300 shrink-0" aria-hidden={true} />
                <span>This prompt was cut off before the end.</span>
              </div>
              <button
                type="button"
                disabled={isRefining}
                onClick={() =>
                  void applyRefinement(
                    'Make this prompt shorter and complete every section so nothing is cut off. Keep all of my decisions.',
                    { clearTruncated: true }
                  )
                }
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-zinc-950 bg-copper-400 hover:bg-copper-300 transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-300 disabled:opacity-50"
              >
                Shorter version
              </button>
            </div>
          )}

          {/* Undo bar after section edit (D5, zero AI call) */}
          {previousPromptText && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-copper-400/25 bg-copper-500/10 px-3.5 py-2 text-xs text-copper-100">
              <span>
                {highlightedSections.length > 0
                  ? `Updated: ${highlightedSections.join(', ')}`
                  : 'Prompt updated'}
              </span>
              <button
                type="button"
                onClick={handleUndo}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-300"
              >
                <Undo2 className="w-3.5 h-3.5" aria-hidden={true} />
                <span>Undo</span>
              </button>
            </div>
          )}

          {/* Assumptions list (D4): refines the whole prompt so every dependent section stays consistent */}
          <AssumptionsList
            assumptions={assumptions}
            isBusy={isRefining}
            onChangeAssumption={(assumption, newValue) =>
              applyRefinement(
                `Change this decision across the entire prompt: instead of "${assumption.text}", use "${newValue}", and update every section that relies on it consistently.`
              )
            }
          />

          <div
            className={`prose prose-invert prose-copper prose-p:leading-relaxed prose-pre:bg-sf-1a1a1a prose-pre:border prose-pre:border-white/10 prose-headings:font-display transition-opacity duration-300 ${
              isRefining ? 'opacity-30' : 'opacity-100'
            }`}
          >
            <SafeMarkdown
              components={{
                h2: ({ children }) => renderSectionHeading('h2', children),
                h3: ({ children }) => renderSectionHeading('h3', children),
              }}
            >
              {cleanDoc}
            </SafeMarkdown>
          </div>

          {!isDesktop && <RatingBar generationId={generationId} />}
        </div>
      </div>

    </div>
  );

  return (
    <PageTransition className={cn(
      "relative flex flex-col text-white font-sans selection:bg-copper-500/30 overflow-hidden",
      isDesktop ? "h-full" : "h-[calc(100vh-80px)]"
    )}>
      {/* Previous Prompts Sidebar: WEBSITE ONLY (Desktop Workstation uses dedicated History workspace in main Sidebar) */}
      {!isDesktop && (
        <>
          <GeneratorHistorySidebar
            isCollapsed={isSidebarCollapsed}
            onToggleCollapse={toggleSidebar}
            activeId={activeHistoryId}
            onSelectPrompt={handleSelectPrompt}
            onNewPrompt={handleNewPrompt}
          />

          {/* Mobile backdrop overlay */}
          {!isSidebarCollapsed && (
            <div
              onClick={toggleSidebar}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm z-20 md:hidden"
            />
          )}
        </>
      )}

      {/* Main Split Pane Workspace */}
      <div className={cn(
        "w-full h-full flex flex-col transition-all duration-300",
        !isDesktop && !isSidebarCollapsed ? "md:pl-72 lg:pl-76" : ""
      )}>
        {isMobileViewport && (
          <div className="flex-none px-3 py-2.5 border-b border-white/5 bg-sf-0a0a0a flex items-center justify-between gap-2">
            {historyToggleButton ?? <span />}

            <div
              role="tablist"
              aria-label="Result view"
              className="inline-flex items-center p-1 rounded-xl bg-white/[0.04] border border-white/10"
            >
              {(['prompt', 'chat'] as const).map((pane) => {
                const active = mobilePane === pane;
                const label = pane === 'prompt' ? 'Prompt' : 'Chat';
                return (
                  <button
                    key={pane}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setMobilePane(pane)}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                        e.preventDefault();
                        setMobilePane(mobilePane === 'prompt' ? 'chat' : 'prompt');
                      }
                    }}
                    className={cn(
                      "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper-400",
                      active
                        ? "bg-copper-500/20 text-copper-200 border border-copper-400/35 shadow-sm"
                        : "text-neutral-400 hover:text-white border border-transparent"
                    )}
                  >
                    {pane === 'prompt' ? <FileText className="w-3.5 h-3.5" aria-hidden={true} /> : <MessageSquare className="w-3.5 h-3.5" aria-hidden={true} />}
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {isMobileViewport ? (
          <div className={cn("flex-1 min-h-0 flex flex-col relative overflow-hidden", mobilePane === 'prompt' ? "bg-sf-161616" : "bg-sf-0a0a0a")}>
            {mobilePane === 'prompt' ? docPaneContent : chatPaneContent}
          </div>
        ) : (
        /* Split Pane Workspace */
        <PanelGroup orientation="horizontal" className="w-full h-full">
        
        {/* LEFT PANE */}
        <Panel 
          id="left-panel" 
          defaultSize="45%" 
          minSize="30%" 
          maxSize="70%" 
          className="relative overflow-hidden bg-sf-0a0a0a"
        >
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={isSwapped ? "doc" : "chat"}
              initial={{ x: "100%", scale: 0.95, opacity: 0 }}
              animate={{ x: 0, scale: 1, opacity: 1 }}
              exit={{ x: "100%", scale: 0.95, opacity: 0 }}
              transition={{ type: "spring", stiffness: 400, damping: 40 }}
              className={`absolute inset-0 flex flex-col w-full h-full ${isSwapped ? 'bg-sf-161616' : 'bg-sf-0a0a0a'}`}
            >
              {isSwapped ? docPaneContent : chatPaneContent}
            </motion.div>
          </AnimatePresence>
        </Panel>

        {/* RESIZER HANDLE */}
        <PanelResizeHandle className="w-2 bg-sf-0a0a0a border-x border-white/5 flex items-center justify-center hover:bg-copper-500/20 active:bg-copper-500/40 transition-colors cursor-col-resize group z-10 relative">
          <div className="w-1 h-12 bg-white/10 group-hover:bg-copper-500 rounded-full transition-colors" />
        </PanelResizeHandle>

        {/* RIGHT PANE */}
        <Panel 
          id="right-panel" 
          defaultSize="55%" 
          minSize="30%" 
          maxSize="70%" 
          className="relative overflow-hidden bg-sf-161616"
        >
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={isSwapped ? "chat" : "doc"}
              initial={{ x: "-100%", scale: 0.95, opacity: 0 }}
              animate={{ x: 0, scale: 1, opacity: 1 }}
              exit={{ x: "-100%", scale: 0.95, opacity: 0 }}
              transition={{ type: "spring", stiffness: 400, damping: 40 }}
              className={`absolute inset-0 flex flex-col w-full h-full ${isSwapped ? 'bg-sf-0a0a0a' : 'bg-sf-161616'}`}
            >
              {isSwapped ? chatPaneContent : docPaneContent}
            </motion.div>
          </AnimatePresence>
        </Panel>

      </PanelGroup>
        )}
      </div>

      {/* Full Screen PixelCard Loading Overlay for Refinements / Follow-ups */}
      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {isRefining && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[9999] w-screen h-screen flex items-center justify-center bg-black overflow-hidden"
            >
              <PixelCard
                active={true}
                variant="copper"
                gap={12}
                speed={35}
                className="w-full h-full !rounded-none !border-0 !bg-black flex flex-col items-center justify-center relative"
              >
                <div className="relative z-10 flex flex-col items-center justify-center text-center px-4 max-w-lg select-none pointer-events-none">
                  <div className="w-12 h-12 border-2 border-copper-500/30 border-t-copper-400 rounded-full animate-spin drop-shadow-[0_0_15px_rgba(200,168,107,0.5)]"></div>
                  <div className="mt-6 text-white font-display font-medium text-2xl sm:text-3xl tracking-tight drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
                    <EncryptedText
                      text="Applying Refinements"
                      encryptedClassName="text-neutral-500"
                      revealedClassName="text-white"
                      revealDelayMs={35}
                    />
                  </div>
                  <div className="mt-2.5 font-mono text-xs sm:text-sm uppercase tracking-widest drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]">
                    <EncryptedText
                      text="SYNTHESIZING PROMPT CHANGES..."
                      encryptedClassName="text-copper-700/60"
                      revealedClassName="text-copper-400"
                      revealDelayMs={45}
                    />
                  </div>
                </div>
              </PixelCard>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* Export Blueprint Modal */}
      <ExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        promptText={promptText}
        title={currentIdea || 'Bedrock Prompt'}
      />
    </PageTransition>
  );
}
