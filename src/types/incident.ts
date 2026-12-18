export type IncidentSeverity = "Critical" | "High" | "Medium" | "Low";

export interface TriagedIncident {
  title: string;
  severity: IncidentSeverity;
  count: number;
  first_seen: string;
  root_cause: string;
  impact: string;
  runbook_steps: string[];
}

export interface TriageAnalysisResponse {
  summary: string;
  incidents: TriagedIncident[];
  analysed_at: string;
}

export interface OutagePreset {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  logs: string;
}
