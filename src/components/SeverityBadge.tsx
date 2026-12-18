import { AlertCircle, AlertTriangle, Info, OctagonAlert } from "lucide-react";
import type { IncidentSeverity } from "../types/incident";

interface SeverityBadgeProps {
  severity: IncidentSeverity;
}

const SEVERITY_STYLES: Record<
  IncidentSeverity,
  {
    container: string;
    Icon: typeof OctagonAlert;
  }
> = {
  Critical: {
    container: "bg-red-950/70 text-red-300 border-red-800/70",
    Icon: OctagonAlert,
  },
  High: {
    container: "bg-orange-950/70 text-orange-300 border-orange-800/70",
    Icon: AlertTriangle,
  },
  Medium: {
    container: "bg-amber-950/60 text-amber-300 border-amber-800/60",
    Icon: AlertCircle,
  },
  Low: {
    container: "bg-sky-950/60 text-sky-300 border-sky-800/60",
    Icon: Info,
  },
};

export function SeverityBadge({ severity }: SeverityBadgeProps) {
  const config = SEVERITY_STYLES[severity] ?? SEVERITY_STYLES.Medium;
  const { Icon } = config;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium whitespace-nowrap shrink-0 ${config.container}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{severity}</span>
    </span>
  );
}
