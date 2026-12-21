import React, { useState, useEffect } from 'react';
import {
  ArrowRightLeft,
  X,
  Plus,
  ExternalLink,
  RefreshCw,
  Sparkles,
  AlertCircle,
  Search,
} from 'lucide-react';
import { Surface } from '../common/Surface';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { AITool, RequirementToolComparison } from '../../types';
import { apiClient } from '../../api/client';
import { MarketTierBadge } from './MarketTierBadge';
import { sanitizeExternalNavigationUrl } from '../../utils/urlSecurity';

export interface ToolComparisonViewProps {
  allCatalogTools: AITool[];
  selectedToolIds: string[];
  onRemoveTool: (toolId: string) => void;
  onAddTool: (toolId: string) => void;
  onReplaceTools?: (toolIds: string[]) => void;
  onClearAll: () => void;
  /** Owned by the page, so the comparison is still there after switching Wallet tabs */
  session?: ComparisonSession;
}

export interface ComparisonSession {
  requirementText?: string;
  customTools?: CustomToolEntry[];
  result?: RequirementToolComparison | null;
  /** The selection that `result` was made for */
  resultKey?: string;
}

/** The server's limits (2 to 60 characters, no markup), plus at least one letter. */
export const getToolNameError = (name: string): string | null => {
  const value = name.trim();
  if (value.length < 2 || value.length > 60) return 'Enter a tool name of 2 to 60 characters.';
  if (!/^[\p{L}\p{N}]/u.test(value) || /[<>{}=`\\]/.test(value) || !/\p{L}/u.test(value)) {
    return 'Enter a real tool name, such as "Antigravity". It must start with a letter or number and cannot contain symbols like < > { }.';
  }
  return null;
};

interface CustomToolEntry {
  id: string;
  name: string;
  notes?: string;
}

interface ParsedComparisonQuery {
  isVsQuery: boolean;
  catalogMatches: AITool[];
  customToolNames: string[];
  extractedRequirement?: string;
}

function parseComparisonInput(query: string, catalog: AITool[]): ParsedComparisonQuery {
  const vsMatch = query.match(/\b(?:vs\.?|versus)\b/i);
  if (!vsMatch) {
    return { isVsQuery: false, catalogMatches: [], customToolNames: [] };
  }

  let working = query.trim();
  let extractedRequirement: string | undefined;

  // Separate optional trailing task requirement clause ("... for coding React apps")
  const forIdx = working.search(/\s+\b(?:for|to)\b\s+/i);
  const vsIdx = working.search(/\b(?:vs\.?|versus)\b/i);
  if (forIdx > vsIdx && forIdx !== -1) {
    const reqPart = working
      .slice(forIdx)
      .replace(/^\s+\b(?:for|to)\b\s+/i, '')
      .trim();
    if (reqPart.length >= 2) {
      extractedRequirement = reqPart;
      working = working.slice(0, forIdx).trim();
    }
  }

  const segments = working
    .split(/\b(?:vs\.?|versus|,|and)\b/i)
    .map((s) => s.replace(/^(?:compare|between|use|should i use)\s+/i, '').trim())
    .filter((s) => s.length >= 2);

  if (segments.length < 2) {
    return { isVsQuery: false, catalogMatches: [], customToolNames: [] };
  }

  const catalogMatches: AITool[] = [];
  const customToolNames: string[] = [];
  const seenCatalogIds = new Set<string>();
  const seenCustomLower = new Set<string>();

  for (const rawSeg of segments) {
    if (catalogMatches.length + customToolNames.length >= 4) break;
    const seg = rawSeg.toLowerCase();

    const exactMatch = catalog.find(
      (t) =>
        !seenCatalogIds.has(t.id) &&
        (t.name.toLowerCase() === seg ||
          t.id.toLowerCase() === seg ||
          (seg === 'copilot' &&
            (t.id.toLowerCase() === 'tool-microsoft-copilot' ||
              t.name.toLowerCase() === 'microsoft copilot')) ||
          (seg !== 'copilot' && t.id.toLowerCase() === `tool-${seg}`))
    );
    const prefixOrTagMatch =
      exactMatch ||
      catalog.find(
        (t) =>
          !seenCatalogIds.has(t.id) &&
          (t.name.toLowerCase().startsWith(seg) || t.id.toLowerCase() === `tool-${seg}`)
      );
    const partial =
      prefixOrTagMatch ||
      catalog.find(
        (t) =>
          !seenCatalogIds.has(t.id) &&
          (t.name.toLowerCase().includes(seg) ||
            t.id.toLowerCase().includes(seg) ||
            (t.tags || []).some((tag) => tag.toLowerCase() === seg))
      );

    if (partial) {
      seenCatalogIds.add(partial.id);
      catalogMatches.push(partial);
    } else if (!seenCustomLower.has(seg)) {
      seenCustomLower.add(seg);
      customToolNames.push(rawSeg);
    }
  }

  return {
    isVsQuery: true,
    catalogMatches,
    customToolNames,
    extractedRequirement,
  };
}

export const ToolComparisonView: React.FC<ToolComparisonViewProps> = ({
  allCatalogTools,
  selectedToolIds,
  onRemoveTool,
  onAddTool,
  onReplaceTools,
  onClearAll,
  session,
}) => {
  const [requirementText, setRequirementText] = useState<string>(session?.requirementText ?? '');
  const [toolFilterQuery, setToolFilterQuery] = useState<string>('');
  const [customToolInput, setCustomToolInput] = useState<string>('');
  const [customTools, setCustomTools] = useState<CustomToolEntry[]>(session?.customTools ?? []);
  const [comparisonResult, setComparisonResult] = useState<RequirementToolComparison | null>(
    session?.result ?? null
  );
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [customToolError, setCustomToolError] = useState<string | null>(null);
  const [requirementError, setRequirementError] = useState<string | null>(null);

  // Verified catalog tools currently selected
  const selectedTools = selectedToolIds
    .map((id) => allCatalogTools.find((t) => t.id === id))
    .filter(Boolean) as AITool[];

  const totalSelectedCount = selectedTools.length + customTools.length;
  const canCompare = totalSelectedCount >= 2 && totalSelectedCount <= 4;

  const parsedInput = React.useMemo(
    () => parseComparisonInput(requirementText, allCatalogTools),
    [requirementText, allCatalogTools]
  );
  const hasParsedToolPair =
    parsedInput.isVsQuery &&
    parsedInput.catalogMatches.length + parsedInput.customToolNames.length >= 2;

  const customToolsKey = customTools.map((c) => c.name.toLowerCase()).join('|');
  const selectedIdsKey = selectedToolIds.join(',');

  const runComparisonRequest = async (
    toolIdsToRun: string[],
    customToolsToRun: CustomToolEntry[],
    requirementToRun?: string
  ) => {
    const total = toolIdsToRun.length + customToolsToRun.length;
    if (total < 2 || total > 4) {
      setErrorMessage('Please select between 2 and 4 AI tools to run a side-by-side comparison.');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    try {
      const cleanReq = requirementToRun?.trim() || undefined;
      const res =
        customToolsToRun.length > 0
          ? await apiClient.compareCustomTools({
              toolIds: toolIdsToRun,
              customTools: customToolsToRun.map((c) => ({ name: c.name, notes: c.notes })),
              userRequirement: cleanReq,
            })
          : await apiClient.compareToolsForRequirement(toolIdsToRun, cleanReq);

      if (res && res.tools) {
        setComparisonResult(res);
      } else {
        setErrorMessage(
          res?.error || 'Unable to generate comparison. Please check selected tools.'
        );
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Comparison request failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const applyParsedVsComparison = async () => {
    if (!hasParsedToolPair) return;
    const nextCatalogIds = parsedInput.catalogMatches.map((t) => t.id);
    const nextCustomTools: CustomToolEntry[] = parsedInput.customToolNames.map((name, idx) => ({
      id: `custom-pending-${idx}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      name,
    }));

    const catalogChanged = nextCatalogIds.join(',') !== selectedIdsKey;
    const customChanged =
      nextCustomTools.map((c) => c.name.toLowerCase()).join('|') !== customToolsKey;

    if (parsedInput.extractedRequirement !== undefined) {
      setRequirementText(parsedInput.extractedRequirement);
    }

    if (catalogChanged || customChanged) {
      setCustomTools(nextCustomTools);
      if (onReplaceTools && catalogChanged) {
        onReplaceTools(nextCatalogIds);
      } else {
        await runComparisonRequest(
          nextCatalogIds,
          nextCustomTools,
          parsedInput.extractedRequirement
        );
      }
      return;
    }

    await runComparisonRequest(nextCatalogIds, nextCustomTools, parsedInput.extractedRequirement);
  };

  const handleRunComparison = async () => {
    if (hasParsedToolPair) {
      await applyParsedVsComparison();
      return;
    }

    await runComparisonRequest(selectedToolIds, customTools, requirementText);
  };

  const handleApplyRequirement = async () => {
    if (!hasParsedToolPair && requirementText.trim().length < 3) {
      setRequirementError('Describe your requirement first, for example "fullstack web app".');
      return;
    }
    if (!hasParsedToolPair && !canCompare) {
      setRequirementError('Select at least 2 tools above, then apply your requirement.');
      return;
    }
    setRequirementError(null);
    await handleRunComparison();
  };

  const handleAddCustomTool = () => {
    const trimmed = customToolInput.trim();
    if (!trimmed || totalSelectedCount >= 4) return;
    const lower = trimmed.toLowerCase();

    // If it matches a verified catalog tool cleanly, add that instead of duplicating
    const catalogMatch = allCatalogTools.find(
      (t) =>
        t.name.toLowerCase() === lower ||
        t.id.toLowerCase() === lower ||
        (lower === 'copilot' && t.id === 'tool-microsoft-copilot')
    );
    if (catalogMatch) {
      if (!selectedToolIds.includes(catalogMatch.id)) {
        onAddTool(catalogMatch.id);
      }
      setCustomToolInput('');
      return;
    }

    const nameError = getToolNameError(trimmed);
    if (nameError) {
      setCustomToolError(nameError);
      return;
    }

    if (!customTools.some((c) => c.name.toLowerCase() === lower)) {
      setCustomTools((prev) => [
        ...prev,
        {
          id: `custom-pending-${Date.now()}-${prev.length}`,
          name: trimmed,
        },
      ]);
    }
    setCustomToolInput('');
  };

  const selectionKey = `${selectedIdsKey}::${customToolsKey}`;
  useEffect(() => {
    if (!session) return;
    session.requirementText = requirementText;
    session.customTools = customTools;
    session.result = comparisonResult;
  }, [session, requirementText, customTools, comparisonResult]);

  // Run automatically when selected catalog or custom tools change (2-4 total)
  useEffect(() => {
    // Back on this tab with the same tools: the result is already here
    if (session?.result && session.resultKey === selectionKey) return;
    if (session) session.resultKey = selectionKey;
    if (canCompare) {
      const reqToUse = hasParsedToolPair ? parsedInput.extractedRequirement : requirementText;
      runComparisonRequest(selectedToolIds, customTools, reqToUse);
    } else {
      setComparisonResult(null);
    }
  }, [selectedIdsKey, customToolsKey]);

  // Unselected tools for adding, optionally filtered by quick search
  const unselectedTools = allCatalogTools
    .filter((t) => !selectedToolIds.includes(t.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  const filteredUnselectedTools = toolFilterQuery.trim()
    ? unselectedTools.filter((t) => {
        const q = toolFilterQuery.trim().toLowerCase();
        return (
          t.name.toLowerCase().includes(q) ||
          (t.provider || '').toLowerCase().includes(q) ||
          (t.category || '').toLowerCase().includes(q) ||
          (t.domains || []).some((d) => d.toLowerCase().includes(q))
        );
      })
    : unselectedTools;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Header & Tool Selection Bar */}
      <Surface variant="bordered" radius="lg" padding="md">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '12px',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <div>
            <h3
              style={{
                margin: 0,
                fontSize: '16px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <ArrowRightLeft size={18} style={{ color: 'var(--aiims-primary)' }} />
              Side-by-Side Tool Comparison ({totalSelectedCount}/4)
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: 'var(--aiims-text-muted)' }}>
              Compare verified catalog tools or enter any new/unlisted tool names across 2 to 4
              tools. Free of charge (0 AC, 0 XP).
            </p>
          </div>

          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            {totalSelectedCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setCustomTools([]);
                  setComparisonResult(null);
                  onClearAll();
                }}
              >
                Clear All
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              disabled={!canCompare || isLoading}
              icon={isLoading ? <RefreshCw size={13} className="spin" /> : <Sparkles size={13} />}
              onClick={handleRunComparison}
            >
              {isLoading ? 'Comparing...' : 'Refresh Comparison'}
            </Button>
          </div>
        </div>

        {/* Selected Tools Chips */}
        <div
          style={{
            display: 'flex',
            gap: '8px',
            flexWrap: 'wrap',
            alignItems: 'center',
            marginBottom: '12px',
          }}
        >
          {selectedTools.map((tool) => (
            <span
              key={tool.id}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: '8px',
                backgroundColor: 'var(--aiims-card-banner-bg, #eef2ff)',
                border: '1px solid var(--aiims-border-card, #c7d2fe)',
                fontSize: '12.5px',
                fontWeight: 700,
                color: 'var(--aiims-primary, #4338ca)',
              }}
            >
              <span>{tool.name}</span>
              <MarketTierBadge
                marketTier={tool.marketTier}
                marketTierLabel={tool.marketTierLabel}
                size="sm"
              />
              <button
                type="button"
                onClick={() => onRemoveTool(tool.id)}
                title={`Remove ${tool.name}`}
                aria-label={`Remove ${tool.name} from comparison`}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--aiims-primary)',
                  cursor: 'pointer',
                  padding: 0,
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                <X size={14} />
              </button>
            </span>
          ))}

          {customTools.map((custom) => (
            <span
              key={custom.id}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: '8px',
                backgroundColor: 'var(--aiims-tint-amber-bg, #fffbeb)',
                border: '1px solid var(--aiims-tint-amber-border, #fde68a)',
                fontSize: '12.5px',
                fontWeight: 700,
                color: 'var(--aiims-tint-amber-text, #92400e)',
              }}
            >
              <span>{custom.name}</span>
              <Badge variant="warning" size="sm">
                Unlisted
              </Badge>
              <button
                type="button"
                onClick={() =>
                  setCustomTools((prev) => prev.filter((item) => item.id !== custom.id))
                }
                title={`Remove ${custom.name}`}
                aria-label={`Remove ${custom.name} from comparison`}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--aiims-tint-amber-text, #92400e)',
                  cursor: 'pointer',
                  padding: 0,
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                <X size={14} />
              </button>
            </span>
          ))}

          {totalSelectedCount < 4 && (
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                flexWrap: 'wrap',
                minWidth: 0,
                maxWidth: '100%',
              }}
            >
              <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                <Search
                  size={13}
                  style={{
                    position: 'absolute',
                    left: '9px',
                    color: 'var(--aiims-text-muted)',
                    pointerEvents: 'none',
                  }}
                />
                <input
                  type="text"
                  aria-label="Filter tools to add"
                  value={toolFilterQuery}
                  onChange={(e) => setToolFilterQuery(e.target.value)}
                  placeholder="Filter tools (e.g. copilot, gemini)..."
                  style={{
                    padding: '6px 10px 6px 28px',
                    borderRadius: '8px',
                    border: '1px solid var(--aiims-border-card, #cbd5e1)',
                    backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                    color: 'var(--aiims-text-primary)',
                    fontSize: '12px',
                    fontFamily: "'Nunito', sans-serif",
                    outline: 'none',
                    width: '210px',
                  }}
                />
              </div>
              <select
                aria-label="Add tool to comparison"
                value=""
                onChange={(e) => {
                  if (e.target.value) {
                    onAddTool(e.target.value);
                    setToolFilterQuery('');
                  }
                }}
                style={{
                  minWidth: 0,
                  maxWidth: '100%',
                  textOverflow: 'ellipsis',
                  padding: '6px 10px',
                  borderRadius: '8px',
                  border: '1px dashed var(--aiims-border-card, #cbd5e1)',
                  backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                  color: 'var(--aiims-text-muted, #64748b)',
                  fontSize: '12px',
                  fontWeight: 600,
                  fontFamily: "'Nunito', sans-serif",
                  cursor: 'pointer',
                  outline: 'none',
                }}
              >
                <option value="" disabled>
                  + Add catalog tool ({filteredUnselectedTools.length} available,{' '}
                  {4 - totalSelectedCount} {totalSelectedCount === 3 ? 'slot' : 'slots'} left)...
                </option>
                {filteredUnselectedTools.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.provider})
                  </option>
                ))}
              </select>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <input
                  type="text"
                  aria-label="Add new or unlisted tool name"
                  value={customToolInput}
                  maxLength={60}
                  aria-invalid={Boolean(customToolError)}
                  onChange={(e) => {
                    setCustomToolInput(e.target.value);
                    setCustomToolError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomTool();
                    }
                  }}
                  placeholder="+ Add new tool (e.g. Antigravity)..."
                  style={{
                    padding: '6px 10px',
                    borderRadius: '8px',
                    border: '1px dashed var(--aiims-border-card, #cbd5e1)',
                    backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                    color: 'var(--aiims-text-primary)',
                    fontSize: '12px',
                    fontFamily: "'Nunito', sans-serif",
                    outline: 'none',
                    width: '195px',
                  }}
                />
                {customToolInput.trim() && (
                  <Button
                    variant="outline"
                    size="sm"
                    icon={<Plus size={12} />}
                    onClick={handleAddCustomTool}
                  >
                    Add
                  </Button>
                )}
              </div>
              {customToolError && (
                <span
                  role="alert"
                  style={{
                    flexBasis: '100%',
                    fontSize: '12px',
                    color: 'var(--aiims-tint-rose-text)',
                  }}
                >
                  {customToolError}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Optional Task Requirement Grounding */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              type="text"
              aria-label="User requirement for comparison"
              value={requirementText}
              aria-invalid={Boolean(requirementError)}
              onChange={(e) => {
                setRequirementText(e.target.value);
                setRequirementError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleApplyRequirement();
              }}
              placeholder="Enter requirement (e.g. fullstack web app) or compare tools (e.g. antigravity vs readdy ai)..."
              style={{
                flex: 1,
                minWidth: '240px',
                padding: '8px 12px',
                borderRadius: '8px',
                border: '1px solid var(--aiims-border-card)',
                backgroundColor: 'var(--aiims-bg-card)',
                color: 'var(--aiims-text-primary)',
                fontSize: '12.5px',
                fontFamily: "'Nunito', sans-serif",
                outline: 'none',
              }}
            />
            <Button
              variant="outline"
              size="sm"
              disabled={isLoading}
              icon={<Sparkles size={13} />}
              onClick={handleApplyRequirement}
            >
              {isLoading
                ? 'Comparing...'
                : hasParsedToolPair
                  ? 'Compare These Tools'
                  : 'Apply Requirement'}
            </Button>
          </div>

          {requirementError && (
            <span role="alert" style={{ fontSize: '12px', color: 'var(--aiims-tint-rose-text)' }}>
              {requirementError}
            </span>
          )}

          {hasParsedToolPair && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
                flexWrap: 'wrap',
                padding: '8px 12px',
                borderRadius: '8px',
                backgroundColor: 'var(--aiims-card-banner-bg, #eef2ff)',
                border: '1px solid var(--aiims-border-card, #c7d2fe)',
                fontSize: '12.5px',
              }}
            >
              <span style={{ color: 'var(--aiims-text-heading)', fontWeight: 700 }}>
                Ready to compare:{' '}
                <strong>
                  {[
                    ...parsedInput.catalogMatches.map((t) => t.name),
                    ...parsedInput.customToolNames.map((n) => `${n} (New / Unlisted)`),
                  ].join(' vs ')}
                </strong>
                {parsedInput.extractedRequirement
                  ? ` for "${parsedInput.extractedRequirement}"`
                  : ''}
              </span>
              <Button
                variant="primary"
                size="sm"
                icon={<Plus size={12} />}
                onClick={applyParsedVsComparison}
              >
                Compare These Tools
              </Button>
            </div>
          )}
        </div>
      </Surface>

      {/* Error Message */}
      {errorMessage && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '8px',
            backgroundColor: 'var(--aiims-token-coral-bg, #fff1f2)',
            border: '1px solid var(--aiims-token-coral-border, #fecdd3)',
            color: 'var(--aiims-token-coral-text, #be123c)',
            fontSize: '13px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <AlertCircle size={16} />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Insufficient tools prompt */}
      {totalSelectedCount < 2 && (
        <Surface variant="bordered" radius="lg" padding="lg" style={{ textAlign: 'center' }}>
          <ArrowRightLeft
            size={36}
            style={{ color: 'var(--aiims-primary)', margin: '0 auto 12px' }}
          />
          <h4 style={{ margin: '0 0 6px', fontSize: '16px', fontWeight: 800 }}>
            Select at least 2 AI tools to compare
          </h4>
          <p style={{ margin: 0, fontSize: '13px', color: 'var(--aiims-text-secondary)' }}>
            Choose verified tools from the dropdown or add any new tool name above to compare up to
            4 tools.
          </p>
        </Surface>
      )}

      {/* Requirement Fit Synthesis */}
      {canCompare && comparisonResult?.overallSynthesis && (
        <Surface
          variant="bordered"
          radius="lg"
          padding="md"
          style={{
            backgroundColor: comparisonResult.containsUnverifiedTools
              ? 'var(--aiims-tint-amber-bg, #fffbeb)'
              : 'var(--aiims-card-banner-bg, #eef2ff)',
            border: comparisonResult.containsUnverifiedTools
              ? '1px solid var(--aiims-tint-amber-border, #fde68a)'
              : '1px solid var(--aiims-border-card, #c7d2fe)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '8px',
              marginBottom: '6px',
            }}
          >
            <span
              style={{
                fontSize: '12px',
                fontWeight: 800,
                color: comparisonResult.containsUnverifiedTools
                  ? 'var(--aiims-tint-amber-text, #92400e)'
                  : 'var(--aiims-primary)',
                letterSpacing: '0.5px',
                textTransform: 'uppercase',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Sparkles size={13} />
              Requirement Fit &amp; Synthesis
            </span>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {comparisonResult.containsUnverifiedTools && (
                <Badge variant="warning" size="sm">
                  {comparisonResult.isAIAssessed
                    ? `AI-Assessed (${comparisonResult.aiProviderUsed || 'AI'}) • Unverified`
                    : 'Unverified Custom Tools'}
                </Badge>
              )}
              {comparisonResult.taskDomain && (
                <Badge variant="outline" size="sm">
                  {comparisonResult.taskDomain}
                </Badge>
              )}
              {comparisonResult.userRequirement && (
                <Badge variant="primary" size="sm">
                  Requirement: {comparisonResult.userRequirement}
                </Badge>
              )}
            </div>
          </div>
          <p
            style={{
              margin: 0,
              fontSize: '13px',
              lineHeight: 1.5,
              color: 'var(--aiims-text-heading)',
              fontWeight: 600,
            }}
          >
            {comparisonResult.overallSynthesis}
          </p>
        </Surface>
      )}

      {/* Comparison Grid Results */}
      {canCompare &&
        (() => {
          const displayedTools =
            comparisonResult?.tools && comparisonResult.tools.length > 0
              ? comparisonResult.tools
              : selectedTools;
          return (
            <div
              style={{
                overflowX: 'auto',
                borderRadius: '12px',
                border: '1px solid var(--aiims-border-card)',
              }}
            >
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  backgroundColor: 'var(--aiims-bg-card, #ffffff)',
                  fontSize: '13px',
                  textAlign: 'left',
                }}
              >
                <thead>
                  <tr
                    style={{
                      backgroundColor: 'var(--aiims-bg-card-hover, #f8fafc)',
                      borderBottom: '2px solid var(--aiims-border-card)',
                    }}
                  >
                    <th
                      style={{
                        padding: '12px 16px',
                        width: '180px',
                        fontWeight: 800,
                        color: 'var(--aiims-text-muted)',
                      }}
                    >
                      Criteria
                    </th>
                    {displayedTools.map((tool) => (
                      <th
                        key={tool.id}
                        style={{
                          padding: '12px 16px',
                          fontWeight: 800,
                          color: 'var(--aiims-text-heading)',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '6px',
                          }}
                        >
                          <div>
                            <div style={{ fontSize: '15px' }}>{tool.name}</div>
                            <div
                              style={{
                                fontSize: '11px',
                                color: 'var(--aiims-text-muted)',
                                fontWeight: 600,
                              }}
                            >
                              {tool.provider}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (tool.id.startsWith('custom-')) {
                                setCustomTools((prev) =>
                                  prev.filter(
                                    (item) =>
                                      item.name.toLowerCase() !== tool.name.toLowerCase() &&
                                      item.id !== tool.id
                                  )
                                );
                              } else {
                                onRemoveTool(tool.id);
                              }
                            }}
                            aria-label={`Remove ${tool.name} from comparison`}
                            style={{
                              background: 'none',
                              border: 'none',
                              cursor: 'pointer',
                              color: 'var(--aiims-text-muted)',
                            }}
                          >
                            <X size={14} />
                          </button>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {/* Row 1: Market Tier */}
                  <tr style={{ borderBottom: '1px solid var(--aiims-border-subtle)' }}>
                    <td
                      style={{
                        padding: '12px 16px',
                        fontWeight: 700,
                        color: 'var(--aiims-text-primary)',
                      }}
                    >
                      Market Tier
                    </td>
                    {displayedTools.map((t) => (
                      <td key={t.id} style={{ padding: '12px 16px' }}>
                        <MarketTierBadge
                          marketTier={t.marketTier}
                          marketTierName={t.marketTierName}
                          marketTierLabel={t.marketTierLabel}
                        />
                      </td>
                    ))}
                  </tr>

                  {/* Row 2: Pricing & Free Tier */}
                  <tr
                    style={{
                      borderBottom: '1px solid var(--aiims-border-subtle)',
                      backgroundColor: 'var(--aiims-bg-card-hover)',
                    }}
                  >
                    <td
                      style={{
                        padding: '12px 16px',
                        fontWeight: 700,
                        color: 'var(--aiims-text-primary)',
                      }}
                    >
                      Pricing Model
                    </td>
                    {displayedTools.map((t) => (
                      <td key={t.id} style={{ padding: '12px 16px' }}>
                        <div
                          style={{
                            fontWeight: 700,
                            color: 'var(--aiims-text-heading)',
                            marginBottom: '4px',
                          }}
                        >
                          {t.pricingDetails?.summary || t.pricing || 'Check vendor site'}
                        </div>
                        <div style={{ fontSize: '11.5px', color: 'var(--aiims-text-secondary)' }}>
                          Free plan:{' '}
                          {t.freePlan ||
                            (t.pricingDetails?.freeTierAvailable
                              ? 'Yes'
                              : t.pricingDetails?.freeTrialAvailable
                                ? 'Trial'
                                : t.pricingDetails?.type === 'UNKNOWN'
                                  ? 'Unverified'
                                  : 'No')}
                        </div>
                      </td>
                    ))}
                  </tr>

                  {/* Row 3: Primary Domains */}
                  <tr style={{ borderBottom: '1px solid var(--aiims-border-subtle)' }}>
                    <td
                      style={{
                        padding: '12px 16px',
                        fontWeight: 700,
                        color: 'var(--aiims-text-primary)',
                      }}
                    >
                      Domains
                    </td>
                    {displayedTools.map((t) => (
                      <td key={t.id} style={{ padding: '12px 16px' }}>
                        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                          {(t.domains || [t.category]).filter(Boolean).map((d, i) => (
                            <Badge key={i} variant="neutral" size="sm">
                              {d}
                            </Badge>
                          ))}
                        </div>
                      </td>
                    ))}
                  </tr>

                  {/* Row 4: Skill Level */}
                  <tr
                    style={{
                      borderBottom: '1px solid var(--aiims-border-subtle)',
                      backgroundColor: 'var(--aiims-bg-card-hover)',
                    }}
                  >
                    <td
                      style={{
                        padding: '12px 16px',
                        fontWeight: 700,
                        color: 'var(--aiims-text-primary)',
                      }}
                    >
                      Skill Level
                    </td>
                    {displayedTools.map((t) => (
                      <td key={t.id} style={{ padding: '12px 16px' }}>
                        <Badge variant="outline" size="sm">
                          {t.skillLevel || 'General'}
                        </Badge>
                      </td>
                    ))}
                  </tr>

                  {/* Row 5: Capabilities */}
                  <tr style={{ borderBottom: '1px solid var(--aiims-border-subtle)' }}>
                    <td
                      style={{
                        padding: '12px 16px',
                        fontWeight: 700,
                        color: 'var(--aiims-text-primary)',
                      }}
                    >
                      Key Capabilities
                    </td>
                    {displayedTools.map((t) => (
                      <td key={t.id} style={{ padding: '12px 16px' }}>
                        <ul
                          style={{
                            margin: 0,
                            paddingLeft: '16px',
                            fontSize: '12px',
                            lineHeight: 1.5,
                          }}
                        >
                          {(t.capabilities || []).slice(0, 4).map((c, i) => (
                            <li key={i}>{c}</li>
                          ))}
                        </ul>
                      </td>
                    ))}
                  </tr>

                  {/* Row 6: Strengths */}
                  <tr
                    style={{
                      borderBottom: '1px solid var(--aiims-border-subtle)',
                      backgroundColor: 'var(--aiims-bg-card-hover)',
                    }}
                  >
                    <td
                      style={{
                        padding: '12px 16px',
                        fontWeight: 700,
                        color: 'var(--aiims-text-primary)',
                      }}
                    >
                      Strengths
                    </td>
                    {displayedTools.map((t) => (
                      <td key={t.id} style={{ padding: '12px 16px' }}>
                        <ul
                          style={{
                            margin: 0,
                            paddingLeft: '16px',
                            fontSize: '12px',
                            color: 'var(--aiims-token-mint-text, #047857)',
                            lineHeight: 1.5,
                          }}
                        >
                          {(t.strengths || []).slice(0, 3).map((s, i) => (
                            <li key={i}>{s}</li>
                          ))}
                        </ul>
                      </td>
                    ))}
                  </tr>

                  {/* Row 7: Limitations */}
                  <tr style={{ borderBottom: '1px solid var(--aiims-border-subtle)' }}>
                    <td
                      style={{
                        padding: '12px 16px',
                        fontWeight: 700,
                        color: 'var(--aiims-text-primary)',
                      }}
                    >
                      Limitations
                    </td>
                    {displayedTools.map((t) => (
                      <td key={t.id} style={{ padding: '12px 16px' }}>
                        <ul
                          style={{
                            margin: 0,
                            paddingLeft: '16px',
                            fontSize: '12px',
                            color: 'var(--aiims-token-coral-text, #be123c)',
                            lineHeight: 1.5,
                          }}
                        >
                          {(t.limitations || []).slice(0, 3).map((l, i) => (
                            <li key={i}>{l}</li>
                          ))}
                        </ul>
                      </td>
                    ))}
                  </tr>

                  {/* Requirement Fit Analysis Rows (from comparisonResult) */}
                  {comparisonResult?.fitAnalysis && (
                    <>
                      <tr
                        style={{
                          borderBottom: '1px solid var(--aiims-border-subtle)',
                          backgroundColor: 'var(--aiims-bg-card-hover)',
                        }}
                      >
                        <td
                          style={{
                            padding: '12px 16px',
                            fontWeight: 700,
                            color: 'var(--aiims-text-primary)',
                          }}
                        >
                          Why It Fits
                        </td>
                        {displayedTools.map((t) => (
                          <td key={t.id} style={{ padding: '12px 16px', lineHeight: 1.45 }}>
                            {comparisonResult.fitAnalysis[t.id]?.whyItFits || '—'}
                          </td>
                        ))}
                      </tr>
                      <tr style={{ borderBottom: '1px solid var(--aiims-border-subtle)' }}>
                        <td
                          style={{
                            padding: '12px 16px',
                            fontWeight: 700,
                            color: 'var(--aiims-text-primary)',
                          }}
                        >
                          Key Trade-off
                        </td>
                        {displayedTools.map((t) => (
                          <td
                            key={t.id}
                            style={{
                              padding: '12px 16px',
                              lineHeight: 1.45,
                              color: 'var(--aiims-text-secondary)',
                            }}
                          >
                            {comparisonResult.fitAnalysis[t.id]?.keyTradeoff || '—'}
                          </td>
                        ))}
                      </tr>
                    </>
                  )}

                  {/* Dynamic 10-Dimension Evaluation Criteria */}
                  {(comparisonResult?.comparisonCriteria || []).map((crit, cIdx) => (
                    <tr
                      key={crit.criterion}
                      style={{
                        borderBottom: '1px solid var(--aiims-border-subtle)',
                        backgroundColor:
                          cIdx % 2 === 0 ? 'var(--aiims-bg-card-hover)' : 'transparent',
                      }}
                    >
                      <td
                        style={{
                          padding: '12px 16px',
                          fontWeight: 700,
                          color: 'var(--aiims-text-primary)',
                        }}
                      >
                        <div>{crit.criterion}</div>
                        <span style={{ fontSize: '11px', color: 'var(--aiims-text-muted)' }}>
                          Importance: {crit.importance}
                        </span>
                      </td>
                      {displayedTools.map((t) => (
                        <td key={t.id} style={{ padding: '12px 16px', lineHeight: 1.45 }}>
                          {crit.evaluations?.[t.id] || '—'}
                        </td>
                      ))}
                    </tr>
                  ))}

                  {/* Row 8: Official Links */}
                  <tr>
                    <td
                      style={{
                        padding: '12px 16px',
                        fontWeight: 700,
                        color: 'var(--aiims-text-primary)',
                      }}
                    >
                      Official Site
                    </td>
                    {displayedTools.map((t) => (
                      <td key={t.id} style={{ padding: '12px 16px' }}>
                        {sanitizeExternalNavigationUrl(t.officialWebsite) ? (
                          <a
                            href={sanitizeExternalNavigationUrl(t.officialWebsite)!}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              color: 'var(--aiims-primary)',
                              fontWeight: 700,
                              textDecoration: 'none',
                            }}
                          >
                            Visit Website <ExternalLink size={12} />
                          </a>
                        ) : (
                          'Unverified / N/A'
                        )}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          );
        })()}
    </div>
  );
};
