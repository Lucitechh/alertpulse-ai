import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === "production";
const MAX_LOG_CHARS = 250_000;

interface IncidentItem {
  title: string;
  severity: "Critical" | "High" | "Medium" | "Low";
  count: number;
  first_seen: string;
  root_cause: string;
  impact: string;
  runbook_steps: string[];
}

interface GeminiTriagePayload {
  summary: string;
  incidents: IncidentItem[];
}

const TRIAGE_SCHEMA = {
  type: "object",
  properties: {
    summary: {
      type: "string",
      description:
        "A concise 2-3 sentence executive summary in plain English describing what is failing, the primary blast radius, and immediate priority.",
    },
    incidents: {
      type: "array",
      description:
        "Distinct incidents grouped by shared root cause from the raw logs, payloads, or tickets, ordered from highest severity to lowest.",
      items: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Clear, specific incident headline.",
          },
          severity: {
            type: "string",
            enum: ["Critical", "High", "Medium", "Low"],
            description: "Operational severity rating.",
          },
          count: {
            type: "integer",
            description:
              "Count of log lines, failed events, or tickets grouped into this incident (minimum 1).",
          },
          first_seen: {
            type: "string",
            description:
              "Earliest timestamp observed for this incident in the logs, or 'Not specified' if absent.",
          },
          root_cause: {
            type: "string",
            description:
              "Plain-English explanation of why this failure is occurring, referencing concrete signals from the input.",
          },
          impact: {
            type: "string",
            description:
              "Clear description of user, service, or downstream operational impact.",
          },
          runbook_steps: {
            type: "array",
            items: { type: "string" },
            description:
              "Ordered, practical remediation and verification steps an IT support or on-call engineer can execute immediately.",
          },
        },
        required: [
          "title",
          "severity",
          "count",
          "first_seen",
          "root_cause",
          "impact",
          "runbook_steps",
        ],
      },
    },
  },
  required: ["summary", "incidents"],
};

const SYSTEM_INSTRUCTION = `You are AlertPulse AI, a senior incident triage copilot for IT support and site reliability teams.
Your job is to inspect raw system logs, webhook failure payloads, stack traces, or support tickets and turn noisy operational data into clear, deduplicated incidents.

Rules:
1. Group duplicate, retrying, or closely cascading errors that share the same underlying cause into a single incident instead of repeating identical entries.
2. Count or accurately estimate the number of occurrences/events represented in the input for each grouped incident.
3. Extract the earliest timestamp ("first_seen") for each incident from the log text; if no timestamp exists, return "Not specified".
4. Write "root_cause" and "impact" in clear, jargon-accessible plain English while still citing concrete hostnames, status codes, queue names, or error identifiers found in the input.
5. Provide 3 to 6 concrete, ordered "runbook_steps" per incident covering immediate containment/mitigation, verification, and follow-up prevention.
6. Order incidents by severity (Critical -> High -> Medium -> Low) and then by event count descending.
7. Never invent unrelated infrastructure details not grounded in the pasted logs.`;

function getErrorStatus(err: unknown): number | undefined {
  if (typeof err === "object" && err !== null) {
    const maybeStatus = (err as { status?: unknown; statusCode?: unknown }).status ??
      (err as { statusCode?: unknown }).statusCode;
    if (typeof maybeStatus === "number") {
      return maybeStatus;
    }
  }
  return undefined;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  return "Unknown upstream error";
}

