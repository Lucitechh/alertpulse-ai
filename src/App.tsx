import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Eraser,
  Loader2,
  RotateCcw,
  ScanSearch,
  Search,
  ServerCrash,
  X,
} from "lucide-react";
import { IncidentCard } from "./components/IncidentCard";
import { OUTAGE_PRESETS } from "./data/presets";
import type {
  IncidentSeverity,
  OutagePreset,
  TriageAnalysisResponse,
} from "./types/incident";

type SeverityFilter = "All" | IncidentSeverity;

const ANALYSE_TIMEOUT_MS = 90_000;

const SEVERITY_ORDER: Record<IncidentSeverity, number> = {
  Critical: 0,
  High: 1,
  Medium: 2,
  Low: 3,
};

function buildSummaryMarkdown(analysis: TriageAnalysisResponse): string {
  const totalEvents = analysis.incidents.reduce((acc, inc) => acc + inc.count, 0);
  const lines: string[] = [
    "# AlertPulse AI — Incident Triage Summary",
    `Analysed: ${new Date(analysis.analysed_at).toLocaleString()}`,
    `Grouped Incidents: ${analysis.incidents.length} (${totalEvents} total events)`,
    "",
    "## Executive Summary",
    analysis.summary,
    "",
    "## Incidents",
  ];

  analysis.incidents.forEach((inc, idx) => {
    lines.push(
      `### ${idx + 1}. [${inc.severity}] ${inc.title}`,
      `- Events: ${inc.count}`,
      `- First seen: ${inc.first_seen}`,
      `- Root cause: ${inc.root_cause}`,
      `- Impact: ${inc.impact}`,
      "- Runbook steps:"
    );
    inc.runbook_steps.forEach((step, stepIdx) => {
      lines.push(`  ${stepIdx + 1}. ${step}`);
    });
    lines.push("");
  });

  return lines.join("\n").trim();
}

async function copyTextToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const el = document.createElement("textarea");
    el.value = text;
    el.setAttribute("readonly", "");
    el.style.position = "absolute";
    el.style.left = "-9999px";
    document.body.appendChild(el);
    el.select();
    document.execCommand("copy");
    document.body.removeChild(el);
  }
}

