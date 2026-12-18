import { useState } from "react";
import { Check, Copy } from "lucide-react";
import type { TriagedIncident } from "../types/incident";
import { SeverityBadge } from "./SeverityBadge";

interface IncidentCardProps {
  incident: TriagedIncident;
  index: number;
}

function formatIncidentForClipboard(incident: TriagedIncident): string {
  const steps = incident.runbook_steps
    .map((step, i) => `${i + 1}. ${step}`)
    .join("\n");

  return [
    `[${incident.severity}] ${incident.title}`,
    `Events: ${incident.count} | First seen: ${incident.first_seen}`,
    "",
    `Root Cause:\n${incident.root_cause}`,
    "",
    `Impact:\n${incident.impact}`,
    "",
    `Runbook Steps:\n${steps}`,
  ].join("\n");
}

export function IncidentCard({ incident, index }: IncidentCardProps) {
  const [copied, setCopied] = useState(false);
  const [completedSteps, setCompletedSteps] = useState<Record<number, boolean>>({});

  async function handleCopyIncident() {
    const text = formatIncidentForClipboard(incident);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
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
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  }

  function toggleStep(stepIndex: number) {
    setCompletedSteps((prev) => ({
      ...prev,
      [stepIndex]: !prev[stepIndex],
    }));
  }

  const completedCount = Object.values(completedSteps).filter(Boolean).length;

  return (
    <article
      className="bg-[#111827] border border-slate-800/90 rounded-lg overflow-hidden transition-colors duration-150"
      aria-label={`Incident ${index + 1}: ${incident.title}`}
    >
      {/* Card Header */}
      <div className="p-5 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h3 className="font-display text-base font-semibold text-slate-50 leading-snug">
              {incident.title}
            </h3>
            <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-400">
              <span className="font-mono tabular-nums text-slate-300">
                {incident.count} {incident.count === 1 ? "event" : "events"}
              </span>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span>
                First seen{" "}
                <span className="font-mono tabular-nums text-slate-300">
                  {incident.first_seen}
                </span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <SeverityBadge severity={incident.severity} />
            <button
              type="button"
              onClick={handleCopyIncident}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-700/80 bg-slate-900/70 text-xs font-medium text-slate-300 hover:text-slate-100 hover:border-slate-600 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              title="Copy this incident details"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Root Cause & Impact */}
      <div className="px-5 py-4 border-t border-slate-800/80 grid grid-cols-1 md:grid-cols-2 gap-5">
        <div>
          <h4 className="text-xs font-medium text-slate-400 mb-1.5">Root cause</h4>
          <p className="text-sm text-slate-200 leading-relaxed">{incident.root_cause}</p>
        </div>
        <div>
          <h4 className="text-xs font-medium text-slate-400 mb-1.5">Impact</h4>
          <p className="text-sm text-slate-200 leading-relaxed">{incident.impact}</p>
        </div>
      </div>

      {/* Numbered Runbook Steps */}
      <div className="px-5 py-4 border-t border-slate-800/80 bg-[#0E1420]">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h4 className="text-xs font-medium text-slate-400">Runbook steps</h4>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {completedCount}/{incident.runbook_steps.length} done
          </span>
        </div>
        <ol className="space-y-2">
          {incident.runbook_steps.map((step, stepIdx) => {
            const isDone = Boolean(completedSteps[stepIdx]);
            return (
              <li key={stepIdx}>
                <button
                  type="button"
                  onClick={() => toggleStep(stepIdx)}
                  className="w-full text-left flex items-start gap-3 py-1.5 px-2 -mx-2 rounded-md hover:bg-slate-800/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 group"
                >
                  <span
                    className={`mt-0.5 w-6 h-5 rounded flex items-center justify-center text-[11px] font-mono tabular-nums shrink-0 border transition-colors ${
                      isDone
                        ? "bg-emerald-950/80 border-emerald-700/70 text-emerald-300"
                        : "bg-slate-900 border-slate-700/80 text-slate-400 group-hover:border-slate-600"
                    }`}
                  >
                    {isDone ? (
                      <Check className="w-3 h-3" aria-hidden="true" />
                    ) : (
                      String(stepIdx + 1).padStart(2, "0")
                    )}
                  </span>
                  <span
                    className={`text-sm leading-relaxed transition-colors ${
                      isDone ? "line-through text-slate-500" : "text-slate-200"
                    }`}
                  >
                    {step}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </article>
  );
}
