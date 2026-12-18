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

const REQUEST_TIMEOUT_MS = 90_000;
const GEMINI_MODEL = "gemini-3.5-flash-lite";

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
    summary: { type: "string" },
    incidents: {
      type: "array",
      maxItems: 3,
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          severity: {
            type: "string",
            enum: ["Critical", "High", "Medium", "Low"],
          },
          count: { type: "integer" },
          first_seen: { type: "string" },
          root_cause: { type: "string" },
          impact: { type: "string" },
          runbook_steps: {
            type: "array",
            maxItems: 4,
            items: { type: "string" },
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

const SYSTEM_INSTRUCTION = `You are AlertPulse AI, an IT incident triage copilot. Group duplicate or cascading errors into at most 3 concise incidents.
Keep text very short:
- summary: 1 short sentence in plain English.
- count: grouped event count (>=1).
- first_seen: earliest timestamp or "Not specified".
- root_cause: 1 short plain-English sentence citing key codes/hosts.
- impact: 1 short sentence describing operational impact.
- runbook_steps: up to 4 brief actionable steps per incident.
Order by severity (Critical > High > Medium > Low).`;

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

function isTimeoutError(err: unknown): boolean {
  if (err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError")) {
    return true;
  }
  const msg = getErrorMessage(err).toLowerCase();
  return msg.includes("timed out") || msg.includes("timeout") || msg.includes("aborted");
}

function isTransientError(err: unknown): boolean {
  const status = getErrorStatus(err);
  if (status === 429 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  const msg = getErrorMessage(err).toLowerCase();
  return msg.includes("econnreset") || msg.includes("unavailable");
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error(`Analysis timed out after ${Math.round(ms / 1000)} seconds.`);
      err.name = "TimeoutError";
      reject(err);
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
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
    .slice(0, 3)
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
            .map((s) => s.trim().replace(/^\d+[.)]\s+/, ""))
            .filter((s) => s.length > 0)
            .slice(0, 4)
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
      httpOptions: {
        timeout: REQUEST_TIMEOUT_MS,
        headers: { "User-Agent": "aistudio-build" },
      },
    });

    const prompt = `Group these logs/tickets into at most 3 incidents:\n\n${rawLogs}`;
    const startedAt = Date.now();
    const deadline = startedAt + REQUEST_TIMEOUT_MS;

    let lastError: unknown;
    const maxAttempts = 2;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 1000) {
        const timeoutErr = new Error("Analysis timed out after 90 seconds.");
        timeoutErr.name = "TimeoutError";
        lastError = timeoutErr;
        break;
      }

      const attemptStart = Date.now();
      try {
        const interaction = await withTimeout(
          ai.interactions.create({
            model: GEMINI_MODEL,
            input: prompt,
            system_instruction: SYSTEM_INSTRUCTION,
            generation_config: {
              thinking_level: "minimal",
            },
            store: false,
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: TRIAGE_SCHEMA,
            },
          }),
          remainingMs
        );

        const durationMs = Date.now() - attemptStart;
        const outputText = interaction.output_text?.trim();
        if (!outputText) {
          throw new Error("Gemini returned an empty response.");
        }

        const parsed = JSON.parse(outputText);
        const normalized = normalizePayload(parsed);

        console.log("[AlertPulse Gemini OK]", {
          model: GEMINI_MODEL,
          attempt,
          inputChars: rawLogs.length,
          durationMs,
          incidents: normalized.incidents.length,
        });

        res.json({
          summary: normalized.summary,
          incidents: normalized.incidents,
          analysed_at: new Date().toISOString(),
        });
        return;
      } catch (err) {
        lastError = err;
        const attemptMs = Date.now() - attemptStart;
        console.warn("[AlertPulse Gemini Attempt Failed]", {
          model: GEMINI_MODEL,
          attempt,
          durationMs: attemptMs,
          status: getErrorStatus(err),
          error: getErrorMessage(err),
        });
        if (isTimeoutError(err)) {
          break;
        }
        if (attempt < maxAttempts && isTransientError(err) && deadline - Date.now() > 5000) {
          await sleep(400);
          continue;
        }
        break;
      }
    }

    const totalMs = Date.now() - startedAt;
    const status = getErrorStatus(lastError);
    const rawMsg = getErrorMessage(lastError);
    console.error("[AlertPulse API Error]", {
      model: GEMINI_MODEL,
      totalMs,
      status,
      message: rawMsg,
    });

    if (isTimeoutError(lastError)) {
      res.status(504).json({
        error:
          "Analysis timed out after 90 seconds. Please click Retry Analysis or trim very large log batches.",
      });
      return;
    }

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