export default function App() {
  const [logsText, setLogsText] = useState("");
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<TriageAnalysisResponse | null>(null);
  const [isAnalysing, setIsAnalysing] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [summaryCopied, setSummaryCopied] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const inputSectionRef = useRef<HTMLElement | null>(null);
  const resultsSectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isAnalysing) return;
    setElapsedSeconds(0);
    const intervalId = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [isAnalysing]);

  const lineCount = useMemo(() => {
    if (!logsText) return 0;
    return logsText.split(/\r?\n/).length;
  }, [logsText]);

  const charCount = logsText.length;

  const sortedIncidents = useMemo(() => {
    if (!analysis) return [];
    return [...analysis.incidents].sort((a, b) => {
      const sevDiff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
      if (sevDiff !== 0) return sevDiff;
      return b.count - a.count;
    });
  }, [analysis]);

  const severityCounts = useMemo(() => {
    const counts: Record<SeverityFilter, number> = {
      All: sortedIncidents.length,
      Critical: 0,
      High: 0,
      Medium: 0,
      Low: 0,
    };
    for (const inc of sortedIncidents) {
      counts[inc.severity] += 1;
    }
    return counts;
  }, [sortedIncidents]);

  const filteredIncidents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedIncidents.filter((inc) => {
      if (severityFilter !== "All" && inc.severity !== severityFilter) {
        return false;
      }
      if (!q) return true;
      return (
        inc.title.toLowerCase().includes(q) ||
        inc.root_cause.toLowerCase().includes(q) ||
        inc.impact.toLowerCase().includes(q) ||
        inc.runbook_steps.some((step) => step.toLowerCase().includes(q))
      );
    });
  }, [sortedIncidents, severityFilter, searchQuery]);

  const totalEvents = useMemo(() => {
    return sortedIncidents.reduce((sum, inc) => sum + inc.count, 0);
  }, [sortedIncidents]);

  function handleSelectPreset(preset: OutagePreset) {
    setLogsText(preset.logs);
    setActivePresetId(preset.id);
    setErrorMessage(null);
    textareaRef.current?.focus();
  }

  function handleClearLogs() {
    setLogsText("");
    setActivePresetId(null);
    setErrorMessage(null);
    textareaRef.current?.focus();
  }

  function handleResetWorkspace() {
    setLogsText("");
    setActivePresetId(null);
    setAnalysis(null);
    setErrorMessage(null);
    setSeverityFilter("All");
    setSearchQuery("");
    textareaRef.current?.focus();
  }

  async function handleAnalyse() {
    const trimmed = logsText.trim();
    if (!trimmed) {
      setErrorMessage(
        "Paste raw system logs, webhook failure payloads, or support tickets first, or choose a Simulate Outage preset."
      );
      textareaRef.current?.focus();
      return;
    }

    setIsAnalysing(true);
    setElapsedSeconds(0);
    setErrorMessage(null);
    setSeverityFilter("All");
    setSearchQuery("");

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => {
      controller.abort();
    }, ANALYSE_TIMEOUT_MS);

    try {
      const response = await fetch("/api/analyse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ logs: trimmed }),
        signal: controller.signal,
      });

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new Error(
          `Server returned an unexpected response (HTTP ${response.status}). Please retry.`
        );
      }

      if (!response.ok) {
        const msg =
          typeof payload === "object" &&
          payload !== null &&
          typeof (payload as { error?: unknown }).error === "string"
            ? (payload as { error: string }).error
            : `Analysis failed with status ${response.status}.`;
        throw new Error(msg);
      }

      const data = payload as TriageAnalysisResponse;
      if (!data || !Array.isArray(data.incidents)) {
        throw new Error("Received an incomplete triage response from the server.");
      }

      setAnalysis(data);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setErrorMessage(
          "Analysis timed out after 90 seconds. Please click Retry Analysis or trim very large log batches."
        );
      } else {
        const message =
          err instanceof Error
            ? err.message
            : "Network error while contacting the triage server. Check your connection and try again.";
        setErrorMessage(message);
      }
    } finally {
      window.clearTimeout(timeoutId);
      setIsAnalysing(false);
    }
  }

  async function handleCopySummary() {
    if (!analysis) return;
    await copyTextToClipboard(buildSummaryMarkdown(analysis));
    setSummaryCopied(true);
    setTimeout(() => setSummaryCopied(false), 2000);
  }

  function scrollToSection(ref: React.RefObject<HTMLElement | null>) {
    ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col">
      {/* Top Navigation Bar (Strict 3-Zone Contract) */}
      <header className="sticky top-0 z-20 border-b border-slate-800/90 bg-[#0B0F17]/95 backdrop-blur-sm">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded"
          >
            AlertPulse AI
          </a>

          <nav
            aria-label="Workspace navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400"
          >
            <button
              type="button"
              onClick={() => scrollToSection(inputSectionRef)}
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded"
            >
              Log Input
            </button>
            <button
              type="button"
              onClick={() => scrollToSection(resultsSectionRef)}
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded"
            >
              Incident Queue
            </button>
            <button
              type="button"
              onClick={() => handleSelectPreset(OUTAGE_PRESETS[0])}
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded"
            >
              Sample Outages
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            {analysis ? (
              <button
                type="button"
                onClick={handleCopySummary}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                {summaryCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Summary Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Copy Summary</span>
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleResetWorkspace}
                disabled={!logsText && !errorMessage}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md border border-slate-700/80 bg-slate-900 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reset Console</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main id="top" className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 lg:py-8">
        {/* Intro Context Row */}
        <div className="mb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-800/80">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-slate-50 text-balance">
              Incident Triage Copilot
            </h1>
            <p className="mt-1.5 text-sm text-slate-400 max-w-2xl leading-relaxed">
              Paste raw system logs, webhook failure payloads, or support tickets to deduplicate
              error storms into structured incidents with root cause and runbook steps.
            </p>
          </div>
          {analysis && (
            <div className="flex items-center gap-3 text-xs text-slate-400 shrink-0">
              <span className="font-mono tabular-nums text-slate-200">
                {sortedIncidents.length}{" "}
                {sortedIncidents.length === 1 ? "incident" : "incidents"}
              </span>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span className="font-mono tabular-nums text-slate-200">
                {totalEvents} events grouped
              </span>
            </div>
          )}
        </div>

        {/* Two-Column Operations Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Log Input & Outage Simulator */}
          <section
            ref={inputSectionRef}
            aria-labelledby="log-input-heading"
            className="lg:col-span-5 bg-[#111827] border border-slate-800/90 rounded-lg p-5 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-4">
              <h2
                id="log-input-heading"
                className="font-display text-base font-semibold text-slate-100"
              >
                Raw Logs &amp; Payloads
              </h2>
              <div className="text-xs font-mono tabular-nums text-slate-400 whitespace-nowrap">
                {lineCount} {lineCount === 1 ? "line" : "lines"} · {charCount.toLocaleString()} chars
              </div>
            </div>

            {/* Simulate Outage Presets */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-xs font-medium text-slate-400">Simulate Outage</span>
                {activePresetId && (
                  <span className="text-xs text-sky-400">Preset loaded</span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {OUTAGE_PRESETS.map((preset) => {
                  const isActive = activePresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectPreset(preset)}
                      title={preset.description}
                      className={`px-3 py-2 rounded-md border text-xs font-medium text-left sm:text-center transition-colors whitespace-nowrap truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                        isActive
                          ? "bg-sky-950/70 border-sky-600/80 text-sky-200"
                          : "bg-[#0B0F17] border-slate-800 text-slate-300 hover:border-slate-700 hover:text-slate-100"
                      }`}
                    >
                      {preset.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Log Textarea */}
            <div className="flex flex-col">
              <label htmlFor="raw-logs-textarea" className="sr-only">
                Paste raw system logs, webhook failure payloads, or support tickets
              </label>
              <textarea
                id="raw-logs-textarea"
                ref={textareaRef}
                value={logsText}
                onChange={(e) => {
                  setLogsText(e.target.value);
                  if (activePresetId) setActivePresetId(null);
                  if (errorMessage) setErrorMessage(null);
                }}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !isAnalysing) {
                    e.preventDefault();
                    void handleAnalyse();
                  }
                }}
                rows={16}
                spellCheck={false}
                placeholder={`Paste raw system logs, HTTP webhook failure payloads, SMTP/SIP errors, or support tickets here...\n\nTip: Use one of the Simulate Outage presets above to test immediately, or press Ctrl+Enter / Cmd+Enter to analyse.`}
                className="w-full min-h-[340px] lg:min-h-[420px] resize-y rounded-md border border-slate-800 bg-[#0B0F17] p-3.5 font-mono text-xs leading-relaxed text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500"
              />
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={handleClearLogs}
                disabled={!logsText || isAnalysing}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-800 bg-[#0B0F17] text-xs font-medium text-slate-300 hover:text-slate-100 hover:border-slate-700 disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              >
                <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Clear Input</span>
              </button>

              <button
                type="button"
                onClick={() => void handleAnalyse()}
                disabled={isAnalysing || !logsText.trim()}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-md bg-sky-600 hover:bg-sky-500 disabled:bg-slate-800 disabled:text-slate-500 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                {isAnalysing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span className="tabular-nums">Analysing... {elapsedSeconds}s</span>
                  </>
                ) : (
                  <>
                    <ScanSearch className="w-4 h-4" aria-hidden="true" />
                    <span>Analyse with Gemini</span>
                  </>
                )}
              </button>
            </div>
          </section>

          {/* Right Column: Triage Output */}
          <section
            ref={resultsSectionRef}
            aria-labelledby="triage-results-heading"
            className="lg:col-span-7 flex flex-col gap-5"
          >
            <h2 id="triage-results-heading" className="sr-only">
              Incident Triage Results
            </h2>

            {/* Friendly Error Banner */}
            {errorMessage && (
              <div
                role="alert"
                className="bg-red-950/40 border border-red-800/70 rounded-lg p-4 flex items-start justify-between gap-4"
              >
                <div className="flex items-start gap-3">
                  <AlertTriangle
                    className="w-5 h-5 text-red-400 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div>
                    <h3 className="text-sm font-semibold text-red-200">
                      Analysis could not be completed
                    </h3>
                    <p className="mt-1 text-sm text-red-200/90 leading-relaxed">
                      {errorMessage}
                    </p>
                    <div className="mt-3 flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => void handleAnalyse()}
                        disabled={isAnalysing || !logsText.trim()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-red-900/70 hover:bg-red-800/80 border border-red-700/70 text-xs font-medium text-red-100 transition-colors whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Retry Analysis</span>
                      </button>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setErrorMessage(null)}
                  aria-label="Dismiss error"
                  className="p-1 rounded text-red-300 hover:text-red-100 hover:bg-red-900/40 transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Loading State */}
            {isAnalysing && (
              <div className="space-y-4" aria-busy="true" aria-label="Analysing logs">
                <div className="bg-[#111827] border border-slate-800/90 rounded-lg px-5 py-3.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2.5 text-sm text-slate-200">
                    <Loader2 className="w-4 h-4 animate-spin text-sky-400 shrink-0" aria-hidden="true" />
                    <span>Analysing logs with Gemini</span>
                  </div>
                  <div className="text-xs font-mono tabular-nums text-slate-400 whitespace-nowrap">
                    {elapsedSeconds}s elapsed · 90s timeout
                  </div>
                </div>
                <div className="bg-[#111827] border border-slate-800/90 rounded-lg p-5 animate-pulse">
                  <div className="h-4 w-44 bg-slate-800 rounded mb-3" />
                  <div className="h-3.5 w-full bg-slate-800/80 rounded mb-2" />
                  <div className="h-3.5 w-4/5 bg-slate-800/80 rounded" />
                </div>
                {[0, 1].map((skeletonIdx) => (
                  <div
                    key={skeletonIdx}
                    className="bg-[#111827] border border-slate-800/90 rounded-lg p-5 animate-pulse space-y-4"
                  >
                    <div className="flex items-center justify-between gap-4">
                      <div className="h-5 w-64 bg-slate-800 rounded" />
                      <div className="h-6 w-20 bg-slate-800 rounded" />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-800/70">
                      <div className="space-y-2">
                        <div className="h-3 w-20 bg-slate-800 rounded" />
                        <div className="h-3.5 w-full bg-slate-800/80 rounded" />
                        <div className="h-3.5 w-5/6 bg-slate-800/80 rounded" />
                      </div>
                      <div className="space-y-2">
                        <div className="h-3 w-16 bg-slate-800 rounded" />
                        <div className="h-3.5 w-full bg-slate-800/80 rounded" />
                        <div className="h-3.5 w-2/3 bg-slate-800/80 rounded" />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Empty State */}
            {!isAnalysing && !analysis && (
              <div className="bg-[#111827] border border-slate-800/90 rounded-lg p-8 flex flex-col items-start justify-center min-h-[420px]">
                <div className="w-10 h-10 rounded-lg border border-slate-700/80 bg-[#0B0F17] flex items-center justify-center mb-4">
                  <ServerCrash className="w-5 h-5 text-sky-400" aria-hidden="true" />
                </div>
                <h3 className="font-display text-lg font-semibold text-slate-100">
                  Ready to triage incoming alerts
                </h3>
                <p className="mt-2 text-sm text-slate-400 max-w-lg leading-relaxed">
                  AlertPulse AI groups noisy retries and duplicate errors into clean incident cards
                  with plain-English root cause analysis, operational impact, and step-by-step
                  runbooks.
                </p>

                <div className="mt-6 pt-5 border-t border-slate-800/80 w-full">
                  <p className="text-xs font-medium text-slate-400 mb-3">
                    Or load a sample outage scenario to inspect:
                  </p>
                  <div className="flex flex-wrap gap-2.5">
                    {OUTAGE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleSelectPreset(preset)}
                        className="px-3.5 py-2 rounded-md border border-slate-700/80 bg-[#0B0F17] text-xs font-medium text-slate-200 hover:border-sky-500/60 hover:text-sky-200 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Populated Results */}
            {!isAnalysing && analysis && (
              <div className="flex flex-col gap-5">
                {/* Executive Summary Panel */}
                <div className="bg-[#111827] border border-slate-800/90 rounded-lg p-5">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <h3 className="font-display text-base font-semibold text-slate-100">
                        Triage Summary
                      </h3>
                      <p className="mt-2 text-sm text-slate-200 leading-relaxed">
                        {analysis.summary}
                      </p>
                      <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-400">
                        <span className="font-mono tabular-nums text-slate-300">
                          {sortedIncidents.length}{" "}
                          {sortedIncidents.length === 1 ? "incident" : "incidents"}
                        </span>
                        <span aria-hidden="true" className="text-slate-600">
                          ·
                        </span>
                        <span className="font-mono tabular-nums text-slate-300">
                          {totalEvents} grouped events
                        </span>
                        <span aria-hidden="true" className="text-slate-600">
                          ·
                        </span>
                        <span>
                          Analysed{" "}
                          <span className="font-mono tabular-nums text-slate-300">
                            {new Date(analysis.analysed_at).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                              second: "2-digit",
                            })}
                          </span>
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleCopySummary}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-md border border-slate-700 bg-slate-800/90 hover:bg-slate-700 text-xs font-medium text-slate-100 transition-colors whitespace-nowrap shrink-0 self-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                    >
                      {summaryCopied ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                          <span>Copied Summary</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Copy Summary</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Filter & Search Toolbar */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div
                    role="tablist"
                    aria-label="Filter incidents by severity"
                    className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#111827] border border-slate-800/90"
                  >
                    {(["All", "Critical", "High", "Medium", "Low"] as SeverityFilter[]).map(
                      (tab) => {
                        const isSelected = severityFilter === tab;
                        const count = severityCounts[tab];
                        return (
                          <button
                            key={tab}
                            role="tab"
                            type="button"
                            aria-selected={isSelected}
                            onClick={() => setSeverityFilter(tab)}
                            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                              isSelected
                                ? "bg-slate-800 text-slate-50"
                                : "text-slate-400 hover:text-slate-200"
                            }`}
                          >
                            {tab}{" "}
                            <span className="font-mono tabular-nums text-slate-400 ml-0.5">
                              ({count})
                            </span>
                          </button>
                        );
                      }
                    )}
                  </div>

                  <div className="relative w-full sm:w-56">
                    <Search
                      className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter incidents..."
                      aria-label="Filter incidents"
                      className="w-full pl-8 pr-3 py-1.5 rounded-md border border-slate-800 bg-[#111827] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500"
                    />
                  </div>
                </div>

                {/* Incident Cards */}
                {filteredIncidents.length > 0 ? (
                  <div className="space-y-4">
                    {filteredIncidents.map((incident, idx) => (
                      <IncidentCard
                        key={`${incident.title}-${incident.first_seen}-${idx}`}
                        incident={incident}
                        index={idx}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="bg-[#111827] border border-slate-800/90 rounded-lg p-6 text-center">
                    <p className="text-sm text-slate-300">
                      No incidents match the current severity filter or search term.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSeverityFilter("All");
                        setSearchQuery("");
                      }}
                      className="mt-3 px-3.5 py-1.5 rounded-md border border-slate-700 bg-slate-900 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors"
                    >
                      Show all incidents
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
