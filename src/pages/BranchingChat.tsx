import { useCallback, useState, useEffect, useRef, memo } from 'react';
import {
  ReactFlow,
  Background,
  applyNodeChanges,
  applyEdgeChanges,
  addEdge,
  type Node,
  type Edge,
  type NodeChange,
  type EdgeChange,
  type Connection,
  Handle,
  Position,
  BackgroundVariant,
  ConnectionMode,
  ReactFlowProvider,
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  useReactFlow,
  useUpdateNodeInternals,
  type EdgeProps,
  SelectionMode,
  MiniMap,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { PageTransition } from '../components/layout/PageTransition';
import { cn } from '../lib/utils';
import { isDesktopApp } from '../lib/platform';
import { motion, AnimatePresence } from 'framer-motion';
import { AI_AGENTS, AgentIcon } from '../components/ui/RichInput';
import { testPrompt, isRefusalError, saveWorkflow, loadWorkflows, deleteWorkflow } from '../lib/api';
import { openApiKeyModal } from '../lib/apiKeyEvents';
import { showToast } from '../lib/notify';
import { runSandboxedCode } from '../lib/sandboxedCode';
import { isModelKeyConfigured } from '../lib/apiKeysHelper';
import {
  Bot,
  MessageSquareCode,
  Terminal,
  Database,
  GitFork,
  Code2,
  GitMerge,
  ShieldCheck,
  Check,
  Copy,
  CheckCircle2,
  XCircle,
  Plus,
  Search,
  Trash2,
  ArrowLeft,
  Clock,
  FolderOpen,
  ChevronRight,
  X,
  LayoutGrid,
  List,
  RefreshCw,
  Lock,
  MousePointer,
  Hand,
  Maximize2,
  HelpCircle,
  StickyNote,
} from 'lucide-react';
import { useUserProfile } from '../lib/useUserProfile';
import { TIER_LIMITS, normalizeTier, isModelAllowedForTier, getModelRequiredTier } from '../lib/subscriptionTiers';
import { UpgradeModal } from '../components/ui/UpgradeModal';
import { getActiveModelSettings } from '../lib/appSettings';
import { NodePalette } from '../components/branching/NodePalette';
import { NoteNode } from '../components/branching/NoteNode';
import type { NoteColor } from '../components/branching/noteColors';
import { StartHere } from '../components/branching/StartHere';
import { GuidedTour } from '../components/branching/GuidedTour';
import { hasSeenTour, markTourSeen } from '../components/branching/tourState';
import { Confetti, MissionsPanel } from '../components/branching/Missions';
import { useMissions } from '../components/branching/useMissions';
import { largestConnectedGroup } from '../components/branching/missionList';
import { BranchingTopBar } from '../components/branching/BranchingTopBar';
import { ResultInspector } from '../components/branching/ResultInspector';
import { INSPECT_EVENT, requestInspect } from '../components/branching/inspectEvents';
import { ErrorHelp } from '../components/branching/ErrorHelp';
import { BEGINNER_TEMPLATES, EXTRACT_LIST_CODE, STARTER_TEMPLATE_ID, type BranchingTemplate } from '../components/branching/beginnerTemplates';
import { emptyHistory, recordStep, undoStep, redoStep, structureKey, carryRuntimeFields, type HistoryState, type GraphSnapshot } from '../components/branching/history';
import { autoArrange } from '../components/branching/layout';
import { getCatalogEntry } from '../components/branching/nodeCatalog';
import { buildWorkflowFile, workflowFileName } from '../components/branching/workflowFile';
import { V2_NODE_CONFIG, v2Defaults, isV2NodeType, needsEngine, v2ShapeClasses, v2HeaderClasses, v2FooterClasses, engineTierFor, usesAI } from '../components/branching/nodeTypesV2';
import { NodeBodyV2, SwitchHandles } from '../components/branching/NodeBodyV2';
import { NodeSettingsV2, ConditionRulesV2, PromptJsonToggle } from '../components/branching/NodeSettingsV2';
import { RunStateContext, useRunState, ENGINE_RUN_EVENT, requestEngineRun } from '../components/branching/runState';
import { useWorkflowRunner, type RunMode } from '../components/branching/useWorkflowRunner';
import { useAskDialog } from '../components/branching/AskDialog';
import { RunButtons, DoctorChip, DoctorPanel, StepCard } from '../components/branching/RunControls';
import { ResultBadges, ResultNotes } from '../components/branching/ResultBadges';
import { describeRun } from '../components/branching/runMapping';
import { validateGraph, estimateAiCalls, type GraphIssue, type NodeResult, type ConditionGroup, type SwitchCase, type ArrayOp, type EngineDeps, type RunSummary, type WorkflowGraph } from '../lib/workflowEngine';
import { safeRegexTest } from '../lib/workflowEngine/safeRegex';
import { workflowApi } from '../lib/workflowApi';
import { BuildForMeDialog, CloudButtons, ExplainDialog, HistoryDialog, ShareDialog, SharedWorkflowDialog, StatsStrip, type CloudFeature } from '../components/branching/CloudPanels';
import { useWorkflowStats, type CanvasWorkflow } from '../components/branching/cloudHelpers';
import { useSearchParams } from 'react-router-dom';
import { RECIPE_TEMPLATES, TEMPLATE_LEVELS, levelOf, planFit, stepCount, type TemplateLevel } from '../components/branching/recipeTemplates';
import { TemplateThumb } from '../components/branching/TemplateThumb';

const NODE_CONFIG = {
  system: { 
    title: 'System Persona', 
    desc: 'Sets authoritative persona & behavioral rules', 
    tag: 'SYS', 
    color: 'text-blue-400', 
    bg: 'bg-blue-500/10',
    border: 'border-blue-500/30',
    hoverBorder: 'hover:border-blue-500/60',
    icon: Bot,
    paletteShape: 'rounded-t-xl rounded-b-xs'
  },
  prompt: { 
    title: 'User Prompt', 
    desc: 'Core driver with dynamic variable templating', 
    tag: 'PROMPT', 
    color: 'text-copper-400', 
    bg: 'bg-copper-500/10',
    border: 'border-copper-500/30',
    hoverBorder: 'hover:border-copper-500/60',
    icon: MessageSquareCode,
    paletteShape: 'rounded-xl rounded-bl-xs'
  },
  output: { 
    title: 'Terminal Output', 
    desc: 'CRT screen for validation, inspection & export', 
    tag: 'OUT', 
    color: 'text-emerald-400', 
    bg: 'bg-emerald-500/10',
    border: 'border-emerald-500/40',
    hoverBorder: 'hover:border-emerald-500/70',
    icon: Terminal,
    paletteShape: 'rounded-full'
  },
  data: { 
    title: 'Data Store', 
    desc: 'Injects structured JSON, documents & key-values', 
    tag: 'DATA', 
    color: 'text-purple-400', 
    bg: 'bg-purple-500/10',
    border: 'border-purple-500/30',
    hoverBorder: 'hover:border-purple-500/60',
    icon: Database,
    paletteShape: 'rounded-tl-xl rounded-br-xl rounded-tr-xs rounded-bl-xs'
  },
  condition: { 
    title: 'Branch Condition', 
    desc: 'Decision router branching to TRUE or FALSE', 
    tag: 'BRANCH', 
    color: 'text-amber-400', 
    bg: 'bg-amber-500/10',
    border: 'border-amber-500/40',
    hoverBorder: 'hover:border-amber-500/70',
    icon: GitFork,
    paletteShape: 'rotate-45 scale-75 rounded-xs'
  },
  code: { 
    title: 'Transform Script', 
    desc: 'Runs JavaScript snippets on upstream inputs', 
    tag: 'CODE', 
    color: 'text-rose-400', 
    bg: 'bg-rose-500/10',
    border: 'border-rose-500/30',
    hoverBorder: 'hover:border-rose-500/60',
    icon: Code2,
    paletteShape: 'border-l-2 border-l-rose-500 rounded-tr-md rounded-b-md'
  },
  merge: { 
    title: 'Merge Aggregator', 
    desc: 'Combines multiple upstream streams into one', 
    tag: 'MERGE', 
    color: 'text-teal-400', 
    bg: 'bg-teal-500/10',
    border: 'border-teal-500/30',
    hoverBorder: 'hover:border-teal-500/60',
    icon: GitMerge,
    paletteShape: 'rounded-l-xl rounded-r-xs'
  },
  evaluation: { 
    title: 'Quality Judge', 
    desc: 'Automated AI evaluator scoring on a 0-100 rubric', 
    tag: 'EVAL', 
    color: 'text-indigo-400', 
    bg: 'bg-indigo-500/10',
    border: 'border-indigo-500/35',
    hoverBorder: 'hover:border-indigo-500/65',
    icon: ShieldCheck,
    paletteShape: 'rounded-t-xs rounded-b-xl'
  },
  note: {
    title: 'Sticky Note',
    desc: 'A comment on the canvas. Never runs, not counted in your node limit',
    tag: 'NOTE',
    color: 'text-yellow-300',
    bg: 'bg-yellow-500/10',
    border: 'border-yellow-400/35',
    hoverBorder: 'hover:border-yellow-400/65',
    icon: StickyNote,
    paletteShape: 'rounded-md rotate-2'
  },
  // Branching v2: switch, forEach, arrayTools, jsonPick, variable, askInput (src/components/branching/nodeTypesV2.ts)
  ...V2_NODE_CONFIG,
};

const SYSTEM_PERSONAS = [
  { id: 'architect', name: 'Software Architect', desc: 'You are a Senior AI & Software Architect. Provide robust, clean, scalable architectures with strict type safety and best practices.' },
  { id: 'reviewer', name: 'Code Reviewer', desc: 'You are a strict Senior Code Reviewer. Audit for performance bottlenecks, edge cases, vulnerabilities, and code smell.' },
  { id: 'writer', name: 'Creative Writer', desc: 'You are a world-class copywriter and storyteller. Produce clear, persuasive, and evocative explanations.' },
  { id: 'json_bot', name: 'Strict JSON Formatter', desc: 'You are a strict data formatting engine. Output valid parseable JSON conforming exactly to the requested schema. No conversational prose.' },
  { id: 'concise', name: 'Concise Assistant', desc: 'Be extremely concise. Answer directly in bullet points without introductory greetings or polite closing remarks.' }
];

const DATA_PRESETS = [
  {
    id: 'user_profile',
    name: 'User Profile Context',
    data: JSON.stringify({ userId: 'usr_9421', tier: 'enterprise', role: 'architect', permissions: ['ai.invoke', 'pipeline.deploy'] }, null, 2)
  },
  {
    id: 'api_mock',
    name: 'API Mock Data',
    data: JSON.stringify({ status: 200, count: 2, items: [{ id: 'res_1', title: 'Neural Branching' }, { id: 'res_2', title: 'Vector Store' }] }, null, 2)
  },
  {
    id: 'pipeline_config',
    name: 'Pipeline Config',
    data: JSON.stringify({ environment: 'production', region: 'us-east-1', timeoutMs: 5000, maxRetries: 3 }, null, 2)
  }
];

// Code nodes run JavaScript in a locked sandbox (src/lib/sandboxedCode.ts). Still ask once per session,
// because workflows can be imported or shared and may contain code the user did not write.
let codeNodeRunApproved = false;

const CODE_TEMPLATES = [
  { id: 'uppercase', name: 'To Uppercase', code: '// Convert upstream text to uppercase\nreturn input.trim().toUpperCase();' },
  { id: 'json_parse', name: 'Parse & Format JSON', code: '// Pretty-print valid JSON or return original\ntry {\n  const obj = JSON.parse(input);\n  return JSON.stringify(obj, null, 2);\n} catch (e) {\n  return input;\n}' },
  { id: 'word_count', name: 'Word Counter', code: '// Calculate input statistics\nconst count = input.trim().split(/\\s+/).filter(Boolean).length;\nreturn `[Metrics]\\nWord Count: ${count}\\nLength: ${input.length} chars\\n\\n${input}`;' },
  { id: 'extract_code', name: 'Extract Code Blocks', code: '// Extract code from markdown fences\nconst match = input.match(/```(?:[a-z]*)\\n([\\s\\S]*?)```/i);\nreturn match ? match[1].trim() : input;' },
  { id: 'extract_list', name: 'Extract List (checklist)', code: EXTRACT_LIST_CODE }
];

const EVAL_CRITERIA = [
  { id: 'accuracy', name: 'Accuracy & Reliability' },
  { id: 'clarity', name: 'Clarity & Concise Tone' },
  { id: 'code_quality', name: 'Code Quality & Safety' },
  { id: 'guardrails', name: 'Policy & Guardrails' }
];

const MERGE_STRATEGIES = [
  { id: 'concat', name: 'Concatenate with Divider (---)' },
  { id: 'bullets', name: 'Bulleted Streams List' },
  { id: 'json', name: 'JSON Array Payload' },
  { id: 'synthesize', name: 'AI Synthesize & Summarize' }
];

export type PromptNodeData = {
  title: string;
  description: string;
  agentId: string;
  modelId: string;
  status: 'idle' | 'running' | 'success' | 'error';
  nodeType: keyof typeof NODE_CONFIG;
  output?: string;
  systemPersona?: string;
  dataPayload?: string;
  dataMode?: 'json' | 'kv';
  conditionRule?: 'contains' | 'not_contains' | 'length_gt' | 'regex';
  conditionValue?: string;
  conditionResult?: boolean;
  codeScript?: string;
  mergeStrategy?: 'concat' | 'bullets' | 'json' | 'synthesize';
  evalCriteria?: string;
  evalScore?: number;
  evalCritique?: string;
  outputFormat?: 'markdown' | 'text' | 'json';
  noteText?: string;
  noteColor?: NoteColor;
  // Branching v2 fields (src/lib/workflowEngine/types.ts)
  conditionGroup?: ConditionGroup;
  switchField?: string;
  switchCases?: SwitchCase[];
  forEachMode?: 'template' | 'ai';
  forEachTemplate?: string;
  forEachMaxItems?: number;
  arrayOp?: ArrayOp;
  arrayArg?: string;
  jsonPath?: string;
  jsonFallback?: string;
  variableName?: string;
  askQuestion?: string;
  askDefault?: string;
  responseFormat?: 'text' | 'json';
  /** Last result from the workflow engine (Run all, step mode, new node types) */
  result?: NodeResult;
};

const CODE_RUN_CONFIRM_TEXT =
  'This workflow contains a Code node. It runs custom JavaScript in a locked sandbox with no access to your account or saved keys.\n\n' +
  'Only continue if you wrote this code or trust where the workflow came from.\n\n' +
  'Run it?';

// Custom Edge with Delete Button
const DeletableEdge = ({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style = {},
  markerEnd,
  selected,
  source,
  target,
}: EdgeProps) => {
  const { setEdges } = useReactFlow();
  const run = useRunState();
  const srcRun = run.nodes[source];
  const tgtRun = run.nodes[target];
  const flow = tgtRun === 'skipped' ? 'skipped' : srcRun === 'done' && tgtRun === 'running' ? 'flowing' : srcRun === 'done' && (tgtRun === 'done' || tgtRun === 'error') ? 'done' : null;
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const onEdgeClick = () => {
    setEdges((edges) => edges.filter((e) => e.id !== id));
  };

  return (
    <>
      <BaseEdge
        path={edgePath}
        markerEnd={markerEnd}
        className={flow ? `branch-edge-${flow}` : undefined}
        style={{
          ...style,
          strokeWidth: selected || flow === 'flowing' ? 3 : 2,
          stroke: selected ? '#ff9b71' : flow === 'flowing' || flow === 'done' ? 'rgb(var(--copper-400))' : '#fff',
          ...(flow === 'skipped' ? { opacity: 0.18 } : {}),
        }}
      />
      <EdgeLabelRenderer>
        <div
          style={{
            position: 'absolute',
            transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            pointerEvents: 'all',
          }}
          className="nodrag nopan"
        >
          <button
            className="w-5 h-5 flex items-center justify-center bg-sf-1a1a1a border border-white/20 rounded-full text-gray-400 hover:text-red-400 hover:border-red-400/50 hover:bg-red-500/10 transition-colors shadow-lg font-mono text-xs leading-none"
            onClick={onEdgeClick}
            title="Delete Connection"
          >
            ×
          </button>
        </div>
      </EdgeLabelRenderer>
    </>
  );
};

// Generic Node component with Unique Shapes and Specialized Roles
const GenericNode = memo(({ id, data, selected }: { id: string, data: PromptNodeData, selected: boolean }) => {
  const { setNodes, getNodes, getEdges } = useReactFlow();
  const updateNodeInternals = useUpdateNodeInternals();
  const [copied, setCopied] = useState(false);
  
  const agent = AI_AGENTS.find(a => a.id === data.agentId) || AI_AGENTS[0];
  const model = agent.models.find(m => m.id === data.modelId) || agent.models[0];
  const config = NODE_CONFIG[data.nodeType] || NODE_CONFIG.prompt;
  const IconComponent = config.icon;
  const runVisual = useRunState();
  const runRing = runVisual.nodes[id];
  const isNextStep = runVisual.nextStepId === id;

  useEffect(() => {
    updateNodeInternals(id);
  }, [id, data.nodeType, updateNodeInternals]);

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRun = async () => {
    // Branching v2: the new node types, smart rules, JSON answers, {{vars.x}} and anything after a Switch run
    // through the workflow engine (the page's runner checks keys, plan models and code consent first)
    const afterSwitch = getEdges().some(e => e.target === id && (getNodes().find(n => n.id === e.source)?.data as PromptNodeData | undefined)?.nodeType === 'switch');
    if (needsEngine(data) || afterSwitch || /{{\s*(vars|node)\./.test(data.description || '')) {
      requestEngineRun(id, 'only');
      return;
    }
    if (isDesktopApp() && (data.nodeType === 'prompt' || data.nodeType === 'evaluation' || (data.nodeType === 'merge' && data.mergeStrategy === 'synthesize'))) {
      if (!isModelKeyConfigured(data.modelId, data.agentId)) {
        openApiKeyModal({
          modelId: data.modelId,
          agentId: data.agentId,
          modelName: model?.name || data.modelId,
          errorMessage: `Please configure your API key for ${model?.name || data.modelId} before running this pipeline node.`
        });
        return;
      }
    }

    setNodes(nodes => nodes.map(n => n.id === id ? { ...n, data: { ...n.data, status: 'running', output: undefined, result: undefined } } : n));
    
    try {
      const edges = getEdges();
      const allNodes = getNodes() as Node<PromptNodeData>[];
      
      const incomingEdges = edges.filter(e => e.target === id);
      
      // Filter out edges originating from inactive condition branches
      const activeIncomingEdges = incomingEdges.filter(e => {
        const sourceNode = allNodes.find(n => n.id === e.source);
        if (!sourceNode || sourceNode.data.nodeType !== 'condition') return true;
        if (sourceNode.data.conditionResult === undefined) return true;
        if (e.sourceHandle === 'true' && !sourceNode.data.conditionResult) return false;
        if (e.sourceHandle === 'false' && sourceNode.data.conditionResult) return false;
        return true;
      });

      // If all incoming edges were disabled by upstream conditions, mark as skipped
      if (incomingEdges.length > 0 && activeIncomingEdges.length === 0) {
        setNodes(nodes => nodes.map(n => n.id === id ? { 
          ...n, 
          data: { 
            ...n.data, 
            status: 'idle', 
            output: '[Branch Skipped: Condition criteria was not met]' 
          } 
        } : n));
        return;
      }

      const parentNodes = activeIncomingEdges
        .map(e => allNodes.find(n => n.id === e.source))
        .filter(Boolean) as Node<PromptNodeData>[];
      
      // Separate system personas from operational data/prompts
      const sysNodes = parentNodes.filter(p => p.data.nodeType === 'system');
      const nonSysNodes = parentNodes.filter(p => p.data.nodeType !== 'system');

      const sysPrompt = sysNodes
        .map(p => p.data.output || p.data.description)
        .filter(Boolean)
        .join('\n\n');

      const upstreamText = nonSysNodes
        .map(p => p.data.output || p.data.description || p.data.title)
        .filter(Boolean)
        .join('\n\n');

      let outputResult = '';
      let extraData: Partial<PromptNodeData> = {};

      switch (data.nodeType) {
        case 'system': {
          outputResult = data.description || 'System persona active.';
          break;
        }

        case 'data': {
          const payload = data.dataPayload || data.description;
          try {
            const parsed = JSON.parse(payload);
            outputResult = JSON.stringify(parsed, null, 2);
          } catch {
            outputResult = payload;
          }
          break;
        }

        case 'code': {
          const script = data.codeScript || 'return input;';
          if (!codeNodeRunApproved) {
            const ok = window.confirm(
              'This workflow contains a Code node. It runs custom JavaScript in a locked sandbox with no access to your account or saved keys.\n\n' +
              'Only continue if you wrote this code or trust where the workflow came from.\n\n' +
              'Run it?'
            );
            if (!ok) {
              throw new Error('Code node was not run because you chose not to allow custom code.');
            }
            codeNodeRunApproved = true;
          }
          try {
            // Runs in a sandboxed frame with no access to this page, its storage or tokens
            outputResult = await runSandboxedCode(script, upstreamText || data.description);
          } catch (err: any) {
            throw new Error(`Code execution error: ${err.message}`);
          }
          break;
        }

        case 'condition': {
          const rule = data.conditionRule || 'contains';
          const targetVal = (data.conditionValue || '').trim().toLowerCase();
          const testText = (upstreamText || data.description).toLowerCase();
          
          let passed = false;
          if (rule === 'contains') {
            passed = testText.includes(targetVal);
          } else if (rule === 'not_contains') {
            passed = !testText.includes(targetVal);
          } else if (rule === 'length_gt') {
            passed = testText.length > (parseInt(targetVal, 10) || 0);
          } else if (rule === 'regex') {
            try {
              const re = new RegExp(targetVal, 'i');
              passed = re.test(testText);
            } catch {
              passed = false;
            }
          }
          extraData.conditionResult = passed;
          // Forward upstream data to downstream nodes, preserving payload
          outputResult = upstreamText || data.description || (passed ? 'Condition Passed' : 'Condition Failed');
          break;
        }

        case 'merge': {
          const strategy = data.mergeStrategy || 'concat';
          if (strategy === 'concat') {
            outputResult = nonSysNodes.map(p => `--- Source: ${p.data.title} ---\n${p.data.output || p.data.description}`).join('\n\n');
          } else if (strategy === 'bullets') {
            outputResult = nonSysNodes.map(p => `• [${p.data.title}]: ${p.data.output || p.data.description}`).join('\n');
          } else if (strategy === 'json') {
            outputResult = JSON.stringify(nonSysNodes.map(p => ({ source: p.data.title, content: p.data.output || p.data.description })), null, 2);
          } else if (strategy === 'synthesize') {
            const synthesisPrompt = `Synthesize and unify these ${nonSysNodes.length} workflow branches into a coherent output:\n\n${upstreamText}`;
            outputResult = await testPrompt(data.modelId, 'You are an expert synthesizer. Merge all context into a single coherent output.', synthesisPrompt);
          }
          break;
        }

        case 'evaluation': {
          const criteriaLabel = EVAL_CRITERIA.find(c => c.id === data.evalCriteria)?.name || 'Factual Accuracy & Reliability';
          const evalPrompt = `You are an expert AI Judge. Grade the following output strictly based on: "${criteriaLabel}".
Provide your evaluation in this EXACT format:
SCORE: [number between 0 and 100]
FEEDBACK: [1 to 2 sentences explaining the grade]

Content to evaluate:
${upstreamText || data.description}`;

          const rawEval = await testPrompt(data.modelId, 'You are an objective AI evaluator.', evalPrompt);
          const scoreMatch = rawEval.match(/SCORE:\s*(\d+)/i);
          const score = scoreMatch ? parseInt(scoreMatch[1], 10) : 88;
          const feedbackMatch = rawEval.match(/FEEDBACK:\s*([\s\S]+)/i);
          const critique = feedbackMatch ? feedbackMatch[1].trim() : rawEval;

          extraData.evalScore = Math.min(100, Math.max(0, score));
          extraData.evalCritique = critique;
          outputResult = `Score: ${extraData.evalScore}/100\nFeedback: ${critique}`;
          break;
        }

        case 'output': {
          outputResult = upstreamText || data.description || 'Terminal ready. Run upstream nodes to feed output.';
          break;
        }

        case 'prompt':
        default: {
          let resolvedPrompt = data.description || data.title;
          
          // Interpolate template variables {{var}} or {{nodeTitle}}
          for (const p of nonSysNodes) {
            const val = p.data.output || p.data.description || '';
            resolvedPrompt = resolvedPrompt.replace(new RegExp(`{{\\s*${p.id}\\s*}}`, 'gi'), val);
            const slug = p.data.title.toLowerCase().replace(/[^a-z0-9_]/g, '_');
            resolvedPrompt = resolvedPrompt.replace(new RegExp(`{{\\s*${slug}\\s*}}`, 'gi'), val);
            p.data.title.split(/[\s_-]+/).forEach(word => {
              if (word.length > 2) {
                resolvedPrompt = resolvedPrompt.replace(new RegExp(`{{\\s*${word}\\s*}}`, 'gi'), val);
              }
            });
          }

          // If upstream context exists and was not explicitly templated via {{var}}, provide it as input context
          let finalUserPrompt = resolvedPrompt;
          if (upstreamText && !data.description.includes('{{')) {
            finalUserPrompt = `[Upstream Input Context]\n${upstreamText}\n\n[Instruction]\n${resolvedPrompt}`;
          }

          outputResult = await testPrompt(data.modelId, sysPrompt, finalUserPrompt, (token) => {
            setNodes(nodes => nodes.map(n => n.id === id ? {
              ...n,
              data: {
                ...n.data,
                output: (n.data.output || '') + token,
              }
            } : n));
          });
          break;
        }
      }
      
      setNodes(nodes => nodes.map(n => n.id === id ? { 
        ...n, 
        data: { 
          ...n.data, 
          ...extraData, 
          status: 'success', 
          output: outputResult 
        } 
      } : n));
    } catch (err: any) {
      console.error(err);
      const msg = err?.message || 'Execution failed';
      if (isRefusalError(err)) {
        setNodes(nodes => nodes.map(n => n.id === id ? {
          ...n,
          data: {
            ...n.data,
            status: 'error',
            output: msg,
            result: {
              kind: 'text',
              text: msg,
              error: { code: 'CONTENT_REFUSED', message: msg, hint: 'Edit the step text and try again.' },
              meta: { nodeId: id, nodeType: String(n.data.nodeType || 'prompt'), startedAt: new Date().toISOString(), durationMs: 0, aiCalls: 1 },
            },
          }
        } : n));
      } else {
        setNodes(nodes => nodes.map(n => n.id === id ? { ...n, data: { ...n.data, status: 'error', output: msg } } : n));
      }
    }
  };

  const detectedVars = Array.from(new Set((data.description.match(/{{\s*([a-zA-Z0-9_]+)\s*}}/g) || []).map(v => v.replace(/[{}]/g, ''))));

  const getShapeClasses = () => {
    switch (data.nodeType) {
      case 'system':
        return cn(
          "w-[290px] rounded-t-[28px] rounded-b-xl border bg-gradient-to-b from-[#101624]/95 via-sf-0e121b/95 to-sf-0b0e14/95",
          selected ? "border-blue-400 shadow-[0_0_35px_rgba(59,130,246,0.35)] ring-1 ring-blue-400/50" : "border-blue-500/30 hover:border-blue-500/60 shadow-[0_4px_25px_rgba(59,130,246,0.12)]"
        );
      case 'prompt':
        return cn(
          "w-[290px] rounded-2xl rounded-bl-xs border bg-gradient-to-b from-[#211612]/95 via-sf-181210/95 to-sf-120f0d/95",
          selected ? "border-copper-400 shadow-[0_0_35px_rgba(255,155,113,0.35)] ring-1 ring-copper-400/50" : "border-copper-500/35 hover:border-copper-500/65 shadow-[0_4px_25px_rgba(255,155,113,0.15)]"
        );
      case 'output':
        return cn(
          "w-[300px] rounded-2xl border-2 bg-gradient-to-b from-sf-0b1712/95 via-sf-08120e/95 to-sf-050b08/95",
          selected ? "border-emerald-400 shadow-[0_0_35px_rgba(16,185,129,0.35)] ring-1 ring-emerald-400/50" : "border-emerald-500/40 hover:border-emerald-500/70 shadow-[0_0_25px_rgba(16,185,129,0.16)]"
        );
      case 'data':
        return cn(
          "w-[290px] rounded-tl-2xl rounded-br-2xl rounded-tr-md rounded-bl-md border bg-gradient-to-br from-[#1b1126]/95 via-[#140e1d]/95 to-sf-0d0914/95",
          selected ? "border-purple-400 shadow-[0_0_35px_rgba(168,85,247,0.35)] ring-1 ring-purple-400/50" : "border-purple-500/30 hover:border-purple-500/60 shadow-[0_4px_25px_rgba(168,85,247,0.14)]"
        );
      case 'condition':
        return cn(
          "w-[300px] rounded-xl border relative bg-gradient-to-b from-[#20180d]/95 via-sf-171109/95 to-sf-110d06/95",
          selected ? "border-amber-400 shadow-[0_0_35px_rgba(245,158,11,0.35)] ring-1 ring-amber-400/50" : "border-amber-500/40 hover:border-amber-500/70 shadow-[0_4px_25px_rgba(245,158,11,0.15)]"
        );
      case 'code':
        return cn(
          "w-[300px] rounded-tr-xl rounded-b-xl rounded-tl-none border-l-4 border-l-rose-500 border-t border-r border-b bg-sf-0e1014/95",
          selected ? "border-rose-400 shadow-[0_0_35px_rgba(244,63,94,0.35)] ring-1 ring-rose-400/50" : "border-rose-500/30 hover:border-rose-500/60 shadow-[0_4px_25px_rgba(244,63,94,0.14)]"
        );
      case 'merge':
        return cn(
          "w-[290px] rounded-l-3xl rounded-r-lg border bg-gradient-to-r from-teal-950/40 via-sf-0e1818/95 to-sf-101417/95",
          selected ? "border-teal-400 shadow-[0_0_35px_rgba(20,184,166,0.35)] ring-1 ring-teal-400/50" : "border-teal-500/30 hover:border-teal-500/60 shadow-[0_4px_25px_rgba(20,184,166,0.14)]"
        );
      case 'evaluation':
        return cn(
          "w-[290px] rounded-t-xl rounded-b-[36px] border bg-gradient-to-b from-[#181335]/95 via-[#120f26]/95 to-[#0b0818]/95",
          selected ? "border-indigo-400 shadow-[0_0_40px_rgba(99,102,241,0.35)] ring-1 ring-indigo-400/50" : "border-indigo-500/35 hover:border-indigo-500/65 shadow-[0_4px_30px_rgba(99,102,241,0.2)]"
        );
      default:
        return v2ShapeClasses(data.nodeType, selected) ?? "w-[280px] rounded-xl border bg-sf-1a1a1a/95 border-white/10";
    }
  };

  if (data.nodeType === 'note') {
    return (
      <NoteNode
        data={data}
        selected={selected}
        onChange={(patch) => setNodes(nodes => nodes.map(n => n.id === id ? { ...n, data: { ...n.data, ...patch } } : n))}
      />
    );
  }

  return (
    <div
      className={cn(
        "relative flex flex-col backdrop-blur-xl transition-[border-color,box-shadow,background-color] duration-150 shadow-2xl group select-none",
        getShapeClasses(),
        runRing && `branch-run-${runRing}`,
        isNextStep && 'branch-run-next'
      )}
    >
      {/* Handles */}
      {data.nodeType === 'condition' ? (
        <>
          <Handle
            type="target"
            id="left"
            position={Position.Left}
            className="!w-3 !h-3 !bg-sf-121417 !border-2 !border-zinc-400 hover:!border-amber-400 hover:!bg-amber-500/20 transition-all cursor-crosshair z-30"
          />
          <Handle
            type="target"
            id="top"
            position={Position.Top}
            className="!w-3 !h-3 !bg-sf-121417 !border-2 !border-zinc-400 hover:!border-amber-400 hover:!bg-amber-500/20 transition-all cursor-crosshair z-30"
          />
          <Handle
            type="source"
            id="true"
            position={Position.Right}
            style={{ top: '35%' }}
            className="!w-3 !h-3 !bg-[#062615] !border-2 !border-emerald-400 hover:!bg-emerald-400 hover:scale-125 transition-all cursor-crosshair z-30"
          />
          <Handle
            type="source"
            id="false"
            position={Position.Right}
            style={{ top: '70%' }}
            className="!w-3 !h-3 !bg-[#2a0b12] !border-2 !border-rose-400 hover:!bg-rose-400 hover:scale-125 transition-all cursor-crosshair z-30"
          />
          <Handle
            type="source"
            id="bottom"
            position={Position.Bottom}
            className="!w-3 !h-3 !bg-sf-121417 !border-2 !border-zinc-400 hover:!border-amber-400 hover:!bg-amber-500/20 transition-all cursor-crosshair z-30"
          />
        </>
      ) : data.nodeType === 'switch' ? (
        <SwitchHandles id={id} cases={data.switchCases ?? []} />
      ) : data.nodeType === 'merge' ? (
        <>
          <Handle
            type="target"
            id="in-1"
            position={Position.Left}
            style={{ top: '35%' }}
            className="!w-3 !h-3 !bg-[#0b2424] !border-2 !border-teal-400 hover:scale-125 transition-all cursor-crosshair z-30"
          />
          <Handle
            type="target"
            id="in-2"
            position={Position.Left}
            style={{ top: '70%' }}
            className="!w-3 !h-3 !bg-[#0b2424] !border-2 !border-teal-400 hover:scale-125 transition-all cursor-crosshair z-30"
          />
          <Handle
            type="target"
            id="top"
            position={Position.Top}
            className="!w-3 !h-3 !bg-sf-121417 !border-2 !border-zinc-400 hover:!border-teal-400 hover:!bg-teal-500/20 transition-all cursor-crosshair z-30"
          />
          <Handle
            type="source"
            id="right"
            position={Position.Right}
            className="!w-3 !h-3 !bg-sf-121417 !border-2 !border-teal-400 hover:!bg-teal-400 hover:scale-125 transition-all cursor-crosshair z-30"
          />
          <Handle
            type="source"
            id="bottom"
            position={Position.Bottom}
            className="!w-3 !h-3 !bg-sf-121417 !border-2 !border-zinc-400 hover:!border-teal-400 hover:!bg-teal-500/20 transition-all cursor-crosshair z-30"
          />
        </>
      ) : (
        <>
          <Handle
            type="target"
            id="left"
            position={Position.Left}
            className="!w-3 !h-3 !bg-sf-121417 !border-2 !border-zinc-400 hover:!border-copper-400 hover:!bg-copper-500/20 transition-all cursor-crosshair z-30"
          />
          <Handle
            type="target"
            id="top"
            position={Position.Top}
            className="!w-3 !h-3 !bg-sf-121417 !border-2 !border-zinc-400 hover:!border-copper-400 hover:!bg-copper-500/20 transition-all cursor-crosshair z-30"
          />
          <Handle
            type="source"
            id="right"
            position={Position.Right}
            className="!w-3 !h-3 !bg-sf-121417 !border-2 !border-zinc-400 hover:!border-copper-400 hover:!bg-copper-500/20 transition-all cursor-crosshair z-30"
          />
          <Handle
            type="source"
            id="bottom"
            position={Position.Bottom}
            className="!w-3 !h-3 !bg-sf-121417 !border-2 !border-zinc-400 hover:!border-copper-400 hover:!bg-copper-500/20 transition-all cursor-crosshair z-30"
          />
        </>
      )}

      {/* NODE HEADER */}
      <div className={cn(
        "flex items-center justify-between px-3 py-2 border-b",
        data.nodeType === 'system' && "rounded-t-[27px] bg-gradient-to-b from-blue-500/20 via-blue-500/5 to-transparent border-blue-500/20",
        data.nodeType === 'prompt' && "rounded-t-2xl bg-copper-500/10 border-copper-500/20",
        data.nodeType === 'output' && "rounded-t-xl bg-emerald-500/15 border-emerald-500/30",
        data.nodeType === 'data' && "rounded-tl-2xl rounded-tr-md bg-purple-500/10 border-purple-500/20",
        data.nodeType === 'condition' && "rounded-t-xl bg-amber-500/15 border-amber-500/20",
        data.nodeType === 'code' && "rounded-tr-xl bg-rose-500/10 border-rose-500/20",
        data.nodeType === 'merge' && "rounded-tl-3xl rounded-tr-lg bg-teal-500/15 border-teal-500/20",
        data.nodeType === 'evaluation' && "rounded-t-xl bg-indigo-500/15 border-indigo-500/25",
        v2HeaderClasses(data.nodeType)
      )}>
        <div className="flex items-center gap-2">
          <span className={cn("font-mono text-[9px] font-bold px-1.5 py-0.5 rounded bg-black/50 border border-white/10 flex items-center gap-1", config.color)}>
            <IconComponent className="w-3 h-3" />
            {config.tag}
          </span>
          <span className="text-[11px] font-semibold tracking-wide uppercase text-white/80">
            {config.title}
          </span>
        </div>

        {data.nodeType === 'output' ? (
          <span className="text-[9px] font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/30 uppercase">
            CRT TERMINAL
          </span>
        ) : data.nodeType === 'code' ? (
          <span className="text-[9px] font-mono text-rose-400 bg-rose-500/10 px-2 py-0.5 rounded border border-rose-500/30 uppercase">
            JS RUNNER
          </span>
        ) : data.nodeType === 'data' ? (
          <span className="text-[9px] font-mono text-purple-400 bg-purple-500/10 px-2 py-0.5 rounded border border-purple-500/30 uppercase">
            {data.dataMode === 'kv' ? 'KV STORE' : 'JSON STORE'}
          </span>
        ) : data.nodeType === 'condition' ? (
          <span className="text-[9px] font-mono text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/30 uppercase">
            IF / ELSE
          </span>
        ) : isV2NodeType(data.nodeType) && !(data.nodeType === 'forEach' && data.forEachMode === 'ai') ? (
          <span className={cn("text-[9px] font-mono px-2 py-0.5 rounded border uppercase", config.color, config.bg, config.border)}>
            {config.tag}
          </span>
        ) : data.nodeType === 'merge' ? (
          <span className="text-[9px] font-mono text-teal-400 bg-teal-500/10 px-2 py-0.5 rounded border border-teal-500/30 uppercase">
            {data.mergeStrategy || 'CONCAT'}
          </span>
        ) : (
          <div className="flex items-center gap-1.5 bg-sf-111111 px-2 py-0.5 rounded-md border border-white/5">
            <AgentIcon agent={agent} model={model.id} className="w-3.5 h-3.5" badgeClassName="w-3.5 h-3.5" />
            <span className="text-[10px] font-mono text-gray-400 truncate max-w-[75px]">{model.name}</span>
          </div>
        )}
      </div>

      {data.nodeType === 'condition' && (
        <div className="absolute right-3 top-0 bottom-0 pointer-events-none flex flex-col justify-between py-6">
          <span className="text-[8px] font-mono font-bold text-emerald-400 bg-emerald-500/20 px-1 py-0.2 rounded border border-emerald-500/40">
            TRUE
          </span>
          <span className="text-[8px] font-mono font-bold text-rose-400 bg-rose-500/20 px-1 py-0.2 rounded border border-rose-500/40">
            FALSE
          </span>
        </div>
      )}

      {data.nodeType === 'merge' && (
        <div className="absolute left-3 top-0 bottom-0 pointer-events-none flex flex-col justify-between py-6">
          <span className="text-[8px] font-mono font-bold text-teal-400 bg-teal-500/20 px-1 py-0.2 rounded border border-teal-500/40">
            IN 1
          </span>
          <span className="text-[8px] font-mono font-bold text-teal-400 bg-teal-500/20 px-1 py-0.2 rounded border border-teal-500/40">
            IN 2
          </span>
        </div>
      )}

      {/* NODE BODY */}
      <div className="p-3 flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="font-display font-medium text-[14px] text-white truncate">
            {data.title || 'Untitled Node'}
          </span>

          {data.nodeType === 'evaluation' && data.evalScore !== undefined && (
            <div className={cn(
              "px-2 py-0.5 rounded-full font-mono text-xs font-bold border",
              data.evalScore >= 80 ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/40" :
              data.evalScore >= 60 ? "bg-amber-500/15 text-amber-400 border-amber-500/40" :
              "bg-rose-500/15 text-rose-400 border-rose-500/40"
            )}>
              {data.evalScore}/100
            </div>
          )}
        </div>

        {data.nodeType === 'system' && (
          <div className="text-[12px] text-blue-200/80 bg-blue-500/5 p-2 rounded-lg border border-blue-500/20 line-clamp-3 font-mono leading-relaxed">
            {data.description || 'Define system instructions and persona constraints for downstream nodes.'}
          </div>
        )}

        {data.nodeType === 'prompt' && (
          <div className="flex flex-col gap-1.5">
            <div className="text-[13px] text-gray-300 line-clamp-3 leading-relaxed">
              {data.description || <span className="italic opacity-50">Enter user prompt context...</span>}
            </div>
            {data.responseFormat === 'json' && (
              <span className="self-start text-[9px] font-mono bg-fuchsia-500/15 text-fuchsia-200 border border-fuchsia-500/30 px-1.5 py-0.5 rounded">ANSWERS AS JSON</span>
            )}
            {detectedVars.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-1">
                {detectedVars.map(v => (
                  <span key={v} className="text-[9px] font-mono bg-copper-500/20 text-copper-300 border border-copper-500/30 px-1.5 py-0.5 rounded">
                    &#123;&#123;{v}&#125;&#125;
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {data.nodeType === 'output' && (
          <div className="flex flex-col gap-1.5">
            {data.status === 'error' && data.output ? (
              <div data-tour="result"><ErrorHelp message={data.output} nodeType={data.nodeType} hint={data.result?.error?.hint} code={data.result?.error?.code} /></div>
            ) : (
            <div data-tour="result" className="p-2.5 bg-black/70 rounded-lg border border-emerald-500/30 text-[11px] font-mono text-emerald-400/90 max-h-[110px] overflow-y-auto custom-scrollbar leading-relaxed" data-lenis-prevent="true">
              {data.output || (
                <span className="italic opacity-50 text-gray-500">
                  Ready. Run connected upstream nodes to populate output stream.
                </span>
              )}
            </div>
            )}
            {data.output && data.status !== 'error' && (
              <div className="flex items-center justify-between text-[10px] font-mono text-emerald-500/70 pt-0.5">
                <span>{data.output.split(/\s+/).filter(Boolean).length} words · {data.output.length} chars</span>
                <button
                  onClick={() => copyToClipboard(data.output!)}
                  className="hover:text-emerald-300 flex items-center gap-1 transition-colors"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            )}
          </div>
        )}

        {data.nodeType === 'data' && (
          <div className="p-2 bg-black/60 rounded-lg border border-purple-500/20 text-[11px] font-mono text-purple-300/90 max-h-[90px] overflow-y-auto custom-scrollbar" data-lenis-prevent="true">
            <pre className="whitespace-pre-wrap">{data.dataPayload || data.description || '{\n  "status": "ready"\n}'}</pre>
          </div>
        )}

        {data.nodeType === 'condition' && (
          <div className="flex flex-col gap-1.5">
            <div className="text-[11px] font-mono text-amber-300/90 bg-amber-500/10 p-2 rounded-lg border border-amber-500/20">
              Rule: <span className="font-bold uppercase text-amber-200">{data.conditionRule || 'contains'}</span>
              <div className="truncate text-gray-300 mt-0.5">
                Target: "{data.conditionValue || 'keyword'}"
              </div>
            </div>
            {(data.conditionGroup?.rules?.length ?? 0) > 0 && (
              <div className="text-[10px] font-mono text-amber-200/90 px-1">
                Smart rules: {data.conditionGroup!.rules.length} ({data.conditionGroup!.mode === 'any' ? 'any can match' : 'all must match'}), used instead
              </div>
            )}
            {data.conditionResult !== undefined && (
              <div className={cn(
                "text-[10px] font-mono font-bold px-2 py-1 rounded flex items-center gap-1.5 border",
                data.conditionResult ? "bg-emerald-500/20 text-emerald-400 border-emerald-500/40" : "bg-rose-500/20 text-rose-400 border-rose-500/40"
              )}>
                {data.conditionResult ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                <span>Active: {data.conditionResult ? 'TRUE BRANCH' : 'FALSE BRANCH'}</span>
              </div>
            )}
          </div>
        )}

        {data.nodeType === 'code' && (
          <div className="p-2 bg-black/70 rounded-lg border border-rose-500/20 text-[11px] font-mono text-rose-300/90 max-h-[80px] overflow-y-auto custom-scrollbar" data-lenis-prevent="true">
            <pre className="whitespace-pre-wrap">{data.codeScript || '// Transform input\nreturn input.toUpperCase();'}</pre>
          </div>
        )}

        {data.nodeType === 'merge' && (
          <div className="text-[11px] font-mono text-teal-300/90 bg-teal-500/10 p-2 rounded-lg border border-teal-500/20">
            Strategy: <span className="font-semibold text-teal-200 uppercase">{data.mergeStrategy || 'concat'}</span>
            <div className="text-[10px] text-gray-400 mt-0.5">Combines multiple incoming streams</div>
          </div>
        )}

        {data.nodeType === 'evaluation' && (
          <div className="flex flex-col gap-1.5">
            <div className="text-[11px] font-mono text-indigo-300/90 bg-indigo-500/10 p-2 rounded-lg border border-indigo-500/20">
              Criteria: <span className="font-semibold text-indigo-200">{EVAL_CRITERIA.find(c => c.id === data.evalCriteria)?.name || 'Accuracy'}</span>
            </div>
            {data.evalCritique && (
              <div className="text-[11px] text-gray-300 italic bg-white/5 p-2 rounded-lg border border-white/10 max-h-[60px] overflow-y-auto custom-scrollbar" data-lenis-prevent="true">
                "{data.evalCritique}"
              </div>
            )}
          </div>
        )}

        {isV2NodeType(data.nodeType) && <NodeBodyV2 data={data} />}

        {data.nodeType !== 'output' && data.output && (
          data.status === 'error' ? (
            <div data-tour="result" className="mt-1"><ErrorHelp message={data.output} nodeType={data.nodeType} hint={data.result?.error?.hint} code={data.result?.error?.code} /></div>
          ) : (
          <div data-tour="result" className="mt-1 p-2 bg-black/60 rounded-lg border border-white/10 text-[11px] text-gray-300 max-h-[80px] overflow-y-auto custom-scrollbar font-mono" data-lenis-prevent="true">
            {data.output}
          </div>
          )
        )}

        {data.status === 'success' && data.result && (
          <div className="flex flex-col gap-1">
            <ResultBadges result={data.result} />
            <ResultNotes result={data.result} />
          </div>
        )}
      </div>

      {/* NODE FOOTER */}
      <div className={cn(
        "px-3 py-2 border-t border-white/10 bg-black/40 flex items-center justify-between group-[.is-pan-mode]/flow:pointer-events-none",
        data.nodeType === 'system' && 'rounded-b-xl',
        data.nodeType === 'prompt' && 'rounded-b-2xl rounded-bl-xs',
        data.nodeType === 'output' && 'rounded-b-xl',
        data.nodeType === 'data' && 'rounded-br-2xl rounded-bl-md',
        data.nodeType === 'condition' && 'rounded-b-xl',
        data.nodeType === 'code' && 'rounded-b-xl',
        data.nodeType === 'merge' && 'rounded-br-lg rounded-bl-2xl',
        data.nodeType === 'evaluation' && 'rounded-b-[34px] pb-3',
        v2FooterClasses(data.nodeType)
      )}>
        <div className="flex items-center gap-2">
          {data.status === 'running' && <div className="w-2 h-2 border-2 border-copper-500/30 border-t-copper-500 rounded-full animate-spin" />}
          <span className={cn(
            "text-[10px] font-mono uppercase tracking-wider",
            data.status === 'success' && "text-emerald-400 font-semibold",
            data.status === 'error' && "text-rose-400 font-semibold",
            data.status === 'running' && "text-copper-400 font-semibold",
            data.status === 'idle' && "text-gray-500"
          )}>{data.status}</span>
          {data.output && data.status !== 'running' && (
            <button
              type="button"
              onClick={() => requestInspect(id)}
              className="text-[10px] font-mono text-gray-400 hover:text-white underline-offset-2 hover:underline nodrag"
              title="Read, copy or download the full result"
            >
              View
            </button>
          )}
        </div>
        
        <button
          data-tour="run"
          onClick={handleRun}
          disabled={data.status === 'running'}
          className={cn(
            "px-3 py-1 rounded-md text-xs font-mono font-medium transition-all nodrag disabled:opacity-50 flex items-center gap-1",
            data.nodeType === 'system' ? "bg-blue-500/20 text-blue-300 hover:bg-blue-500/30" :
            data.nodeType === 'output' ? "bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30" :
            data.nodeType === 'condition' ? "bg-amber-500/20 text-amber-300 hover:bg-amber-500/30" :
            data.nodeType === 'code' ? "bg-rose-500/20 text-rose-300 hover:bg-rose-500/30" :
            data.nodeType === 'merge' ? "bg-teal-500/20 text-teal-300 hover:bg-teal-500/30" :
            data.nodeType === 'evaluation' ? "bg-indigo-500/20 text-indigo-300 hover:bg-indigo-500/30" :
            isV2NodeType(data.nodeType) ? cn(config.bg, config.color, "hover:brightness-150") :
            "bg-copper-500/20 text-copper-300 hover:bg-copper-500/30"
          )}
        >
          {data.nodeType === 'output' ? 'Fetch' : data.nodeType === 'condition' ? 'Test' : data.nodeType === 'code' ? 'Execute' : data.nodeType === 'askInput' ? 'Ask' : 'Run'}
        </button>
      </div>
    </div>
  );
});
GenericNode.displayName = 'GenericNode';

const nodeTypes = { genericNode: GenericNode };
const edgeTypes = { deletableEdge: DeletableEdge };

// Custom Select Dropdown Component
function CustomSelect({ 
  value, 
  options, 
  onChange, 
  renderValue,
  renderOption 
}: { 
  value: string, 
  options: any[], 
  onChange: (val: string) => void,
  renderValue?: (opt: any) => React.ReactNode,
  renderOption?: (opt: any) => React.ReactNode
}) {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.id === value) || options[0];

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as HTMLElement)) setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button 
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center justify-between bg-black/50 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white hover:border-white/20 transition-colors focus:outline-none focus:border-copper-500/50 shadow-inner"
      >
        <div className="truncate flex items-center gap-2">
          {renderValue ? renderValue(selected) : selected?.name}
        </div>
        <span className="text-[10px] text-gray-400">▾</span>
      </button>
      
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: -5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -5 }}
            transition={{ duration: 0.15 }}
            onWheel={(e) => e.stopPropagation()}
            className="absolute z-50 w-full mt-1.5 bg-sf-1a1a1a/95 backdrop-blur-xl border border-white/10 rounded-xl shadow-2xl overflow-x-hidden max-h-[240px] overflow-y-auto custom-scrollbar flex flex-col p-1.5 nowheel nopan nodrag"
            data-lenis-prevent="true"
          >
            {options.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => { onChange(option.id); setIsOpen(false); }}
                className={cn(
                  "w-full text-left px-3 py-2 text-sm transition-colors rounded-lg flex items-center gap-2",
                  value === option.id ? "bg-copper-500/15 text-copper-400 font-medium" : "text-gray-300 hover:bg-white/10 hover:text-white"
                )}
              >
                {renderOption ? renderOption(option) : option.name}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const CURATED_TEMPLATES = [
  {
    id: 'template-consensus',
    title: 'Multi-Model Consensus & Synthesizer',
    description: 'Dispatches identical reasoning prompts in parallel to Gemini 3.5 & Groq GPT-OSS, aggregates outputs via Synthesizer, and evaluates consensus with Quality Judge.',
    category: 'Consensus',
    tag: 'PARALLEL',
    complexity: 'Advanced',
    archetypes: ['system', 'prompt', 'merge', 'evaluation', 'output'],
    nodes: [
      {
        id: 'node-sys',
        type: 'genericNode',
        position: { x: 80, y: 160 },
        data: {
          title: 'Architect Persona',
          description: 'You are a Principal Distributed Systems Engineer. Provide rigorous, fault-tolerant analysis.',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'system',
          status: 'idle',
          systemPersona: 'architect',
        },
      },
      {
        id: 'node-prompt-input',
        type: 'genericNode',
        position: { x: 80, y: 380 },
        data: {
          title: 'Distributed Problem Input',
          description: 'Analyze potential split-brain failure modes in a multi-region Raft cluster and outline mitigation protocols.',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'prompt',
          status: 'idle',
        },
      },
      {
        id: 'node-worker-gemini',
        type: 'genericNode',
        position: { x: 440, y: 140 },
        data: {
          title: 'Gemini 3.5 Engine',
          description: 'Analyze Raft consensus failure modes with focus on network partitions and quorum leasing.',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'prompt',
          status: 'idle',
        },
      },
      {
        id: 'node-worker-groq',
        type: 'genericNode',
        position: { x: 440, y: 400 },
        data: {
          title: 'Groq GPT-OSS Engine',
          description: 'Examine Raft leader election race conditions and heartbeat latency thresholds under split-brain partitions.',
          agentId: 'llama',
          modelId: 'openai/gpt-oss-120b',
          nodeType: 'prompt',
          status: 'idle',
        },
      },
      {
        id: 'node-merge',
        type: 'genericNode',
        position: { x: 800, y: 270 },
        data: {
          title: 'Stream Synthesizer',
          description: 'Synthesize insights from both engines into a unified architecture recommendation.',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'merge',
          status: 'idle',
          mergeStrategy: 'synthesize',
        },
      },
      {
        id: 'node-eval',
        type: 'genericNode',
        position: { x: 1120, y: 270 },
        data: {
          title: 'Quality Judge',
          description: 'Audit output for technical accuracy, clarity, and guardrails compliance.',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'evaluation',
          status: 'idle',
          evalCriteria: 'accuracy',
        },
      },
      {
        id: 'node-out',
        type: 'genericNode',
        position: { x: 1440, y: 270 },
        data: {
          title: 'Terminal Report',
          description: 'Render synthesized architectural review with markdown formatting.',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'output',
          status: 'idle',
          outputFormat: 'markdown',
        },
      },
    ],
    edges: [
      { id: 'e-sys-gemini', source: 'node-sys', target: 'node-worker-gemini', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
      { id: 'e-sys-groq', source: 'node-sys', target: 'node-worker-groq', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
      { id: 'e-p-gemini', source: 'node-prompt-input', target: 'node-worker-gemini', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
      { id: 'e-p-groq', source: 'node-prompt-input', target: 'node-worker-groq', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
      { id: 'e-gemini-merge', source: 'node-worker-gemini', target: 'node-merge', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
      { id: 'e-groq-merge', source: 'node-worker-groq', target: 'node-merge', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
      { id: 'e-merge-eval', source: 'node-merge', target: 'node-eval', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
      { id: 'e-eval-out', source: 'node-eval', target: 'node-out', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
    ],
  },
  {
    id: 'template-audit',
    title: 'Code Extraction & Quality Audit',
    description: 'Generates TypeScript implementation, strips markdown code fences using JavaScript regex, and scores safety & code quality with Quality Judge.',
    category: 'Code Review',
    tag: 'CODE AUDIT',
    complexity: 'Beginner',
    archetypes: ['system', 'prompt', 'code', 'evaluation', 'output'],
    nodes: [
      {
        id: 'node-sys',
        type: 'genericNode',
        position: { x: 100, y: 220 },
        data: {
          title: 'Code Reviewer Persona',
          description: 'You are a Senior Security & Performance Code Reviewer.',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'system',
          status: 'idle',
          systemPersona: 'reviewer',
        },
      },
      {
        id: 'node-prompt',
        type: 'genericNode',
        position: { x: 440, y: 220 },
        data: {
          title: 'JWT Auth Middleware',
          description: 'Generate an Express/Node.js authentication middleware with RS256 token verification and token expiration checking.',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'prompt',
          status: 'idle',
        },
      },
      {
        id: 'node-code',
        type: 'genericNode',
        position: { x: 780, y: 220 },
        data: {
          title: 'Fenced Code Extractor',
          description: 'Extract raw TypeScript from markdown fences.',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'code',
          status: 'idle',
          codeScript: CODE_TEMPLATES[3].code,
        },
      },
      {
        id: 'node-eval',
        type: 'genericNode',
        position: { x: 1100, y: 220 },
        data: {
          title: 'Quality Judge',
          description: 'Audit extracted code for security vulnerabilities, OWASP compliance, and memory leaks.',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'evaluation',
          status: 'idle',
          evalCriteria: 'code_quality',
        },
      },
      {
        id: 'node-out',
        type: 'genericNode',
        position: { x: 1420, y: 220 },
        data: {
          title: 'Terminal Display',
          description: 'Inspection CRT terminal for audited code.',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'output',
          status: 'idle',
          outputFormat: 'markdown',
        },
      },
    ],
    edges: [
      { id: 'e-sys-prompt', source: 'node-sys', target: 'node-prompt', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
      { id: 'e-prompt-code', source: 'node-prompt', target: 'node-code', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
      { id: 'e-code-eval', source: 'node-code', target: 'node-eval', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
      { id: 'e-eval-out', source: 'node-eval', target: 'node-out', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
    ],
  },
  {
    id: 'template-router',
    title: 'Adaptive Conditional Router',
    description: 'Classifies incoming request context and routes dynamically to specialized high-priority escalation or standard ticket paths.',
    category: 'Routing',
    tag: 'CONDITIONAL',
    complexity: 'Intermediate',
    archetypes: ['prompt', 'condition', 'output'],
    nodes: [
      {
        id: 'node-prompt-input',
        type: 'genericNode',
        position: { x: 100, y: 260 },
        data: {
          title: 'Triage Classifier',
          description: 'Evaluate if the incident report contains critical security keywords (e.g. "CRITICAL", "EXPLOIT", "SECURITY").',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'prompt',
          status: 'idle',
        },
      },
      {
        id: 'node-branch',
        type: 'genericNode',
        position: { x: 440, y: 260 },
        data: {
          title: 'Critical Incident Filter',
          description: 'Branch if response contains CRITICAL',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'condition',
          status: 'idle',
          conditionRule: 'contains',
          conditionValue: 'CRITICAL',
        },
      },
      {
        id: 'node-route-true',
        type: 'genericNode',
        position: { x: 780, y: 140 },
        data: {
          title: 'Sev-1 Dispatch Runbook',
          description: 'Generate high-urgency mitigation checklist, notify on-call SRE, and trigger isolation protocol.',
          agentId: 'llama',
          modelId: 'openai/gpt-oss-120b',
          nodeType: 'prompt',
          status: 'idle',
        },
      },
      {
        id: 'node-route-false',
        type: 'genericNode',
        position: { x: 780, y: 380 },
        data: {
          title: 'Standard Ticket Workflow',
          description: 'Draft standard triage summary and add to regular sprint backlog.',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'prompt',
          status: 'idle',
        },
      },
      {
        id: 'node-out',
        type: 'genericNode',
        position: { x: 1120, y: 260 },
        data: {
          title: 'Resolution Screen',
          description: 'Final execution terminal',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'output',
          status: 'idle',
          outputFormat: 'markdown',
        },
      },
    ],
    edges: [
      { id: 'e-in-branch', source: 'node-prompt-input', target: 'node-branch', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
      { id: 'e-branch-true', source: 'node-branch', sourceHandle: 'true', target: 'node-route-true', animated: true, type: 'deletableEdge', style: { stroke: '#34d399', strokeWidth: 2 } },
      { id: 'e-branch-false', source: 'node-branch', sourceHandle: 'false', target: 'node-route-false', animated: true, type: 'deletableEdge', style: { stroke: '#f87171', strokeWidth: 2 } },
      { id: 'e-true-out', source: 'node-route-true', target: 'node-out', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
      { id: 'e-false-out', source: 'node-route-false', target: 'node-out', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
    ],
  },
  {
    id: 'template-etl',
    title: 'Structured JSON ETL & Data Pipeline',
    description: 'Injects mock JSON payload from Data Store, normalizes and counts telemetry via Transform Script, and generates an executive summary.',
    category: 'Data Processing',
    tag: 'DATA PIPELINE',
    complexity: 'Beginner',
    archetypes: ['data', 'code', 'prompt', 'output'],
    nodes: [
      {
        id: 'node-data',
        type: 'genericNode',
        position: { x: 100, y: 220 },
        data: {
          title: 'API Response Payload',
          description: 'Raw JSON data store from API',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'data',
          status: 'idle',
          dataMode: 'json',
          dataPayload: DATA_PRESETS[1].data,
        },
      },
      {
        id: 'node-code',
        type: 'genericNode',
        position: { x: 440, y: 220 },
        data: {
          title: 'Format & Stats Script',
          description: 'Pretty print and calculate telemetry count',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'code',
          status: 'idle',
          codeScript: CODE_TEMPLATES[2].code,
        },
      },
      {
        id: 'node-prompt',
        type: 'genericNode',
        position: { x: 780, y: 220 },
        data: {
          title: 'Executive Summarizer',
          description: 'Summarize key entities and operational health from the processed telemetry records.',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'prompt',
          status: 'idle',
        },
      },
      {
        id: 'node-out',
        type: 'genericNode',
        position: { x: 1120, y: 220 },
        data: {
          title: 'Executive Briefing',
          description: 'Terminal output for executive briefing.',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'output',
          status: 'idle',
          outputFormat: 'markdown',
        },
      },
    ],
    edges: [
      { id: 'e-data-code', source: 'node-data', target: 'node-code', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
      { id: 'e-code-prompt', source: 'node-code', target: 'node-prompt', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
      { id: 'e-prompt-out', source: 'node-prompt', target: 'node-out', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
    ],
  },
  {
    id: 'template-refinement',
    title: 'Prompt Refinement & Rubric Loop',
    description: 'Drafts a base prompt, subjects it to an adversarial critique persona, merges the revision, and scores against quality criteria.',
    category: 'Prompt Engineering',
    tag: 'PROMPT REFINER',
    complexity: 'Intermediate',
    archetypes: ['system', 'prompt', 'merge', 'evaluation', 'output'],
    nodes: [
      {
        id: 'node-sys',
        type: 'genericNode',
        position: { x: 100, y: 160 },
        data: {
          title: 'Prompt Engineering Persona',
          description: 'You are an elite Prompt Engineer. Optimize for clarity, deterministic constraints, and zero fluff.',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'system',
          status: 'idle',
          systemPersona: 'architect',
        },
      },
      {
        id: 'node-prompt-v1',
        type: 'genericNode',
        position: { x: 100, y: 380 },
        data: {
          title: 'Base Prompt Concept',
          description: 'Draft a prompt that directs an LLM to generate production-ready PostgreSQL migration scripts.',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'prompt',
          status: 'idle',
        },
      },
      {
        id: 'node-critique',
        type: 'genericNode',
        position: { x: 440, y: 260 },
        data: {
          title: 'Adversarial Critique',
          description: 'Critique the draft prompt for ambiguity, missing edge cases (e.g. rollback, locks, zero-downtime), and safety.',
          agentId: 'llama',
          modelId: 'openai/gpt-oss-120b',
          nodeType: 'prompt',
          status: 'idle',
        },
      },
      {
        id: 'node-merge',
        type: 'genericNode',
        position: { x: 780, y: 260 },
        data: {
          title: 'Merge Critique & Draft',
          description: 'Synthesize critique into polished final prompt version.',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'merge',
          status: 'idle',
          mergeStrategy: 'synthesize',
        },
      },
      {
        id: 'node-eval',
        type: 'genericNode',
        position: { x: 1100, y: 260 },
        data: {
          title: 'Quality Judge',
          description: 'Score the refined prompt for completeness and safety rubric.',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'evaluation',
          status: 'idle',
          evalCriteria: 'accuracy',
        },
      },
      {
        id: 'node-out',
        type: 'genericNode',
        position: { x: 1420, y: 260 },
        data: {
          title: 'Final Production Prompt',
          description: 'Copy-ready system prompt terminal',
          agentId: 'gemini',
          modelId: 'gemini-3.5-flash-lite',
          nodeType: 'output',
          status: 'idle',
          outputFormat: 'markdown',
        },
      },
    ],
    edges: [
      { id: 'e-sys-v1', source: 'node-sys', target: 'node-prompt-v1', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
      { id: 'e-v1-critique', source: 'node-prompt-v1', target: 'node-critique', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
      { id: 'e-critique-merge', source: 'node-critique', target: 'node-merge', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
      { id: 'e-merge-eval', source: 'node-merge', target: 'node-eval', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
      { id: 'e-eval-out', source: 'node-eval', target: 'node-out', animated: true, type: 'deletableEdge', style: { stroke: '#ff9b71', strokeWidth: 2 } },
    ],
  },
];

// Beginner templates come first so a new user sees the easiest options at the top. The curated ones are unchanged.
// Recipes (src/components/branching/recipeTemplates.ts) sit between the starters and the original curated templates.
const ALL_TEMPLATES: BranchingTemplate[] = [...BEGINNER_TEMPLATES, ...RECIPE_TEMPLATES, ...CURATED_TEMPLATES];

// Sticky notes are comments, so they never count toward a plan's node limit
const countedNodes = (list: { data: { nodeType?: string } }[]) => list.filter(n => n.data.nodeType !== 'note').length;

const MINIMAP_COLORS: Record<string, string> = {
  system: '#60a5fa',
  prompt: 'rgb(var(--copper-400))',
  output: '#34d399',
  data: '#c084fc',
  condition: '#fbbf24',
  code: '#fb7185',
  merge: '#2dd4bf',
  evaluation: '#818cf8',
  note: '#facc15',
  switch: '#fb923c',
  forEach: '#38bdf8',
  arrayTools: '#a3e635',
  jsonPick: '#e879f9',
  variable: '#22d3ee',
  askInput: '#f472b6',
};

/** "Pro (10 nodes)" / "Ultimate (20 nodes)": read from the plan table, so the text follows any change to the limits. */
const nodeLimitText = (limit: number) => (Number.isFinite(limit) ? `${limit} nodes` : 'unlimited nodes');
const upgradeTargetText = (tier: string) =>
  tier === 'free' ? `Pro (${nodeLimitText(TIER_LIMITS.pro.dagNodeLimit)})` : `Ultimate (${nodeLimitText(TIER_LIMITS.ultimate.dagNodeLimit)})`;

const initialNodes: Node<PromptNodeData>[] = [
  {
    id: 'node-1',
    type: 'genericNode',
    position: { x: 180, y: 140 },
    data: { 
      title: 'Base Persona', 
      description: 'You are an expert AI Architect. Build robust, clean system architectures.',
      agentId: 'gemini',
      modelId: 'gemini-3.5-flash-lite',
      nodeType: 'system',
      status: 'idle',
      systemPersona: 'architect',
    },
  },
  {
    id: 'node-2',
    type: 'genericNode',
    position: { x: 560, y: 140 },
    data: { 
      title: 'User Prompt', 
      description: 'Generate an API schema for neural workflow graphs.',
      agentId: 'gemini',
      modelId: 'gemini-3.5-flash-lite',
      nodeType: 'prompt',
      status: 'idle',
    },
  },
];
const initialEdges: Edge[] = [];

interface FlowEditorProps {
  initialWorkflow?: {
    id?: string;
    title: string;
    nodes: any;
    edges: any;
    /** "Open & run" from the template gallery */
    autoRun?: boolean;
  } | null;
  onBackToDashboard: () => void;
}

function FlowEditor({ initialWorkflow, onBackToDashboard }: FlowEditorProps) {
  const parseNodes = (raw: any): Node<PromptNodeData>[] => {
    if (!raw) return initialNodes;
    if (typeof raw === 'string') {
      try { return JSON.parse(raw); } catch { return initialNodes; }
    }
    return Array.isArray(raw) ? raw : initialNodes;
  };

  const parseEdges = (raw: any): Edge[] => {
    if (!raw) return initialEdges;
    if (typeof raw === 'string') {
      try { return JSON.parse(raw); } catch { return initialEdges; }
    }
    return Array.isArray(raw) ? raw : initialEdges;
  };

  const [nodes, setNodes] = useState<Node<PromptNodeData>[]>(() => parseNodes(initialWorkflow?.nodes));
  const [edges, setEdges] = useState<Edge[]>(() => parseEdges(initialWorkflow?.edges));
  const [toolMode, setToolMode] = useState<'pan' | 'select'>('select');
  const [workflowTitle, setWorkflowTitle] = useState(initialWorkflow?.title || 'Untitled Pipeline');
  const [workflowId, setWorkflowId] = useState<string | undefined>(initialWorkflow?.id);
  const [savedWorkflows, setSavedWorkflows] = useState<any[]>([]);
  const [activeSettingsNodeId, setActiveSettingsNodeId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saved' | 'error'>('idle');
  const { fitView } = useReactFlow();

  const { profile } = useUserProfile();

  // ---- Beginner help: tour, missions, result viewer, start screen
  const [tourOpen, setTourOpen] = useState(false);
  const [missionsOpen, setMissionsOpen] = useState(false);
  const [startDismissed, setStartDismissed] = useState(false);
  const [inspectId, setInspectId] = useState<string | null>(null);
  const { done: missionsDone, burst: confettiBurst, markDone: markMissionDone } = useMissions(nodes, edges);
  const planTier = normalizeTier(profile?.plan);
  const planLabel = planTier === 'ultimate' ? 'Ultimate' : planTier === 'free' ? 'Free' : 'Pro';
  const nodeLimit = isDesktopApp() ? Infinity : TIER_LIMITS[planTier].dagNodeLimit;
  const engineTier = engineTierFor(planTier, isDesktopApp());

  // ---- Undo / redo (last 50 steps of nodes, settings, positions and wires; running a node is not a step)
  const historyRef = useRef<HistoryState<Node<PromptNodeData>, Edge>>(emptyHistory());
  const settledRef = useRef<GraphSnapshot<Node<PromptNodeData>, Edge>>({ nodes, edges });
  const settledKeyRef = useRef(structureKey(nodes, edges));
  const latestRef = useRef({ nodes, edges });
  latestRef.current = { nodes, edges };
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipNextRef = useRef(false);
  const [historyInfo, setHistoryInfo] = useState({ undo: 0, redo: 0 });

  const settleNow = useCallback(() => {
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    const { nodes: n, edges: e } = latestRef.current;
    const key = structureKey(n, e);
    if (key !== settledKeyRef.current) {
      historyRef.current = recordStep(historyRef.current, settledRef.current);
      settledRef.current = { nodes: n, edges: e };
      settledKeyRef.current = key;
      setHistoryInfo({ undo: historyRef.current.past.length, redo: historyRef.current.future.length });
    }
  }, []);

  useEffect(() => {
    const key = structureKey(nodes, edges);
    if (skipNextRef.current) {
      // The graph was just replaced on purpose (undo, redo, loading a workflow): that is the new starting point
      skipNextRef.current = false;
      settledRef.current = { nodes, edges };
      settledKeyRef.current = key;
      return;
    }
    if (key === settledKeyRef.current) {
      if (settleTimerRef.current) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
      return;
    }
    // Wait for the change to settle (a drag is many small changes) before it becomes one undo step
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    settleTimerRef.current = setTimeout(settleNow, 400);
  }, [nodes, edges, settleNow]);

  useEffect(() => () => {
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
  }, []);

  const resetHistory = () => {
    historyRef.current = emptyHistory();
    skipNextRef.current = true;
    setHistoryInfo({ undo: 0, redo: 0 });
  };

  const applySnapshot = (snap: GraphSnapshot<Node<PromptNodeData>, Edge>) => {
    skipNextRef.current = true;
    const restoredNodes = carryRuntimeFields(snap.nodes, latestRef.current.nodes).map(n => ({ ...n, selected: false }));
    setNodes(restoredNodes);
    setEdges(snap.edges);
    setActiveSettingsNodeId(curr => (curr && restoredNodes.some(n => n.id === curr) ? curr : null));
    setHistoryInfo({ undo: historyRef.current.past.length, redo: historyRef.current.future.length });
  };

  const handleUndo = useCallback(() => {
    settleNow();
    const { state, restored } = undoStep(historyRef.current, latestRef.current);
    if (!restored) return;
    historyRef.current = state;
    applySnapshot(restored);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settleNow]);

  const handleRedo = useCallback(() => {
    settleNow();
    const { state, restored } = redoStep(historyRef.current, latestRef.current);
    if (!restored) return;
    historyRef.current = state;
    applySnapshot(restored);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settleNow]);
  const [upgradeModal, setUpgradeModal] = useState<{
    isOpen: boolean;
    featureName?: string;
    requiredTier?: 'pro' | 'ultimate';
    reason?: string;
  }>({ isOpen: false });

  useEffect(() => {
    loadWorkflows().then(data => setSavedWorkflows(data)).catch(console.error);
  }, []);

  useEffect(() => {
    if (initialWorkflow) {
      setWorkflowId(initialWorkflow.id);
      setWorkflowTitle(initialWorkflow.title || 'Untitled Pipeline');
      setNodes(parseNodes(initialWorkflow.nodes));
      setEdges(parseEdges(initialWorkflow.edges));
      setActiveSettingsNodeId(null);
      resetHistory();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialWorkflow]);

  const handleSave = async (silent = false) => {
    setIsSaving(true);
    try {
      const res = await saveWorkflow({
        id: workflowId,
        title: workflowTitle,
        nodes,
        edges
      });
      setWorkflowId(res.id);
      const updated = await loadWorkflows();
      setSavedWorkflows(updated);
      setSaveStatus('saved');
      markMissionDone('save_workflow');
      setTimeout(() => setSaveStatus('idle'), 2500);
      return res;
    } catch (e) {
      console.error('[Branching] Failed to save workflow:', e);
      setSaveStatus('error');
      setTimeout(() => setSaveStatus('idle'), 3000);
      if (!silent) showToast("Couldn't save this workflow. Try again in a moment.", 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleLoad = (tree: any) => {
    setWorkflowId(tree.id);
    setWorkflowTitle(tree.title);
    setNodes(parseNodes(tree.nodes));
    setEdges(parseEdges(tree.edges));
    setActiveSettingsNodeId(null);
    resetHistory();
  };


  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      const removedIds = new Set(changes.filter(c => c.type === 'remove').map(c => c.id));
      if (removedIds.size > 0) {
        setActiveSettingsNodeId((curr) => (curr && removedIds.has(curr) ? null : curr));
      }
      setNodes((nds) => applyNodeChanges(changes, nds) as Node<PromptNodeData>[]);
    },
    []
  );
  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => setEdges((eds) => applyEdgeChanges(changes, eds)),
    []
  );
  const onConnect = useCallback(
    (params: Connection) => {
      setEdges((eds) => addEdge({ ...params, type: 'deletableEdge', animated: true, style: { stroke: '#ff9b71', strokeWidth: 2 } }, eds));
      // Mission "Connect 3 nodes": counted when the person draws the wire, not when a template opens already wired
      if (params.source && params.target) {
        const wires = [...latestRef.current.edges, { source: params.source, target: params.target }];
        if (largestConnectedGroup(latestRef.current.nodes, wires) >= 3) markMissionDone('connect_three');
      }
    },
    [markMissionDone]
  );
  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      // Sticky notes are edited in place, they have no settings panel
      if ((node.data as { nodeType?: string } | undefined)?.nodeType === 'note') return;
      setActiveSettingsNodeId(node.id);
    },
    []
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }

      if (e.key.toLowerCase() === 'h') {
        setToolMode('pan');
      } else if (e.key.toLowerCase() === 'v') {
        setToolMode('select');
      } else if (e.key.toLowerCase() === 'f') {
        fitView({ duration: 300, padding: 0.2 });
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        setNodes((nds) => {
          const toDelete = new Set(nds.filter((node) => node.selected).map(n => n.id));
          if (toDelete.size > 0) {
            setActiveSettingsNodeId((curr) => (curr && toDelete.has(curr) ? null : curr));
          }
          return nds.filter((node) => !node.selected);
        });
        setEdges((eds) => eds.filter((edge) => !edge.selected));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [fitView]);

  const addNode = (type: keyof typeof NODE_CONFIG = 'prompt', opts?: { afterId?: string }) => {
    const isDesktop = isDesktopApp();
    const currentTier = normalizeTier(profile?.plan);
    const maxNodes = isDesktop ? Infinity : TIER_LIMITS[currentTier].dagNodeLimit;
    // Sticky notes never count toward the node limit; every other node type is limited exactly as before
    if (type !== 'note' && !isDesktop && countedNodes(nodes) >= maxNodes) {
      setUpgradeModal({
        isOpen: true,
        featureName: 'Workflow Node Limit',
        requiredTier: currentTier === 'free' ? 'pro' : 'ultimate',
        reason: `The ${currentTier.toUpperCase()} plan is limited to ${maxNodes} pipeline nodes. Upgrade to ${upgradeTargetText(currentTier)} to expand your neural workflow.`,
      });
      return;
    }

    const config = NODE_CONFIG[type];
    const afterNode = opts?.afterId ? nodes.find(n => n.id === opts.afterId) : undefined;
    
    let extraInitial: Partial<PromptNodeData> = {};
    if (type === 'system') {
      extraInitial = {
        title: 'System Persona',
        description: SYSTEM_PERSONAS[0].desc,
        systemPersona: 'architect',
      };
    } else if (type === 'data') {
      extraInitial = {
        title: 'Data Store',
        description: 'Structured input parameters',
        dataMode: 'json',
        dataPayload: DATA_PRESETS[0].data,
      };
    } else if (type === 'condition') {
      extraInitial = {
        title: 'Branch Condition',
        description: 'Branch if response contains success',
        conditionRule: 'contains',
        conditionValue: 'success',
      };
    } else if (type === 'code') {
      extraInitial = {
        title: 'Transform Script',
        description: 'Execute custom JavaScript on input',
        codeScript: CODE_TEMPLATES[0].code,
      };
    } else if (type === 'merge') {
      extraInitial = {
        title: 'Context Merger',
        description: 'Unify incoming pipeline branches',
        mergeStrategy: 'concat',
      };
    } else if (type === 'evaluation') {
      extraInitial = {
        title: 'Quality Judge',
        description: 'Evaluate output quality and compliance',
        evalCriteria: 'accuracy',
      };
    } else if (type === 'output') {
      extraInitial = {
        title: 'Terminal Output',
        description: 'Final execution terminal',
        outputFormat: 'markdown',
      };
    } else if (type === 'note') {
      extraInitial = {
        title: 'Note',
        description: '',
        noteText: '',
        noteColor: 'yellow',
      };
    } else if (isV2NodeType(type)) {
      extraInitial = v2Defaults(type) as Partial<PromptNodeData>;
    }

    const newNode: Node<PromptNodeData> = {
      id: `node-${Date.now()}`,
      type: 'genericNode',
      position: afterNode
        ? { x: afterNode.position.x + 380, y: afterNode.position.y }
        : { x: 300 + Math.random() * 50, y: 200 + Math.random() * 50 },
      data: { 
        title: `New ${config.title}`, 
        description: '',
        agentId: 'gemini',
        modelId: getActiveModelSettings().defaultModel || 'gemini-3.5-flash-lite',
        nodeType: type,
        status: 'idle',
        ...extraInitial,
      },
    };
    setNodes((nds) => [...nds.map(n => ({...n, selected: false})), { ...newNode, selected: true }]);
    if (afterNode) {
      // "Next step" suggestion: the new node is wired to the one it follows
      setEdges((eds) => addEdge({
        source: afterNode.id,
        target: newNode.id,
        sourceHandle: afterNode.data.nodeType === 'condition' ? 'true' : afterNode.data.nodeType === 'switch' && afterNode.data.switchCases?.[0] ? `case:${afterNode.data.switchCases[0].id}` : null,
        targetHandle: null,
        type: 'deletableEdge',
        animated: true,
        style: { stroke: '#ff9b71', strokeWidth: 2 },
      }, eds));
    }
    if (type !== 'note') setActiveSettingsNodeId(newNode.id);
  };

  const openNodeLimitModal = () => {
    setUpgradeModal({
      isOpen: true,
      featureName: 'Workflow Node Limit',
      requiredTier: planTier === 'free' ? 'pro' : 'ultimate',
      reason: `The ${planTier.toUpperCase()} plan is limited to ${nodeLimit} pipeline nodes. Upgrade to ${upgradeTargetText(planTier)} to expand your neural workflow.`,
    });
  };

  const duplicateNode = (id: string) => {
    const source = nodes.find(n => n.id === id);
    if (!source) return;
    if (source.data.nodeType !== 'note' && !isDesktopApp() && countedNodes(nodes) >= nodeLimit) {
      openNodeLimitModal();
      return;
    }
    // The copy starts clean: no results, no scores, not running
    const data: PromptNodeData = { ...source.data, title: `${source.data.title} (copy)`, status: 'idle' };
    delete data.output;
    delete data.conditionResult;
    delete data.evalScore;
    delete data.evalCritique;
    delete data.result;
    const copy: Node<PromptNodeData> = {
      ...source,
      id: `node-${Date.now()}`,
      position: { x: source.position.x + 40, y: source.position.y + 60 },
      data,
      selected: true,
    };
    setNodes(nds => [...nds.map(n => ({ ...n, selected: false })), copy]);
    if (copy.data.nodeType !== 'note') setActiveSettingsNodeId(copy.id);
    showToast('Node duplicated.', 'success');
  };

  const loadTemplateOntoCanvas = (tpl: BranchingTemplate) => {
    setNodes(tpl.nodes as Node<PromptNodeData>[]);
    setEdges(tpl.edges as Edge[]);
    setWorkflowTitle(tpl.title);
    setWorkflowId(undefined);
    setActiveSettingsNodeId(null);
    resetHistory();
    setTimeout(() => fitView({ duration: 350, padding: 0.2 }), 60);
  };

  const handleAutoArrange = () => {
    setNodes(nds => autoArrange(nds, edges));
    setTimeout(() => fitView({ duration: 400, padding: 0.2 }), 60);
  };

  const handleExport = () => {
    const file = buildWorkflowFile(workflowTitle, nodes as any, edges);
    const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = workflowFileName(workflowTitle);
    a.click();
    URL.revokeObjectURL(url);
    showToast('Workflow saved as a file. Results are not included.', 'success');
  };

  const closeTour = () => {
    markTourSeen();
    setTourOpen(false);
  };

  // First visit: offer the tour once there is something on the canvas to point at
  const hasNodes = nodes.length > 0;
  useEffect(() => {
    if (!hasNodes || hasSeenTour()) return;
    const t = setTimeout(() => setTourOpen(true), 900);
    return () => clearTimeout(t);
  }, [hasNodes]);

  // A cleared canvas shows the "Start here" cards again
  useEffect(() => {
    if (hasNodes) setStartDismissed(false);
  }, [hasNodes]);

  // A node's "View" button asks for the result viewer
  useEffect(() => {
    const onInspect = (e: Event) => {
      const nodeId = (e as CustomEvent<{ nodeId?: string }>).detail?.nodeId;
      if (nodeId) setInspectId(nodeId);
    };
    window.addEventListener(INSPECT_EVENT, onInspect);
    return () => window.removeEventListener(INSPECT_EVENT, onInspect);
  }, []);

  // Ctrl+Z undo, Ctrl+Y / Ctrl+Shift+Z redo, Ctrl+D duplicate
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target?.isContentEditable) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        handleRedo();
      } else if (key === 'd') {
        const selected = latestRef.current.nodes.find(n => n.selected);
        if (selected) {
          e.preventDefault();
          duplicateNode(selected.id);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handleUndo, handleRedo, nodes, profile?.plan]);

  const activeNode = nodes.find(n => n.id === activeSettingsNodeId) || null;

  // ---- Branching v2: run the whole workflow through the engine, step by step, and check it before running
  const ask = useAskDialog();
  const engineDeps: EngineDeps = {
    callAI: (modelId, system, prompt, onToken) => testPrompt(modelId, system, prompt, onToken),
    runCode: (script, input) => runSandboxedCode(script, input),
    regexTest: safeRegexTest,
    askInput: ask.ask,
  };

  /** Before a run: keys (desktop), plan models (website) and consent for custom code. */
  const preflightRun = (ids: string[]): boolean => {
    const idSet = new Set(ids);
    const list = latestRef.current.nodes.filter(n => idSet.has(n.id));
    const aiNodes = list.filter(n => usesAI(n.data));
    if (isDesktopApp()) {
      const missing = aiNodes.find(n => !isModelKeyConfigured(n.data.modelId, n.data.agentId));
      if (missing) {
        openApiKeyModal({
          modelId: missing.data.modelId,
          agentId: missing.data.agentId,
          modelName: missing.data.modelId,
          errorMessage: `Please configure your API key for ${missing.data.modelId} before running "${missing.data.title}".`,
        });
        return false;
      }
    } else {
      const locked = aiNodes.find(n => !isModelAllowedForTier(n.data.modelId, profile?.plan));
      if (locked) {
        const req = getModelRequiredTier(locked.data.modelId);
        setUpgradeModal({
          isOpen: true,
          featureName: `Model ${locked.data.modelId}`,
          requiredTier: req === 'ultimate' ? 'ultimate' : 'pro',
          reason: `"${locked.data.title}" uses ${locked.data.modelId}, which needs ${req.toUpperCase()}. Pick a free model in its settings, or upgrade.`,
        });
        return false;
      }
    }
    if (list.some(n => n.data.nodeType === 'code') && !codeNodeRunApproved) {
      if (!window.confirm(CODE_RUN_CONFIRM_TEXT)) {
        showToast('Run cancelled: the Code step was not allowed to run.', 'info');
        return false;
      }
      codeNodeRunApproved = true;
    }
    return true;
  };

  // Bumped after a run is recorded, so the badges in the Missions panel reload
  const [statsVersion, setStatsVersion] = useState(0);
  const onRunFinished = (summary: RunSummary, mode: RunMode) => {
    if (mode !== 'all') return;
    const told = describeRun(summary);
    showToast(told.text, told.tone);
    if (!isDesktopApp() && summary.order.length > 0) {
      const ran = summary.order.map(id => summary.results[id]).filter(Boolean);
      void workflowApi.saveRun({
        ...(workflowId ? { workflowId } : {}),
        status: summary.status,
        nodeCount: summary.order.length,
        aiCalls: summary.aiCalls,
        durationMs: summary.durationMs,
        errorCount: ran.filter(r => r.error).length,
        nodeTypes: [...new Set(ran.map(r => r.meta.nodeType))],
      }).then(() => setStatsVersion(v => v + 1));
    }
  };

  const runner = useWorkflowRunner({
    getGraph: () => latestRef.current,
    setNodes: setNodes as (updater: (nodes: Node<any>[]) => Node<any>[]) => void,
    tier: engineTier,
    deps: engineDeps,
    preflight: preflightRun,
    onFinished: onRunFinished,
    onStop: ask.cancel,
  });

  // Server features (Build it for me, Explain, History, Share, badges). Each hides itself for the rest of the visit
  // when the server answers FEATURE_NOT_READY or NOT_AVAILABLE; the desktop app does not show them.
  const [cloud, setCloud] = useState<Record<CloudFeature | 'stats', boolean>>(() => {
    const on = !isDesktopApp();
    return { build: on, explain: on, history: on, share: on, stats: on };
  });
  const hideCloud = (f: CloudFeature) => {
    setCloud(c => ({ ...c, [f]: false }));
    showToast('That feature is not switched on yet.', 'info');
  };
  const [cloudDialog, setCloudDialog] = useState<CloudFeature | null>(null);
  const stats = useWorkflowStats(cloud.stats && missionsOpen, statsVersion);

  /** Puts a whole workflow on the canvas (AI draft, restored version). Keeps the saved id only when asked. */
  const loadWorkflowOntoCanvas = (wf: CanvasWorkflow, keepId = false) => {
    setNodes(wf.nodes as Node<PromptNodeData>[]);
    setEdges(wf.edges as Edge[]);
    setWorkflowTitle(wf.title);
    if (!keepId) setWorkflowId(undefined);
    setActiveSettingsNodeId(null);
    resetHistory();
    setTimeout(() => fitView({ duration: 350, padding: 0.2 }), 60);
  };

  // A node's Run button (new node types) asks the editor to run it through the engine
  const runnerRef = useRef(runner);
  runnerRef.current = runner;
  useEffect(() => {
    const onEngineRun = (e: Event) => {
      const detail = (e as CustomEvent<{ nodeId?: string; mode?: 'only' | 'from' }>).detail;
      if (!detail?.nodeId) return;
      if (runnerRef.current.running) {
        showToast('A run is already going. Wait for it, or press Stop.', 'info');
        return;
      }
      void (detail.mode === 'from' ? runnerRef.current.runFrom(detail.nodeId) : runnerRef.current.runOnly(detail.nodeId));
    };
    window.addEventListener(ENGINE_RUN_EVENT, onEngineRun);
    return () => window.removeEventListener(ENGINE_RUN_EVENT, onEngineRun);
  }, []);

  // "Open & run" from the gallery: press Run all once the template is drawn
  useEffect(() => {
    if (!initialWorkflow?.autoRun) return;
    const t = setTimeout(() => void runnerRef.current.runAll(), 700);
    return () => clearTimeout(t);
  }, [initialWorkflow]);

  // Pipeline doctor: checks the workflow half a second after the last change
  const [issues, setIssues] = useState<GraphIssue[]>([]);
  const [aiEstimate, setAiEstimate] = useState(0);
  const [doctorOpen, setDoctorOpen] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => {
      const graph = { nodes, edges } as unknown as WorkflowGraph;
      // The desktop app has no step limit (it uses its own keys), so the plan-limit warning never applies there
      setIssues(validateGraph(graph, { tier: engineTier }).filter(i => !(isDesktopApp() && i.code === 'PLAN_NODE_LIMIT')));
      setAiEstimate(estimateAiCalls(graph, engineTier));
    }, 500);
    return () => clearTimeout(t);
  }, [nodes, edges, engineTier]);

  const focusNode = (nodeId: string) => {
    const target = latestRef.current.nodes.find(n => n.id === nodeId);
    if (!target) return;
    setNodes(nds => nds.map(n => ({ ...n, selected: n.id === nodeId })));
    if (target.data.nodeType !== 'note') setActiveSettingsNodeId(nodeId);
    fitView({ nodes: [{ id: nodeId }], duration: 400, padding: 0.8, maxZoom: 1.1 });
  };

  /** What the connected steps gave last time, for hints and "Try it" in the settings. */
  const upstreamTextFor = (nodeId: string): string | undefined => {
    const parents = edges.filter(e => e.target === nodeId).map(e => nodes.find(n => n.id === e.source)).filter(Boolean) as Node<PromptNodeData>[];
    const text = parents.filter(p => p.data.nodeType !== 'system').map(p => p.data.output || '').filter(Boolean).join('\n\n');
    return text || undefined;
  };

  const onNodeDataChange = (id: string, newData: Partial<PromptNodeData>) => {
    setNodes(nds => nds.map(n => {
      if (n.id === id) {
        return { ...n, data: { ...n.data, ...newData } };
      }
      return n;
    }));
  };

  return (
    <RunStateContext.Provider value={runner.visual}>
    <div className={cn(
      // overflow-clip (not hidden): sliding panels start off-screen, and "hidden" lets focus scroll the whole canvas sideways
      "w-full h-full relative flex flex-col rounded-2xl overflow-clip border border-white/10 shadow-[0_8px_32px_rgba(0,0,0,0.3)] group/flow",
      toolMode === 'pan' && "is-pan-mode"
    )}>
      <div className="flex-1 w-full bg-transparent">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onNodeClick={onNodeClick}
          onPaneClick={() => setActiveSettingsNodeId(null)}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          defaultEdgeOptions={{ type: 'deletableEdge' }}
          connectionMode={ConnectionMode.Loose}
          connectionLineStyle={{ stroke: '#ff9b71', strokeWidth: 2 }}
          panOnDrag={toolMode === 'pan' ? true : [1, 2]}
          selectionOnDrag={toolMode === 'select'}
          selectionMode={SelectionMode.Partial}
          zoomOnScroll={true}
          panOnScroll={false}
          zoomOnPinch={true}
          zoomOnDoubleClick={false}
          panActivationKeyCode="Space"
          minZoom={0.15}
          maxZoom={2.5}
          autoPanOnNodeDrag={true}
          autoPanSpeed={25}
          nodeDragThreshold={1}
          elevateNodesOnSelect={true}
          fitView
          className="bg-transparent"
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} color="rgba(255,255,255,0.08)" gap={20} size={2} />
          <MiniMap
            position="bottom-left"
            pannable
            zoomable
            ariaLabel="Overview of the workflow"
            nodeColor={(n) => MINIMAP_COLORS[(n.data as PromptNodeData | undefined)?.nodeType ?? ''] ?? '#9ca3af'}
            nodeStrokeWidth={0}
            maskColor="rgba(0, 0, 0, 0.55)"
            style={{ backgroundColor: 'rgba(22, 24, 29, 0.9)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12 }}
          />
        </ReactFlow>
      </div>

      {/* Center Bottom Toolbar */}
      <div className="absolute bottom-6 inset-x-0 mx-auto w-fit z-20 pointer-events-none flex justify-center">
        <motion.div
          initial={{ y: 50, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ type: "spring", stiffness: 200, damping: 20, delay: 0.2 }}
          className="pointer-events-auto flex items-center gap-3 nowheel nopan nodrag font-mono text-xs"
        >
        <div className="flex items-center gap-2 px-3 py-2 bg-sf-1a1a1a/90 backdrop-blur-2xl border border-white/10 rounded-xl text-gray-400 shadow-xl shadow-black/40">
          <button
            onClick={onBackToDashboard}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-gray-200 hover:text-white transition-all text-xs font-sans font-medium active:scale-[0.97] shrink-0 border border-white/5"
            title="Return to Workflows Dashboard"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-copper-400" />
            <span>Dashboard</span>
          </button>
          
          <div className="w-[1px] h-4 bg-white/15"></div>

          <div className="flex items-center gap-1.5">
            <input 
              type="text" 
              value={workflowTitle}
              onChange={(e) => setWorkflowTitle(e.target.value)}
              className="bg-transparent border border-transparent hover:border-white/10 focus:border-copper-500/50 text-white font-display font-semibold focus:outline-none focus:ring-1 focus:ring-copper-500 rounded px-2 py-0.5 w-28 sm:w-36 placeholder-gray-500 transition-colors"
              placeholder="Untitled Pipeline"
            />
            <span className="text-[10px] text-gray-500 font-mono px-1 py-0.2 rounded bg-white/5 border border-white/5 hidden sm:inline-block">
              {nodes.length} {nodes.length === 1 ? 'node' : 'nodes'}
            </span>
          </div>
          
          <div className="w-[1px] h-4 bg-white/15"></div>
          
          {savedWorkflows.length > 0 && (
            <>
              <select 
                className="bg-transparent border-none text-gray-400 font-mono text-[10px] uppercase focus:outline-none focus:text-white cursor-pointer max-w-[110px] truncate"
                onChange={(e) => {
                  const id = e.target.value;
                  if (!id) return;
                  const tree = savedWorkflows.find(w => w.id === id);
                  if (tree) handleLoad(tree);
                }}
                value={workflowId || ''}
              >
                <option value="" className="bg-sf-1a1a1a">Load Saved...</option>
                {savedWorkflows.map(w => (
                  <option key={w.id} value={w.id} className="bg-sf-1a1a1a">{w.title}</option>
                ))}
              </select>
              <div className="w-[1px] h-4 bg-white/15"></div>
            </>
          )}

          <button 
            onClick={() => handleSave(false)} 
            disabled={isSaving}
            className={cn(
              "px-2.5 py-1 rounded-lg text-xs font-medium transition-all flex items-center gap-1 active:scale-[0.97]",
              saveStatus === 'saved' 
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30" 
                : "bg-copper-500/20 text-copper-300 hover:bg-copper-500/30 border border-copper-500/30"
            )}
          >
            {saveStatus === 'saved' ? (
              <>
                <Check className="w-3 h-3 text-emerald-400" />
                <span>Saved</span>
              </>
            ) : isSaving ? (
              <>
                <RefreshCw className="w-3 h-3 animate-spin text-copper-400" />
                <span>Saving...</span>
              </>
            ) : (
              <span>Save</span>
            )}
          </button>

          <div className="w-[1px] h-4 bg-white/15"></div>
          <button 
            onClick={() => { setNodes([]); setEdges([]); setWorkflowId(undefined); setWorkflowTitle('Untitled Pipeline'); setActiveSettingsNodeId(null); }} 
            className="hover:text-red-400 transition-colors px-1 text-xs"
            title="Clear canvas"
          >
            Clear
          </button>
          
          <div className="w-[1px] h-4 bg-white/15"></div>

          {/* Interactive Tool Selector: Pointer vs Hand */}
          <div className="flex items-center bg-black/40 border border-white/5 rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setToolMode('select')}
              className={cn(
                "p-1 rounded transition-colors",
                toolMode === 'select' 
                  ? "bg-white/15 text-white" 
                  : "text-gray-400 hover:text-gray-200 hover:bg-white/5"
              )}
              title="Select & connect nodes (V)"
            >
              <MousePointer className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setToolMode('pan')}
              className={cn(
                "p-1 rounded transition-colors",
                toolMode === 'pan' 
                  ? "bg-white/15 text-white" 
                  : "text-gray-400 hover:text-gray-200 hover:bg-white/5"
              )}
              title="Pan canvas (H or Space+Drag)"
            >
              <Hand className="w-3 h-3" />
            </button>
          </div>

          <div className="w-[1px] h-4 bg-white/15"></div>

          {/* Fit View Button */}
          <button
            type="button"
            onClick={() => fitView({ duration: 350, padding: 0.18 })}
            className="p-1.5 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white transition-all active:scale-95"
            title="Fit to view (F)"
          >
            <Maximize2 className="w-3 h-3" />
          </button>

          <div className="w-[1px] h-4 bg-white/15"></div>

          {/* Keyboard Shortcuts Helper Popover */}
          <div className="relative group/help">
            <button
              type="button"
              className="p-1.5 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white transition-all"
              title="Keyboard shortcuts"
            >
              <HelpCircle className="w-3 h-3" />
            </button>
            <div className="absolute bottom-full right-0 mb-2.5 hidden group-hover/help:flex flex-col gap-1.5 p-2.5 bg-sf-16181d/95 backdrop-blur-2xl border border-white/10 rounded-xl shadow-2xl text-[11px] font-sans text-gray-300 w-44 pointer-events-none z-50">
              <div className="text-[10px] font-mono uppercase text-gray-400 font-semibold tracking-wider pb-1 border-b border-white/10">Shortcuts</div>
              <div className="flex items-center justify-between"><span className="text-gray-400">Select Mode</span><kbd className="px-1.5 py-0.5 rounded bg-white/10 font-mono text-[10px] text-white">V</kbd></div>
              <div className="flex items-center justify-between"><span className="text-gray-400">Pan Canvas</span><kbd className="px-1.5 py-0.5 rounded bg-white/10 font-mono text-[10px] text-white">H / Space</kbd></div>
              <div className="flex items-center justify-between"><span className="text-gray-400">Fit to View</span><kbd className="px-1.5 py-0.5 rounded bg-white/10 font-mono text-[10px] text-white">F</kbd></div>
              <div className="flex items-center justify-between"><span className="text-gray-400">Delete Node</span><kbd className="px-1.5 py-0.5 rounded bg-white/10 font-mono text-[10px] text-white">Del</kbd></div>
            </div>
          </div>
        </div>
      </motion.div>
      </div>

      {/* Node palette: names and one-line help on hover, grouped, with search (src/components/branching) */}
      <NodePalette styles={NODE_CONFIG} onAdd={(type) => addNode(type as keyof typeof NODE_CONFIG)} />

      {/* Node Settings Editor Sidebar (Sliding from the LEFT, persists until cross button is clicked) */}
      <AnimatePresence>
        {activeNode && (
          <motion.div
            key="node-settings-editor"
            initial={{ x: -450, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: -450, opacity: 0 }}
            transition={{ type: "spring", stiffness: 350, damping: 32 }}
            onWheel={(e) => e.stopPropagation()}
            className="absolute top-4 left-4 bottom-4 w-[380px] max-w-[calc(100vw-32px)] bg-sf-16181d/95 backdrop-blur-3xl border border-white/10 rounded-2xl shadow-2xl flex flex-col z-30 overflow-hidden nowheel nopan nodrag"
          >
            <div className="flex flex-col h-full w-full">
              {/* Header */}
              <div className="flex items-center justify-between p-4 border-b border-white/10 bg-white/5 shrink-0">
                <div className="flex items-center gap-2">
                  <div className={cn("w-7 h-7 rounded-lg flex items-center justify-center border font-mono text-[10px] font-bold", NODE_CONFIG[activeNode.data.nodeType]?.bg, NODE_CONFIG[activeNode.data.nodeType]?.border, NODE_CONFIG[activeNode.data.nodeType]?.color)}>
                    {NODE_CONFIG[activeNode.data.nodeType]?.tag}
                  </div>
                  <div>
                    <h3 className="font-display font-semibold text-white text-sm">Node Settings</h3>
                    <p className="text-[10px] text-gray-400 font-mono">{NODE_CONFIG[activeNode.data.nodeType]?.title}</p>
                  </div>
                </div>
                <button 
                  onClick={() => setActiveSettingsNodeId(null)} 
                  className="w-7 h-7 flex items-center justify-center hover:bg-white/10 rounded-lg text-gray-400 hover:text-white transition-colors font-mono text-base leading-none active:scale-95"
                  title="Close Settings (×)"
                >
                  ×
                </button>
              </div>
              
              <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-5 custom-scrollbar" data-lenis-prevent="true">
                {/* Node menu: duplicate, and good next steps from the node catalog */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => duplicateNode(activeNode.id)}
                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-mono border border-white/10 bg-white/5 text-gray-200 hover:bg-white/10 transition-colors active:scale-[0.97]"
                      title="Make a copy of this node (Ctrl+D)"
                    >
                      Duplicate node
                    </button>
                    {activeNode.data.output && (
                      <button
                        type="button"
                        onClick={() => requestInspect(activeNode.id)}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] font-mono border border-white/10 bg-white/5 text-gray-200 hover:bg-white/10 transition-colors active:scale-[0.97]"
                      >
                        View result
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void runner.runFrom(activeNode.id)}
                      disabled={runner.running}
                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-mono border border-copper-500/30 bg-copper-500/10 text-copper-200 hover:bg-copper-500/20 transition-colors active:scale-[0.97] disabled:opacity-40"
                      title="Run this node and everything after it"
                    >
                      Run from here
                    </button>
                  </div>
                  {(getCatalogEntry(activeNode.data.nodeType)?.nextNodes ?? []).filter(t => NODE_CONFIG[t as keyof typeof NODE_CONFIG]).length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-mono text-gray-500 uppercase tracking-wider">Good next step</span>
                      {(getCatalogEntry(activeNode.data.nodeType)?.nextNodes ?? [])
                        .filter(t => NODE_CONFIG[t as keyof typeof NODE_CONFIG])
                        .map(t => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => addNode(t as keyof typeof NODE_CONFIG, { afterId: activeNode.id })}
                            className="px-2 py-1 rounded-md text-[10px] font-mono border border-copper-500/30 bg-copper-500/10 text-copper-300 hover:bg-copper-500/20 transition-colors"
                            title={getCatalogEntry(t)?.does}
                          >
                            + {getCatalogEntry(t)?.name}
                          </button>
                        ))}
                    </div>
                  )}
                  <p className="text-[11px] text-gray-500 leading-snug">{getCatalogEntry(activeNode.data.nodeType)?.does}</p>
                </div>

                {/* Title */}
                <div className="space-y-1.5">
                  <label className="text-xs font-mono font-semibold text-gray-400 uppercase tracking-wider">Node Title</label>
                  <input 
                    type="text" 
                    value={activeNode.data.title}
                    onChange={(e) => onNodeDataChange(activeNode.id, { title: e.target.value })}
                    className="w-full bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-copper-500/50 focus:ring-1 focus:ring-copper-500/50 transition-all"
                  />
                </div>
                
                {/* Node Type Switcher */}
                <div className="space-y-1.5">
                  <label className="text-xs font-mono font-semibold text-gray-400 uppercase tracking-wider">Node Archetype</label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {Object.entries(NODE_CONFIG).map(([type, cfg]) => {
                      const Icon = cfg.icon;
                      const isSelected = activeNode.data.nodeType === type;
                      return (
                        <button
                          key={type}
                          onClick={() => onNodeDataChange(activeNode.id, {
                            nodeType: type as keyof typeof NODE_CONFIG,
                            // A new type starts with its own working settings (title and text are kept)
                            ...(isV2NodeType(type)
                              ? Object.fromEntries(Object.entries(v2Defaults(type)).filter(([k]) => k !== 'title' && k !== 'description' && (activeNode.data as Record<string, unknown>)[k] === undefined))
                              : {}),
                          })}
                          className={cn(
                            "py-2 px-1 rounded-lg text-[10px] font-mono border transition-all flex flex-col items-center justify-center gap-1",
                            isSelected 
                              ? cn(cfg.bg, cfg.border, cfg.color, "shadow-inner font-bold ring-1 ring-white/20") 
                              : "bg-white/5 border-white/10 text-gray-400 hover:bg-white/10 hover:text-white"
                          )}
                          title={cfg.desc}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span>{cfg.tag}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* ROLE-SPECIFIC CONTROLS */}

                {/* 1. SYSTEM ROLE CONTROLS */}
                {activeNode.data.nodeType === 'system' && (
                  <div className="space-y-2 p-3 bg-blue-500/5 rounded-xl border border-blue-500/20">
                    <label className="text-xs font-mono font-semibold text-blue-300 uppercase tracking-wider flex items-center gap-1.5">
                      <Bot className="w-3.5 h-3.5 text-blue-400" />
                      Persona Presets
                    </label>
                    <div className="grid grid-cols-1 gap-1.5">
                      {SYSTEM_PERSONAS.map(p => (
                        <button
                          key={p.id}
                          onClick={() => onNodeDataChange(activeNode.id, { systemPersona: p.id, description: p.desc })}
                          className={cn(
                            "text-left p-2 rounded-lg border text-xs transition-all",
                            activeNode.data.systemPersona === p.id 
                              ? "bg-blue-500/20 border-blue-400/60 text-white font-medium shadow-sm" 
                              : "bg-black/30 border-white/5 text-gray-300 hover:bg-white/5 hover:text-white"
                          )}
                        >
                          <div className="font-semibold text-blue-300">{p.name}</div>
                          <div className="text-[10px] text-gray-400 line-clamp-1 mt-0.5">{p.desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* 2. DATA ROLE CONTROLS */}
                {activeNode.data.nodeType === 'data' && (
                  <div className="space-y-2 p-3 bg-purple-500/5 rounded-xl border border-purple-500/20">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-mono font-semibold text-purple-300 uppercase tracking-wider flex items-center gap-1.5">
                        <Database className="w-3.5 h-3.5 text-purple-400" />
                        Data Payload
                      </label>
                      <div className="flex gap-1">
                        <button
                          onClick={() => onNodeDataChange(activeNode.id, { dataMode: 'json' })}
                          className={cn("px-2 py-0.5 rounded text-[10px] font-mono", activeNode.data.dataMode !== 'kv' ? "bg-purple-500/30 text-purple-200 border border-purple-400/40" : "text-gray-400")}
                        >
                          JSON
                        </button>
                        <button
                          onClick={() => onNodeDataChange(activeNode.id, { dataMode: 'kv' })}
                          className={cn("px-2 py-0.5 rounded text-[10px] font-mono", activeNode.data.dataMode === 'kv' ? "bg-purple-500/30 text-purple-200 border border-purple-400/40" : "text-gray-400")}
                        >
                          KV
                        </button>
                      </div>
                    </div>

                    <div className="flex gap-1.5 flex-wrap">
                      {DATA_PRESETS.map(preset => (
                        <button
                          key={preset.id}
                          onClick={() => onNodeDataChange(activeNode.id, { dataPayload: preset.data, description: preset.name })}
                          className="px-2 py-1 bg-black/40 hover:bg-purple-500/20 text-[10px] font-mono text-purple-300 rounded border border-purple-500/30 transition-colors"
                        >
                          + {preset.name}
                        </button>
                      ))}
                    </div>

                    <textarea
                      value={activeNode.data.dataPayload || activeNode.data.description}
                      onChange={(e) => onNodeDataChange(activeNode.id, { dataPayload: e.target.value })}
                      rows={6}
                      className="w-full bg-black/60 border border-purple-500/20 rounded-lg p-2.5 font-mono text-xs text-purple-200 focus:outline-none focus:border-purple-400 custom-scrollbar leading-relaxed"
                      placeholder="Enter JSON or key-values..."
                    />
                  </div>
                )}

                {/* 3. BRANCH CONDITION CONTROLS */}
                {activeNode.data.nodeType === 'condition' && (
                  <div className="space-y-3 p-3 bg-amber-500/5 rounded-xl border border-amber-500/20">
                    <label className="text-xs font-mono font-semibold text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
                      <GitFork className="w-3.5 h-3.5 text-amber-400" />
                      Branch Routing Rule
                    </label>

                    <div className="space-y-1.5">
                      <span className="text-[10px] font-mono text-gray-400">Condition Type</span>
                      <select
                        value={activeNode.data.conditionRule || 'contains'}
                        onChange={(e) => onNodeDataChange(activeNode.id, { conditionRule: e.target.value as any })}
                        className="w-full bg-black/50 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-400 font-mono"
                      >
                        <option value="contains">Contains String</option>
                        <option value="not_contains">Does Not Contain</option>
                        <option value="length_gt">Length Greater Than</option>
                        <option value="regex">Matches Regex Pattern</option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <span className="text-[10px] font-mono text-gray-400">Target Match Value</span>
                      <input
                        type="text"
                        value={activeNode.data.conditionValue || ''}
                        onChange={(e) => onNodeDataChange(activeNode.id, { conditionValue: e.target.value })}
                        placeholder="e.g. success or 200"
                        className="w-full bg-black/50 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-400 font-mono"
                      />
                    </div>

                    <div className="text-[10px] font-mono text-gray-400 bg-black/40 p-2.5 rounded-lg border border-white/5 space-y-1.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-emerald-400">[TRUE]</span>
                        <span>Upper Right Handle connects to TRUE branch</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-rose-400">[FALSE]</span>
                        <span>Lower Right Handle connects to FALSE branch</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* 4. CODE SCRIPT CONTROLS */}
                {activeNode.data.nodeType === 'code' && (
                  <div className="space-y-2 p-3 bg-rose-500/5 rounded-xl border border-rose-500/20">
                    <label className="text-xs font-mono font-semibold text-rose-300 uppercase tracking-wider flex items-center gap-1.5">
                      <Code2 className="w-3.5 h-3.5 text-rose-400" />
                      JavaScript Logic
                    </label>

                    <div className="flex gap-1 flex-wrap">
                      {CODE_TEMPLATES.map(tmpl => (
                        <button
                          key={tmpl.id}
                          onClick={() => onNodeDataChange(activeNode.id, { codeScript: tmpl.code, description: tmpl.name })}
                          className="px-2 py-1 bg-black/40 hover:bg-rose-500/20 text-[10px] font-mono text-rose-300 rounded border border-rose-500/30 transition-colors"
                        >
                          + {tmpl.name}
                        </button>
                      ))}
                    </div>

                    <textarea
                      value={activeNode.data.codeScript || ''}
                      onChange={(e) => onNodeDataChange(activeNode.id, { codeScript: e.target.value })}
                      rows={6}
                      className="w-full bg-black/70 border border-rose-500/20 rounded-lg p-2.5 font-mono text-xs text-rose-200 focus:outline-none focus:border-rose-400 custom-scrollbar leading-relaxed"
                      placeholder="// Write JS here. 'input' contains upstream text.\nreturn input.toUpperCase();"
                    />
                  </div>
                )}

                {/* 5. MERGE AGGREGATOR CONTROLS */}
                {activeNode.data.nodeType === 'merge' && (
                  <div className="space-y-2 p-3 bg-teal-500/5 rounded-xl border border-teal-500/20">
                    <label className="text-xs font-mono font-semibold text-teal-300 uppercase tracking-wider flex items-center gap-1.5">
                      <GitMerge className="w-3.5 h-3.5 text-teal-400" />
                      Merge Strategy
                    </label>

                    <div className="grid grid-cols-1 gap-1.5">
                      {MERGE_STRATEGIES.map(s => (
                        <button
                          key={s.id}
                          onClick={() => onNodeDataChange(activeNode.id, { mergeStrategy: s.id as any })}
                          className={cn(
                            "text-left p-2 rounded-lg border text-xs font-mono transition-all",
                            activeNode.data.mergeStrategy === s.id
                              ? "bg-teal-500/20 border-teal-400/60 text-white font-medium shadow-sm"
                              : "bg-black/30 border-white/5 text-gray-300 hover:bg-white/5 hover:text-white"
                          )}
                        >
                          {s.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* 6. EVALUATION CONTROLS */}
                {activeNode.data.nodeType === 'evaluation' && (
                  <div className="space-y-2 p-3 bg-indigo-500/5 rounded-xl border border-indigo-500/20">
                    <label className="text-xs font-mono font-semibold text-indigo-300 uppercase tracking-wider flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" />
                      Evaluation Rubric
                    </label>

                    <div className="grid grid-cols-1 gap-1.5">
                      {EVAL_CRITERIA.map(c => (
                        <button
                          key={c.id}
                          onClick={() => onNodeDataChange(activeNode.id, { evalCriteria: c.id })}
                          className={cn(
                            "text-left p-2 rounded-lg border text-xs font-mono transition-all",
                            activeNode.data.evalCriteria === c.id
                              ? "bg-indigo-500/20 border-indigo-400/60 text-white font-medium shadow-sm"
                              : "bg-black/30 border-white/5 text-gray-300 hover:bg-white/5 hover:text-white"
                          )}
                        >
                          {c.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Branching v2: smart rules for If/Else, JSON answers for prompts, settings of the new node types */}
                {activeNode.data.nodeType === 'condition' && (
                  <ConditionRulesV2
                    data={activeNode.data}
                    onChange={(patch) => onNodeDataChange(activeNode.id, patch as Partial<PromptNodeData>)}
                    sample={upstreamTextFor(activeNode.id)}
                  />
                )}
                {activeNode.data.nodeType === 'prompt' && (
                  <PromptJsonToggle data={activeNode.data} onChange={(patch) => onNodeDataChange(activeNode.id, patch as Partial<PromptNodeData>)} />
                )}
                {isV2NodeType(activeNode.data.nodeType) && (
                  <NodeSettingsV2
                    data={activeNode.data}
                    onChange={(patch) => onNodeDataChange(activeNode.id, patch as Partial<PromptNodeData>)}
                    tier={engineTier}
                    upstreamText={upstreamTextFor(activeNode.id)}
                    onCaseRemoved={(caseId) => setEdges(eds => eds.filter(e => !(e.source === activeNode.id && e.sourceHandle === `case:${caseId}`)))}
                  />
                )}

                {/* AI Model Selection (For Prompt, System, Evaluation, Merge, and For Each when it asks the AI) */}
                {(['prompt', 'system', 'evaluation', 'merge'].includes(activeNode.data.nodeType) || (activeNode.data.nodeType === 'forEach' && activeNode.data.forEachMode === 'ai')) && (
                  <div className="space-y-2">
                    <label className="text-xs font-mono font-semibold text-gray-400 uppercase tracking-wider">AI Model</label>
                    <div className="space-y-2">
                      <CustomSelect 
                        value={activeNode.data.agentId}
                        options={AI_AGENTS}
                        onChange={(agentId) => {
                          const newAgent = AI_AGENTS.find(a => a.id === agentId)!;
                          if (isDesktopApp() && !isModelKeyConfigured(newAgent.models[0].id, newAgent.id)) {
                            openApiKeyModal({
                              agentId: newAgent.id,
                              modelId: newAgent.models[0].id,
                              modelName: newAgent.name,
                              errorMessage: `Please configure your API key for ${newAgent.name} to use this model provider.`
                            });
                          }
                          onNodeDataChange(activeNode.id, { agentId: newAgent.id, modelId: newAgent.models[0].id });
                        }}
                        renderValue={(agent) => (
                          <>
                            <AgentIcon agent={agent} className="w-4 h-4" badgeClassName="w-4 h-4" />
                            <span>{agent.name}</span>
                          </>
                        )}
                        renderOption={(agent) => (
                          <>
                            <AgentIcon agent={agent} className="w-4 h-4" badgeClassName="w-4 h-4" />
                            <span>{agent.name}</span>
                          </>
                        )}
                      />
                      
                      <CustomSelect 
                        value={activeNode.data.modelId}
                        options={(AI_AGENTS.find(a => a.id === activeNode.data.agentId) || AI_AGENTS[0]).models}
                        onChange={(modelId) => {
                          if (isDesktopApp() && !isModelKeyConfigured(modelId, activeNode.data.agentId)) {
                            openApiKeyModal({
                              agentId: activeNode.data.agentId,
                              modelId: modelId,
                              modelName: modelId,
                              errorMessage: `Please configure your API key for ${modelId} before executing pipeline nodes.`
                            });
                            onNodeDataChange(activeNode.id, { modelId });
                            return;
                          }
                          const currentAgent = AI_AGENTS.find(a => a.id === activeNode.data.agentId) || AI_AGENTS[0];
                          const selectedModelObj = currentAgent.models.find(m => m.id === modelId);
                          if (!isDesktopApp() && !isModelAllowedForTier(modelId, profile?.plan, (selectedModelObj as any)?.tier)) {
                            const req = (selectedModelObj as any)?.tier || getModelRequiredTier(modelId);
                            setUpgradeModal({
                              isOpen: true,
                              featureName: `Model ${selectedModelObj?.name || modelId}`,
                              requiredTier: req === 'ultimate' ? 'ultimate' : 'pro',
                              reason: `This model requires an active ${req.toUpperCase()} subscription. Upgrade your plan to use it in pipelines.`,
                            });
                            return;
                          }
                          onNodeDataChange(activeNode.id, { modelId });
                        }}
                        renderValue={(model) => {
                          const currentAgent = AI_AGENTS.find(a => a.id === activeNode.data.agentId) || AI_AGENTS[0];
                          return (
                            <>
                              <AgentIcon agent={currentAgent} model={model?.id} className="w-3.5 h-3.5" badgeClassName="w-4 h-4" />
                              <span className="font-mono text-xs">{model?.name}</span>
                            </>
                          );
                        }}
                        renderOption={(model) => {
                          const currentAgent = AI_AGENTS.find(a => a.id === activeNode.data.agentId) || AI_AGENTS[0];
                          const isDesktop = isDesktopApp();
                          const isAllowed = isDesktop || isModelAllowedForTier(model.id, profile?.plan);
                          const reqTier = getModelRequiredTier(model.id);
                          return (
                            <div className="flex items-center justify-between w-full">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <AgentIcon agent={currentAgent} model={model.id} className="w-3.5 h-3.5" badgeClassName="w-4 h-4" />
                                <span className="font-mono text-xs truncate">{model.name}</span>
                              </div>
                              {!isDesktop && (
                                !isAllowed ? (
                                  <span className="text-[10px] font-mono text-zinc-400 flex items-center gap-1 shrink-0 ml-1">
                                    <Lock className="w-2.5 h-2.5 text-zinc-400" />
                                    <span className="uppercase">{reqTier}</span>
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-mono text-teal-400 uppercase shrink-0 ml-1">
                                    {reqTier}
                                  </span>
                                )
                              )}
                            </div>
                          );
                        }}
                      />
                    </div>
                  </div>
                )}
                
                {/* Description / Prompt Context */}
                <div className="space-y-2 flex flex-col">
                  <label className="text-xs font-mono font-semibold text-gray-400 uppercase tracking-wider">
                    {activeNode.data.nodeType === 'system' ? 'Persona Rules' : 
                     activeNode.data.nodeType === 'output' ? 'Terminal Label / Note' :
                     activeNode.data.nodeType === 'code' ? 'Function Description' :
                     activeNode.data.nodeType === 'data' ? 'Dataset Note' :
                     isV2NodeType(activeNode.data.nodeType) ? 'Fallback input (used when nothing is connected)' :
                     'Prompt Context / Template'}
                  </label>
                  <textarea 
                    value={activeNode.data.description}
                    onChange={(e) => onNodeDataChange(activeNode.id, { description: e.target.value })}
                    className="w-full min-h-[140px] bg-black/50 border border-white/10 rounded-xl px-3 py-3 text-sm text-white focus:outline-none focus:border-copper-500/50 focus:ring-1 focus:ring-copper-500/50 transition-all resize-y custom-scrollbar font-mono text-xs leading-relaxed"
                    placeholder="Enter instructions, parameters or context for this node..."
                  />
                </div>
                
                <button 
                  onClick={async () => {
                    // New node types and smart rules only run through the workflow engine
                    if (needsEngine(activeNode.data)) {
                      requestEngineRun(activeNode.id, 'only');
                      return;
                    }
                    if (isDesktopApp() && !isModelKeyConfigured(activeNode.data.modelId, activeNode.data.agentId)) {
                      openApiKeyModal({
                        modelId: activeNode.data.modelId,
                        agentId: activeNode.data.agentId,
                        modelName: activeNode.data.modelId,
                        errorMessage: `Please configure your API key for ${activeNode.data.modelId} before testing this node.`
                      });
                      return;
                    }
                    const nodeAgent = AI_AGENTS.find(a => a.id === activeNode.data.agentId);
                    const nodeModel = nodeAgent?.models?.find((m: any) => m.id === activeNode.data.modelId);
                    const isAllowed = isDesktopApp() || isModelAllowedForTier(activeNode.data.modelId, profile?.plan, (nodeModel as any)?.tier);
                    if (!isAllowed) {
                      const req = (nodeModel as any)?.tier || getModelRequiredTier(activeNode.data.modelId);
                      setUpgradeModal({
                        isOpen: true,
                        featureName: `Model ${nodeModel?.name || activeNode.data.modelId}`,
                        requiredTier: req === 'ultimate' ? 'ultimate' : 'pro',
                        reason: `Model ${nodeModel?.name || activeNode.data.modelId} requires an active ${req.toUpperCase()} subscription. Upgrade your plan to execute this node.`,
                      });
                      return;
                    }
                    onNodeDataChange(activeNode.id, { status: 'running', output: undefined });
                    try {
                      let streamAcc = '';
                      const output = await testPrompt(
                        activeNode.data.modelId,
                        '',
                        activeNode.data.description || activeNode.data.title,
                        (token) => {
                          streamAcc += token;
                          onNodeDataChange(activeNode.id, { output: streamAcc });
                        }
                      );
                      onNodeDataChange(activeNode.id, { status: 'success', output });
                    } catch (err: any) {
                      const msg = err?.message || 'Execution failed';
                      if (isRefusalError(err)) {
                        onNodeDataChange(activeNode.id, {
                          status: 'error',
                          output: msg,
                          result: {
                            kind: 'text',
                            text: msg,
                            error: { code: 'CONTENT_REFUSED', message: msg, hint: 'Edit the step text and try again.' },
                            meta: { nodeId: activeNode.id, nodeType: String(activeNode.data.nodeType || 'prompt'), startedAt: new Date().toISOString(), durationMs: 0, aiCalls: 1 },
                          },
                        });
                      } else {
                        onNodeDataChange(activeNode.id, { status: 'error', output: msg });
                      }
                    }
                  }}
                  className="w-full py-3 bg-white text-black rounded-xl font-semibold text-xs uppercase tracking-wider flex items-center justify-center hover:bg-gray-200 transition-colors shadow-lg shrink-0 mt-4 active:scale-[0.98]"
                >
                  Test Single Node
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {nodes.length === 0 && !startDismissed && (
        <StartHere
          onStarter={() => {
            const starter = BEGINNER_TEMPLATES.find(t => t.id === STARTER_TEMPLATE_ID);
            if (starter) loadTemplateOntoCanvas(starter);
          }}
          onBlank={() => setStartDismissed(true)}
          onBuildForMe={cloud.build ? () => setCloudDialog('build') : undefined}
        />
      )}

      <BranchingTopBar
        nodeCount={countedNodes(nodes)}
        nodeLimit={nodeLimit}
        planLabel={planLabel}
        onPlanClick={openNodeLimitModal}
        canUndo={historyInfo.undo > 0}
        canRedo={historyInfo.redo > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onAutoArrange={handleAutoArrange}
        onExport={handleExport}
        onImport={() => showToast('Importing workflows is not available yet.', 'info')}
        missionsDone={missionsDone.length}
        onToggleMissions={() => setMissionsOpen(o => !o)}
        onShowTour={() => setTourOpen(true)}
        leading={
          <RunButtons
            running={runner.running}
            stopping={runner.stopping}
            stepActive={Boolean(runner.step)}
            canRun={countedNodes(nodes) > 0}
            aiEstimate={aiEstimate}
            onRunAll={() => { setDoctorOpen(false); void runner.runAll(); }}
            onStop={runner.stop}
            onStartSteps={() => { setDoctorOpen(false); runner.startSteps(); }}
          />
        }
        trailing={
          <>
            <CloudButtons show={cloud} onOpen={(f) => { setDoctorOpen(false); setCloudDialog(f); }} />
            <DoctorChip issues={issues} open={doctorOpen} onToggle={() => setDoctorOpen(o => !o)} />
          </>
        }
      />
      <DoctorPanel
        open={doctorOpen}
        issues={issues}
        onClose={() => setDoctorOpen(false)}
        onFocus={(issue) => { if (issue.nodeId) { setDoctorOpen(false); focusNode(issue.nodeId); } }}
      />
      <StepCard
        step={runner.step}
        running={runner.running}
        nextTitle={runner.step ? nodes.find(n => n.id === runner.step!.order[runner.step!.index])?.data.title ?? null : null}
        onNext={() => void runner.nextStep()}
        onExit={runner.exitSteps}
      />
      {ask.element}
      <BuildForMeDialog
        open={cloudDialog === 'build'}
        onClose={() => setCloudDialog(null)}
        onUse={(wf) => loadWorkflowOntoCanvas(wf)}
        onUnavailable={() => hideCloud('build')}
      />
      <ExplainDialog
        open={cloudDialog === 'explain'}
        onClose={() => setCloudDialog(null)}
        workflow={{ title: workflowTitle, nodes, edges }}
        onFocus={focusNode}
        titleOf={(nodeId) => nodes.find(n => n.id === nodeId)?.data.title}
        onUnavailable={() => hideCloud('explain')}
      />
      <HistoryDialog
        open={cloudDialog === 'history'}
        onClose={() => setCloudDialog(null)}
        workflowId={workflowId}
        onRestored={(wf) => { loadWorkflowOntoCanvas(wf, true); showToast('Version restored.', 'success'); }}
        onUnavailable={() => hideCloud('history')}
      />
      <ShareDialog
        open={cloudDialog === 'share'}
        onClose={() => setCloudDialog(null)}
        workflowId={workflowId}
        onUnavailable={() => hideCloud('share')}
      />
      <GuidedTour open={tourOpen} onClose={closeTour} />
      <MissionsPanel open={missionsOpen} done={missionsDone} onClose={() => setMissionsOpen(false)} extra={stats ? <StatsStrip stats={stats} /> : null} />
      <ResultInspector
        open={Boolean(inspectId && nodes.some(n => n.id === inspectId))}
        title={nodes.find(n => n.id === inspectId)?.data.title || 'Result'}
        text={nodes.find(n => n.id === inspectId)?.data.output || ''}
        onClose={() => setInspectId(null)}
      />
      <Confetti burst={confettiBurst} />

      {!isDesktopApp() && (
        <UpgradeModal
          isModel={upgradeModal.featureName?.startsWith('Model ')}
          isOpen={upgradeModal.isOpen}
          onClose={() => setUpgradeModal({ isOpen: false })}
          featureName={upgradeModal.featureName}
          requiredTier={upgradeModal.requiredTier}
          reason={upgradeModal.reason}
        />
      )}
    </div>
    </RunStateContext.Provider>
  );
}

function formatRelativeTime(dateString?: string): string {
  if (!dateString) return 'Recently';
  try {
    const diffMs = Date.now() - new Date(dateString).getTime();
    if (isNaN(diffMs)) return 'Recently';
    const diffSec = Math.floor(diffMs / 1000);
    if (diffSec < 60) return 'Just now';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 30) return `${diffDays}d ago`;
    return new Date(dateString).toLocaleDateString();
  } catch {
    return 'Recently';
  }
}

function getWorkflowArchetypes(nodesRaw: any): string[] {
  let nodes: any[] = [];
  if (Array.isArray(nodesRaw)) {
    nodes = nodesRaw;
  } else if (typeof nodesRaw === 'string') {
    try {
      nodes = JSON.parse(nodesRaw);
    } catch {
      nodes = [];
    }
  }
  const types = new Set<string>();
  nodes.forEach(n => {
    if (n?.data?.nodeType) types.add(n.data.nodeType);
  });
  return Array.from(types);
}

function getNodeCount(nodesRaw: any): number {
  if (Array.isArray(nodesRaw)) return nodesRaw.length;
  if (typeof nodesRaw === 'string') {
    try {
      return JSON.parse(nodesRaw).length;
    } catch {
      return 0;
    }
  }
  return 0;
}

interface WorkflowDashboardProps {
  onOpenWorkflow: (wf: { id?: string; title: string; nodes: any; edges: any; autoRun?: boolean }) => void;
  onCreateNew: () => void;
}

function WorkflowDashboard({ onOpenWorkflow, onCreateNew }: WorkflowDashboardProps) {
  const [savedWorkflows, setSavedWorkflows] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'all' | 'saved' | 'templates'>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [levelFilter, setLevelFilter] = useState<TemplateLevel | 'all'>('all');
  const { profile: dashProfile } = useUserProfile();
  const dashTier = normalizeTier(dashProfile?.plan);
  const dashPlan: 'free' | 'pro' | 'ultimate' = dashTier === 'free' ? 'free' : dashTier === 'ultimate' ? 'ultimate' : 'pro';
  const planLimits = { free: TIER_LIMITS.free.dagNodeLimit, pro: TIER_LIMITS.pro.dagNodeLimit, ultimate: TIER_LIMITS.ultimate.dagNodeLimit };
  const showPlanFit = !isDesktopApp();

  const fetchWorkflows = async () => {
    try {
      const data = await loadWorkflows();
      setSavedWorkflows(Array.isArray(data) ? data : []);
    } catch (e) {
      console.error('Failed to load workflows', e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchWorkflows();
  }, []);

  // Keyboard shortcut '/' to search, 'Esc' to clear/cancel
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement !== searchInputRef.current) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape') {
        setDeleteConfirmId(null);
        if (document.activeElement === searchInputRef.current) {
          searchInputRef.current?.blur();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await deleteWorkflow(id);
      setSavedWorkflows(prev => prev.filter(w => w.id !== id));
      setDeleteConfirmId(null);
    } catch (err) {
      console.error('Failed to delete workflow', err);
    }
  };

  const handleDuplicate = async (wf: any, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const nodes = typeof wf.nodes === 'string' ? JSON.parse(wf.nodes) : wf.nodes;
      const edges = typeof wf.edges === 'string' ? JSON.parse(wf.edges) : wf.edges;
      const clone = {
        title: `${wf.title || 'Pipeline'} (Copy)`,
        nodes,
        edges,
      };
      const created = await saveWorkflow(clone);
      setSavedWorkflows(prev => [created, ...prev]);
      setCopiedId(created.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch (err) {
      console.error('Failed to duplicate workflow', err);
    }
  };

  // Filter saved workflows
  const filteredSaved = savedWorkflows.filter(wf => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    const titleMatch = (wf.title || '').toLowerCase().includes(q);
    const nodesStr = typeof wf.nodes === 'string' ? wf.nodes.toLowerCase() : JSON.stringify(wf.nodes || []).toLowerCase();
    return titleMatch || nodesStr.includes(q);
  });

  // Filter curated templates
  const filteredTemplates = ALL_TEMPLATES.filter(tpl => {
    if (levelFilter !== 'all' && levelOf(tpl) !== levelFilter) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      tpl.title.toLowerCase().includes(q) ||
      tpl.description.toLowerCase().includes(q) ||
      tpl.tag.toLowerCase().includes(q) ||
      tpl.category.toLowerCase().includes(q)
    );
  });

  const hasAnyMatches = filteredSaved.length > 0 || filteredTemplates.length > 0;

  return (
    <div className="relative w-full h-full flex flex-col min-h-0 bg-black/60 backdrop-blur-2xl border border-white/10 rounded-2xl overflow-hidden shadow-[0_25px_70px_rgba(0,0,0,0.9)]">
      <div className="absolute inset-x-0 top-0 h-[1.5px] glass-specular-line pointer-events-none z-20" />
      {/* Top Header Bar */}
      <div className="px-6 py-4 border-b border-white/10 bg-black/40 backdrop-blur-xl flex flex-wrap items-center justify-between gap-4 shrink-0 relative z-10">
        <div>
          <h1 className="text-base font-semibold text-white tracking-tight">
            Workflows
          </h1>
          <p className="text-xs text-neutral-400 mt-0.5">
            Design, test, and run multi-step prompt pipelines.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={fetchWorkflows}
            title="Refresh workflows"
            className="p-2 rounded-lg border border-white/10 bg-black/40 hover:bg-black/70 backdrop-blur-md text-neutral-400 hover:text-white transition-colors"
          >
            <RefreshCw className={cn("w-3.5 h-3.5", isLoading && "animate-spin text-copper-400")} />
          </button>
          <button
            onClick={onCreateNew}
            className="px-3.5 py-1.5 rounded-lg bg-white hover:bg-neutral-200 text-black font-medium text-xs flex items-center gap-1.5 transition-colors shadow-sm active:scale-[0.98]"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>New Workflow</span>
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-6 space-y-6" data-lenis-prevent="true">
        {/* Controls Toolbar: Search, Filters, View Mode */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          {/* Search */}
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search workflows and templates..."
              className="w-full pl-9 pr-8 py-1.5 text-xs bg-black/50 backdrop-blur-md border border-white/10 rounded-lg text-white placeholder-neutral-500 focus:outline-none focus:border-white/25 focus:bg-black/80 transition-all shadow-[inset_0_1px_3px_rgba(0,0,0,0.6)]"
            />
            {searchQuery ? (
              <button aria-label="Clear search" 
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono text-neutral-500 bg-white/5 px-1.5 py-0.5 rounded border border-white/5 pointer-events-none">
                /
              </span>
            )}
          </div>

          {/* Filter Tabs & Layout Toggle */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center bg-black/40 backdrop-blur-md border border-white/10 rounded-lg p-0.5 text-xs">
              <button
                onClick={() => setActiveTab('all')}
                className={cn(
                  "px-3 py-1 rounded-md transition-colors text-xs font-medium",
                  activeTab === 'all' ? "bg-white/10 text-white shadow-sm" : "text-neutral-400 hover:text-neutral-200"
                )}
              >
                All
              </button>
              <button
                onClick={() => setActiveTab('saved')}
                className={cn(
                  "px-3 py-1 rounded-md transition-colors text-xs font-medium flex items-center gap-1.5",
                  activeTab === 'saved' ? "bg-white/10 text-white shadow-sm" : "text-neutral-400 hover:text-neutral-200"
                )}
              >
                <span>Saved</span>
                {savedWorkflows.length > 0 && (
                  <span className="text-[10px] text-neutral-400">({savedWorkflows.length})</span>
                )}
              </button>
              <button
                onClick={() => setActiveTab('templates')}
                className={cn(
                  "px-3 py-1 rounded-md transition-colors text-xs font-medium",
                  activeTab === 'templates' ? "bg-white/10 text-white shadow-sm" : "text-neutral-400 hover:text-neutral-200"
                )}
              >
                Templates ({ALL_TEMPLATES.length})
              </button>
            </div>

            <div className="flex items-center bg-black/40 backdrop-blur-md border border-white/10 rounded-lg p-0.5">
              <button
                onClick={() => setViewMode('grid')}
                className={cn(
                  "p-1.5 rounded-md transition-colors",
                  viewMode === 'grid' ? "bg-white/10 text-white" : "text-neutral-400 hover:text-neutral-200"
                )}
                title="Grid View"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setViewMode('list')}
                className={cn(
                  "p-1.5 rounded-md transition-colors",
                  viewMode === 'list' ? "bg-white/10 text-white" : "text-neutral-400 hover:text-neutral-200"
                )}
                title="List View"
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Global Empty State if Search yields 0 */}
        {!hasAnyMatches && searchQuery.trim() && (
          <div className="border border-white/10 rounded-xl p-10 text-center flex flex-col items-center justify-center bg-black/40 backdrop-blur-md">
            <Search className="w-6 h-6 text-neutral-500 mb-2" />
            <div className="text-sm font-medium text-white">No matching workflows</div>
            <div className="text-xs text-neutral-400 mt-1 max-w-sm">
              No workflows or templates matched "{searchQuery}".
            </div>
            <button
              onClick={() => setSearchQuery('')}
              className="mt-4 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs font-medium transition-colors"
            >
              Clear search
            </button>
          </div>
        )}

        {/* Section 1: Saved Workflows */}
        {activeTab !== 'templates' && (
          <>
            {filteredSaved.length > 0 ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-medium text-neutral-400 uppercase tracking-wider">
                    My Workflows ({filteredSaved.length})
                  </h2>
                </div>

                {viewMode === 'grid' ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {filteredSaved.map(wf => {
                      const archetypes = getWorkflowArchetypes(wf.nodes);
                      const nodeCount = getNodeCount(wf.nodes);
                      const isConfirming = deleteConfirmId === wf.id;

                      return (
                        <div
                          key={wf.id}
                          onClick={() => onOpenWorkflow(wf)}
                          className="group relative bg-black/40 hover:bg-black/60 backdrop-blur-xl border border-white/[0.08] hover:border-white/20 rounded-xl p-4 transition-all duration-200 cursor-pointer flex flex-col justify-between shadow-[0_8px_24px_rgba(0,0,0,0.5)] hover:shadow-[0_12px_32px_rgba(0,0,0,0.7)]"
                        >
                          <div className="space-y-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="text-sm font-medium text-white group-hover:text-copper-400 transition-colors truncate">
                                {wf.title || 'Untitled Pipeline'}
                              </h3>
                              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity" onClick={(e) => e.stopPropagation()}>
                                {isConfirming ? (
                                  <div className="flex items-center gap-1">
                                    <button
                                      onClick={(e) => { e.stopPropagation(); setDeleteConfirmId(null); }}
                                      className="px-2 py-0.5 text-[10px] rounded bg-white/10 hover:bg-white/20 text-neutral-300 transition-colors"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      onClick={(e) => handleDelete(wf.id, e)}
                                      className="px-2 py-0.5 text-[10px] rounded bg-red-500/20 hover:bg-red-500/30 text-red-300 border border-red-500/30 transition-colors"
                                    >
                                      Delete
                                    </button>
                                  </div>
                                ) : (
                                  <>
                                    <button
                                      onClick={(e) => handleDuplicate(wf, e)}
                                      title="Duplicate"
                                      className="p-1 rounded text-neutral-400 hover:text-white hover:bg-white/10 transition-colors"
                                    >
                                      {copiedId === wf.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                                    </button>
                                    <button
                                      onClick={(e) => { e.stopPropagation(); setDeleteConfirmId(wf.id); }}
                                      title="Delete"
                                      className="p-1 rounded text-neutral-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 text-xs text-neutral-400">
                              <Clock className="w-3 h-3 text-neutral-500 shrink-0" />
                              <span>{formatRelativeTime(wf.updatedAt)}</span>
                              <span>•</span>
                              <span>{nodeCount} {nodeCount === 1 ? 'node' : 'nodes'}</span>
                            </div>

                            {/* Minimal Archetype tags */}
                            {archetypes.length > 0 && (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {archetypes.map(t => {
                                  const cfg = (NODE_CONFIG as any)[t];
                                  if (!cfg) return null;
                                  return (
                                    <span
                                      key={t}
                                      className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-white/[0.04] text-neutral-400 border border-white/5"
                                    >
                                      {cfg.title.split(' ')[0]}
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                          </div>

                          <div className="pt-3 mt-3 border-t border-white/5 flex items-center justify-between text-xs text-neutral-400 group-hover:text-white transition-colors">
                            <span>Open workflow</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="divide-y divide-white/5 border border-white/10 rounded-xl overflow-hidden bg-black/40 backdrop-blur-xl shadow-[0_8px_24px_rgba(0,0,0,0.5)]">
                    {filteredSaved.map(wf => {
                      const nodeCount = getNodeCount(wf.nodes);
                      const isConfirming = deleteConfirmId === wf.id;

                      return (
                        <div
                          key={wf.id}
                          onClick={() => onOpenWorkflow(wf)}
                          className="px-4 py-3 hover:bg-white/[0.04] cursor-pointer flex items-center justify-between gap-4 transition-colors group"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium text-white group-hover:text-copper-400 transition-colors truncate">
                              {wf.title || 'Untitled Pipeline'}
                            </div>
                            <div className="text-[11px] text-neutral-400 flex items-center gap-2 mt-0.5">
                              <span>{nodeCount} nodes</span>
                              <span>•</span>
                              <span>Updated {formatRelativeTime(wf.updatedAt)}</span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                            {isConfirming ? (
                              <div className="flex items-center gap-1">
                                <button
                                  onClick={(e) => { e.stopPropagation(); setDeleteConfirmId(null); }}
                                  className="px-2 py-0.5 text-[10px] rounded bg-white/10 hover:bg-white/20 text-neutral-300"
                                >
                                  Cancel
                                </button>
                                <button
                                  onClick={(e) => handleDelete(wf.id, e)}
                                  className="px-2 py-0.5 text-[10px] rounded bg-red-500/20 text-red-300 border border-red-500/30"
                                >
                                  Delete
                                </button>
                              </div>
                            ) : (
                              <>
                                <button
                                  onClick={(e) => handleDuplicate(wf, e)}
                                  title="Duplicate"
                                  className="p-1.5 text-neutral-400 hover:text-white rounded hover:bg-white/5"
                                >
                                  {copiedId === wf.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                                </button>
                                <button
                                  onClick={(e) => { e.stopPropagation(); setDeleteConfirmId(wf.id); }}
                                  title="Delete"
                                  className="p-1.5 text-neutral-400 hover:text-red-400 rounded hover:bg-red-500/10"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => onOpenWorkflow(wf)}
                                  className="px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 text-neutral-300 hover:text-white text-xs font-medium flex items-center gap-1"
                                >
                                  <span>Open</span>
                                  <ChevronRight className="w-3 h-3" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              activeTab === 'saved' && !searchQuery.trim() && (
                <div className="py-16 text-center flex flex-col items-center justify-center">
                  <div className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 text-neutral-400 flex items-center justify-center mb-3">
                    <FolderOpen className="w-5 h-5" />
                  </div>
                  <div className="text-sm font-medium text-white">No saved workflows</div>
                  <p className="text-xs text-neutral-400 max-w-sm mt-1">
                    Create a blank workflow or start from a curated template.
                  </p>
                  <button
                    onClick={onCreateNew}
                    className="mt-4 px-3.5 py-1.5 rounded-lg bg-white text-black hover:bg-neutral-200 text-xs font-medium transition-colors flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span>Create Workflow</span>
                  </button>
                </div>
              )
            )}
          </>
        )}

        {/* Section 2: Templates */}
        {activeTab !== 'saved' && filteredTemplates.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-medium text-neutral-400 uppercase tracking-wider">
                Templates ({filteredTemplates.length})
              </h2>
              <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="Template level">
                {(['all', ...TEMPLATE_LEVELS] as const).map(level => (
                  <button
                    key={level}
                    type="button"
                    role="radio"
                    aria-checked={levelFilter === level}
                    onClick={() => setLevelFilter(level)}
                    className={cn(
                      "px-2 py-0.5 rounded-md text-[11px] transition-colors",
                      levelFilter === level ? "bg-white/10 text-white" : "text-neutral-500 hover:text-neutral-200"
                    )}
                  >
                    {level === 'all' ? 'All' : level}
                  </button>
                ))}
              </div>
            </div>

            {viewMode === 'grid' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {filteredTemplates.map(tpl => (
                  <div
                    key={tpl.id}
                    onClick={() => onOpenWorkflow({
                      id: undefined,
                      title: tpl.title,
                      nodes: tpl.nodes,
                      edges: tpl.edges,
                    })}
                    className="group relative bg-black/40 hover:bg-black/60 backdrop-blur-xl border border-white/[0.08] hover:border-white/20 rounded-xl p-4 transition-all duration-200 cursor-pointer flex flex-col justify-between shadow-[0_8px_24px_rgba(0,0,0,0.5)] hover:shadow-[0_12px_32px_rgba(0,0,0,0.7)]"
                  >
                    <div className="space-y-2.5">
                      <TemplateThumb nodes={tpl.nodes} edges={tpl.edges} className="w-full h-16 rounded-lg bg-white/[0.02] border border-white/5 group-hover:border-white/10 transition-colors" />
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2 py-0.5 text-[11px] font-medium rounded-md bg-white/5 text-neutral-300">
                          {tpl.category}
                        </span>
                        <span className="flex items-center gap-1.5">
                          {showPlanFit && (() => {
                            const fit = planFit(stepCount(tpl), dashPlan, planLimits);
                            return fit.fits ? (
                              <span className="px-1.5 py-0.5 text-[10px] rounded-md bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">Fits your plan</span>
                            ) : (
                              <span className="px-1.5 py-0.5 text-[10px] rounded-md bg-amber-500/10 text-amber-200 border border-amber-500/20">Needs {fit.needs}</span>
                            );
                          })()}
                          <span className="text-xs text-neutral-500 font-mono">
                            {stepCount(tpl)} steps
                          </span>
                        </span>
                      </div>

                      <div>
                        <h3 className="text-sm font-medium text-neutral-100 group-hover:text-copper-400 transition-colors">
                          {tpl.title}
                        </h3>
                        <p className="text-xs text-neutral-400 mt-1 line-clamp-2 leading-relaxed">
                          {tpl.description}
                        </p>
                      </div>
                    </div>

                    <div className="pt-3 mt-3 border-t border-white/5 flex items-center justify-between text-xs text-neutral-400 group-hover:text-white transition-colors">
                      <span className="text-neutral-500">{levelOf(tpl)}</span>
                      <span className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenWorkflow({ id: undefined, title: tpl.title, nodes: tpl.nodes, edges: tpl.edges, autoRun: true });
                          }}
                          className="px-2 py-0.5 rounded-md text-[11px] font-medium text-copper-300 bg-copper-500/10 border border-copper-500/25 hover:bg-copper-500/20 transition-colors"
                          title="Open this template and press Run all for you"
                        >
                          Open &amp; run
                        </button>
                        <span className="flex items-center gap-1 font-medium">
                          Use template <ChevronRight className="w-3.5 h-3.5" />
                        </span>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="divide-y divide-white/5 border border-white/10 rounded-xl overflow-hidden bg-black/40 backdrop-blur-xl shadow-[0_8px_24px_rgba(0,0,0,0.5)]">
                {filteredTemplates.map(tpl => (
                  <div
                    key={tpl.id}
                    onClick={() => onOpenWorkflow({
                      id: undefined,
                      title: tpl.title,
                      nodes: tpl.nodes,
                      edges: tpl.edges,
                    })}
                    className="px-4 py-3 hover:bg-white/[0.04] cursor-pointer flex items-center justify-between gap-4 transition-colors group"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-white group-hover:text-copper-400 transition-colors truncate">
                          {tpl.title}
                        </span>
                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-white/5 text-neutral-400">
                          {tpl.category}
                        </span>
                      </div>
                      <p className="text-[11px] text-neutral-400 truncate mt-0.5">
                        {tpl.description}
                      </p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-[11px] text-neutral-500 font-mono hidden sm:inline">
                        {stepCount(tpl)} steps · {levelOf(tpl)}
                      </span>
                      <button
                        onClick={() => onOpenWorkflow({
                          id: undefined,
                          title: tpl.title,
                          nodes: tpl.nodes,
                          edges: tpl.edges,
                        })}
                        className="px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 text-neutral-300 hover:text-white text-xs font-medium flex items-center gap-1 transition-colors"
                      >
                        <span>Use</span>
                        <ChevronRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function BranchingChat() {
  const [view, setView] = useState<'dashboard' | 'editor'>('dashboard');
  const [currentWorkflow, setCurrentWorkflow] = useState<{
    id?: string;
    title: string;
    nodes: any;
    edges: any;
    autoRun?: boolean;
  } | null>(null);

  const handleOpenWorkflow = (wf: { id?: string; title: string; nodes: any; edges: any; autoRun?: boolean }) => {
    setCurrentWorkflow(wf);
    setView('editor');
  };

  const handleCreateNew = () => {
    setCurrentWorkflow({
      id: undefined,
      title: 'New Pipeline',
      nodes: initialNodes,
      edges: initialEdges,
    });
    setView('editor');
  };

  const isDesktop = isDesktopApp();

  // A shared link (?shared=<token>) opens a preview with "Copy to my workspace"
  const [searchParams, setSearchParams] = useSearchParams();
  // Closing remembers the token too, so the window closes even if the address bar cannot be changed
  const [dismissedShared, setDismissedShared] = useState<string | null>(null);
  const sharedParam = searchParams.get('shared');
  const sharedToken = sharedParam && sharedParam !== dismissedShared ? sharedParam : null;
  const closeShared = () => {
    setDismissedShared(sharedParam);
    const next = new URLSearchParams(searchParams);
    next.delete('shared');
    setSearchParams(next, { replace: true });
  };

  return (
    <PageTransition className={cn(isDesktop ? "h-full" : "h-full flex-1 flex flex-col min-h-0")}>
      <div className={cn(
        "w-full p-4 sm:p-6 flex flex-col min-h-0",
        isDesktop ? "h-full" : "h-[calc(100vh-80px)]"
      )}>
        {view === 'dashboard' ? (
          <WorkflowDashboard
            onOpenWorkflow={handleOpenWorkflow}
            onCreateNew={handleCreateNew}
          />
        ) : (
          <ReactFlowProvider>
            <FlowEditor
              initialWorkflow={currentWorkflow}
              onBackToDashboard={() => setView('dashboard')}
            />
          </ReactFlowProvider>
        )}
      </div>
      <div className="fixed inset-0 z-[70] pointer-events-none [&>*]:pointer-events-auto">
        <SharedWorkflowDialog
          token={sharedToken}
          onClose={closeShared}
          onCopy={(wf) => handleOpenWorkflow({ id: undefined, title: wf.title, nodes: wf.nodes, edges: wf.edges })}
        />
      </div>
    </PageTransition>
  );
}