function isTransientError(err: unknown): boolean {
  const status = getErrorStatus(err);
  if (status === 429 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  const msg = getErrorMessage(err).toLowerCase();
  return (
    msg.includes("timeout") ||
    msg.includes("econnreset") ||
    msg.includes("unavailable") ||
    msg.includes("temporarily")
  );
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizePayload(raw: unknown): GeminiTriagePayload {
  if (typeof raw !== "object" || raw === null) {
    throw new Error("Model returned an empty or non-object JSON payload.");
  }

  const obj = raw as Record<string, unknown>;
  const summary =
    typeof obj.summary === "string" && obj.summary.trim().length > 0
      ? obj.summary.trim()
      : "Incident analysis completed.";

  const rawIncidents = Array.isArray(obj.incidents) ? obj.incidents : [];
  const validSeverities = new Set(["Critical", "High", "Medium", "Low"]);

  const incidents: IncidentItem[] = rawIncidents
    .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
    .map((item) => {
      const severityRaw = typeof item.severity === "string" ? item.severity.trim() : "Medium";
      const severity = (validSeverities.has(severityRaw) ? severityRaw : "Medium") as
        | "Critical"
        | "High"
        | "Medium"
        | "Low";

      const countNum =
        typeof item.count === "number" && Number.isFinite(item.count) && item.count >= 1
          ? Math.round(item.count)
          : 1;

      const steps = Array.isArray(item.runbook_steps)
        ? item.runbook_steps
            .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
            .map((s) => s.trim())
        : [];

      return {
        title:
          typeof item.title === "string" && item.title.trim().length > 0
            ? item.title.trim()
            : "Unclassified Operational Issue",
        severity,
        count: countNum,
        first_seen:
          typeof item.first_seen === "string" && item.first_seen.trim().length > 0
            ? item.first_seen.trim()
            : "Not specified",
        root_cause:
          typeof item.root_cause === "string" && item.root_cause.trim().length > 0
            ? item.root_cause.trim()
            : "Insufficient detail in the provided logs to isolate root cause.",
        impact:
          typeof item.impact === "string" && item.impact.trim().length > 0
            ? item.impact.trim()
            : "Potential service degradation or delayed processing.",
        runbook_steps:
          steps.length > 0
            ? steps
            : ["Inspect upstream service health and recent configuration changes."],
      };
    });

  return { summary, incidents };
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post("/api/analyse", async (req: Request, res: Response) => {
    const body = req.body as { logs?: unknown } | undefined;
    const rawLogs = typeof body?.logs === "string" ? body.logs.trim() : "";

    if (!rawLogs) {
      res.status(400).json({
        error: "Please paste system logs, webhook payloads, or support tickets before running analysis.",
      });
      return;
    }

    if (rawLogs.length < 10) {
      res.status(400).json({
        error: "The pasted log snippet is too short to diagnose. Include at least one log line or error message.",
      });
      return;
    }

    if (rawLogs.length > MAX_LOG_CHARS) {
      res.status(400).json({
        error: `Log input exceeds the ${MAX_LOG_CHARS.toLocaleString()} character limit. Trim older lines and try again.`,
      });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
      res.status(503).json({
        error:
          "Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets and retry.",
      });
      return;
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });

    const prompt = `Analyse the following raw operational logs, webhook payloads, or support tickets. Group duplicate and related errors into distinct incidents, and return the structured JSON response.\n\n--- RAW LOGS START ---\n${rawLogs}\n--- RAW LOGS END ---`;

    let lastError: unknown;
    const maxAttempts = 3;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const interaction = await ai.interactions.create({
          model: "gemini-4-hydrogen",
          input: prompt,
          system_instruction: SYSTEM_INSTRUCTION,
          generation_config: {
            thinking_level: "low",
          },
          store: false,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: TRIAGE_SCHEMA,
          },
        });

        const outputText = interaction.output_text?.trim();
        if (!outputText) {
          throw new Error("Gemini returned an empty response.");
        }

        const parsed = JSON.parse(outputText);
        const normalized = normalizePayload(parsed);

        res.json({
          summary: normalized.summary,
          incidents: normalized.incidents,
          analysed_at: new Date().toISOString(),
        });
        return;
      } catch (err) {
        lastError = err;
        if (attempt < maxAttempts && isTransientError(err)) {
          await sleep(450 * attempt);
          continue;
        }
        break;
      }
    }

    const status = getErrorStatus(lastError);
    const rawMsg = getErrorMessage(lastError);
    console.error("[AlertPulse API Error]", { status, message: rawMsg });

    if (status === 400 || status === 401 || status === 403) {
      res.status(status === 400 ? 400 : 403).json({
        error:
          "The Gemini API rejected the request or API key. Check GEMINI_API_KEY in Settings > Secrets.",
      });
      return;
    }

    if (status === 429) {
      res.status(429).json({
        error:
          "Gemini API rate limit reached. Wait a few seconds and click Analyse with Gemini again.",
      });
      return;
    }

    res.status(502).json({
      error:
        "Unable to complete log analysis right now due to an upstream AI service error. Please try again in a moment.",
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    } else {
      app.get("*", (_req: Request, res: Response) => {
        res.status(503).send("Application build not found. Run npm run build before starting in production.");
      });
    }
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`AlertPulse AI server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error("Failed to start AlertPulse AI server:", err);
  process.exit(1);
});
