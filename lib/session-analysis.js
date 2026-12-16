import {
  randomUUID,
} from "node:crypto";

import {
  requireSessionId,
  checkSessionRevision,
} from "../shared/session.js";

import {
  createOperationQueue,
  sessionOperationQueue,
  queuedSessionService,
} from "./live-service.js";

import {
  ANALYSIS_VERSION,
  analysisModel,
  defaultLanguage,
  generateOpenAIAnalysis,
  analysisInstructions,
  configuredPricing,
} from "./analysis.js";

import {
  normalizeAnalysisOptions,
  loadAnalysisSessions,
  buildAnalysisInput,
  buildSessionAnalysisEntries,
  sessionContentHash,
  selectAnalysisPeriod,
  todayISO,
  MAX_ANALYSIS_CHARACTERS,
} from "./analysis-data.js";

import {
  AI_ANALYSIS_TAB,
  SESSION_ANALYSIS_TAB,
  readAnalysisHistory,
  readOldSessionHistory,
  appendAnalysis,
  analysisUsageTotals,
} from "./analysis-store.js";

export {
  SESSION_ANALYSIS_TAB,
  sessionContentHash,
  buildSessionAnalysisEntries,
};

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

/* ---------- Request protection ---------- */

const analysisQueue = createOperationQueue();

const running = new Set();

/* ---------- Previous recommendations ---------- */

export function findPreviousRecommendation(
  records,
  options,
  from
) {
  if (!options.followUp) {
    return null;
  }

  const previous = records.find(
    (record) =>
      record.status === "completed" &&
      record.analysis &&
      record.options.source === options.source &&
      record.to < from
  );

  if (!previous) {
    return null;
  }

  return {
    analysisId: previous.analysisId,

    from: previous.from,

    to: previous.to,

    mainFocus: previous.analysis.main_focus,

    secondaryFocus: previous.analysis.secondary_focus,

    priorities:
      previous.analysis.developmentPriorities ?? [],

    exercises:
      previous.analysis.exercises ?? [],

    nextSession:
      previous.analysis.nextSession ?? [],
  };
}

/* ---------- Build trusted input ---------- */

async function prepare(options, records) {
  const sessions = await loadAnalysisSessions(
    options.includeHistorical
  );

  const today = todayISO();

  const selected = selectAnalysisPeriod(
    sessions,
    options,
    today
  );

  const recommendation =
    findPreviousRecommendation(
      records,
      options,
      selected.from
    );

  return buildAnalysisInput(
    sessions,
    options,
    recommendation,
    today
  );
}

function scopeHistory(records, scopeHash) {
  return records.filter(
    (record) =>
      record.scopeHash === scopeHash &&
      record.status === "completed"
  );
}

function resultFor(
  options,
  prepared,
  records
) {
  const history = scopeHistory(
    records,
    prepared.scopeHash
  );

  const saved = history[0] ?? null;

  return {
    ok: true,

    tab: AI_ANALYSIS_TAB,

    options,

    provider: "OpenAI",

    model: analysisModel(),

    configured: Boolean(
      process.env.OPENAI_API_KEY?.trim()
    ),

    pricing: configuredPricing(),

    contentHash: prepared.contentHash,

    scopeHash: prepared.scopeHash,

    from: prepared.from,

    to: prepared.to,

    characterCount: prepared.characterCount,

    maximumCharacters: MAX_ANALYSIS_CHARACTERS,

    tooLarge: prepared.tooLarge,

    sessionCount: prepared.sessionCount,

    observationCount: prepared.observationCount,

    preview: prepared.input,

    instructions: analysisInstructions(
      options.language
    ),

    saved,

    history: history.map((record) => ({
      ...record,

      stale:
        record.contentHash !== prepared.contentHash,
    })),

    stale: Boolean(
      saved &&
      saved.contentHash !== prepared.contentHash
    ),

    usage: analysisUsageTotals(records),
  };
}

/* ---------- Available sessions ---------- */

export async function analysisOverview() {
  const sessions = await sessionOperationQueue(
    () => loadAnalysisSessions(true)
  );

  const records = await readAnalysisHistory();

  const history = records
    .filter(
      (record) =>
        record.status === "completed"
    );

  return {
    ok: true,

    model: analysisModel(),

    configured: Boolean(
      process.env.OPENAI_API_KEY?.trim()
    ),

    language: defaultLanguage(),

    today: todayISO(),

    usage: analysisUsageTotals(records),

    sessions: sessions.map((session) => ({
      sessionId: session.sessionId,

      date: session.information.date,

      title: session.information.title || "",

      type: session.information.type,

      historical: Boolean(session.historical),

      sources: [
        ...new Set(
          session.observations
            .filter((item) => !item.deletedAt)
            .map((item) => item.source)
        ),
      ],

      observations: session.observations.filter(
        (item) => !item.deletedAt
      ).length,
    })),

    history,
  };
}

/* ---------- Preview ---------- */

export async function previewAnalysis(body) {
  const options = normalizeAnalysisOptions(body);

  const records = await readAnalysisHistory();

  const prepared = await sessionOperationQueue(
    () => prepare(options, records)
  );

  return resultFor(
    options,
    prepared,
    records
  );
}

/* ---------- Generate ---------- */

export async function generateAnalysis(body) {
  const options = normalizeAnalysisOptions(body);

  if (
    typeof body.contentHash !== "string" ||
    !/^[a-f0-9]{64}$/.test(body.contentHash)
  ) {
    fail(
      400,
      "Preview the current analysis before generating."
    );
  }

  if (body.confirmed !== true) {
    fail(400, "OpenAI confirmation is required.");
  }

  const key = body.contentHash;

  if (running.has(key)) {
    fail(409, "This analysis is already running.");
  }

  running.add(key);

  try {
    return await analysisQueue(async () => {
      const records = await readAnalysisHistory();

      const prepared = await sessionOperationQueue(
        () => prepare(options, records)
      );

      if (prepared.contentHash !== key) {
        fail(
          409,
          "The observations changed. Refresh the preview."
        );
      }

      if (
        body.expectedRevision != null &&
        options.period === "single" &&
        !options.sessionId.startsWith("legacy:")
      ) {
        checkSessionRevision(
          body.expectedRevision,
          prepared.revision
        );
      }

      const history = scopeHistory(
        records,
        prepared.scopeHash
      );

      const latest = history[0] ?? null;

      if (
        latest &&
        latest.contentHash === prepared.contentHash &&
        body.force !== true
      ) {
        return {
          ...resultFor(
            options,
            prepared,
            records
          ),

          cached: true,
        };
      }

      if (prepared.tooLarge) {
        fail(
          413,
          "The analysis input is too large. Disable notes or select a shorter period."
        );
      }

      const version = history.reduce(
        (maximum, record) =>
          Math.max(maximum, record.version),
        0
      ) + 1;

      const baseRecord = {
        analysisId: `ana_${randomUUID()}`,

        analysisVersion: ANALYSIS_VERSION,

        scopeHash: prepared.scopeHash,

        contentHash: prepared.contentHash,

        version,

        options,

        provider: "OpenAI",

        model: analysisModel(),

        requestedModel: analysisModel(),

        sessionId: options.sessionId ?? null,

        revision: prepared.revision,

        sessionCount: prepared.sessionCount,

        observationCount: prepared.observationCount,

        from: prepared.from,

        to: prepared.to,

        date: prepared.to,

        previousAnalysisId:
          prepared.input.previousRecommendation
            ?.analysisId ?? null,
      };

      let generated;

      try {
        generated = await generateOpenAIAnalysis(
          prepared.input,
          options.language
        );
      } catch (error) {
        if (error.usage) {
          await appendAnalysis({
            ...baseRecord,

            status: "failed",

            analyzedAt: new Date().toISOString(),

            usage: error.usage,

            responseId: error.responseId ?? null,

            analysis: null,
          });
        }

        throw error;
      }

      const record = {
        ...baseRecord,

        ...generated,

        analyzedAt: new Date().toISOString(),

        status: "completed",
      };

      /*
       * Recheck saved observations after OpenAI responds.
       * Do not present an outdated result as current.
       */

      return sessionOperationQueue(async () => {
        let current;

        try {
          current = await prepare(
            options,
            records
          );
        } catch (error) {
          await appendAnalysis({
            ...record,

            status: "failed",

            analysis: null,
          });

          throw error;
        }

        if (
          current.contentHash !== prepared.contentHash ||
          (
            body.expectedRevision != null &&
            current.revision !== prepared.revision
          )
        ) {
          await appendAnalysis({
            ...record,

            status: "failed",

            analysis: null,
          });

          fail(
            409,
            "Observations changed during analysis. Refresh and try again."
          );
        }

        await appendAnalysis(record);

        return {
          ...resultFor(
            options,
            current,
            [record, ...records]
          ),

          cached: false,
        };
      });
    });
  } finally {
    running.delete(key);
  }
}

/* ---------- Existing Sessions page ---------- */

function sessionOptions(sessionId) {
  return {
    sessionId,

    source: "combined",

    period: "single",

    language: defaultLanguage(),

    includeHistorical: false,

    compare: false,

    followUp: false,

    includeNotes: true,
  };
}

export async function getSessionAnalysis(body) {
  const id = requireSessionId(body.sessionId);

  const result = await queuedSessionService.get({
    sessionId: id,
  });

  const session = result.session;

  const [records, oldHistory] = await Promise.all([
    readAnalysisHistory(),

    readOldSessionHistory(id),
  ]);

  const history = records.filter(
    (record) =>
      record.status === "completed" &&
      record.sessionId === id &&
      record.options.period === "single" &&
      record.options.source === "combined"
  );

  const combinedHistory = [
    ...history,
    ...oldHistory,
  ];

  const saved = combinedHistory[0] ?? null;

  let stale = false;

  if (saved) {
    if (saved.legacy || session.status !== "finished") {
      stale = true;
    } else {
      const prepared = await sessionOperationQueue(
        () => prepare(saved.options, records)
      );

      stale =
        saved.contentHash !== prepared.contentHash;
    }
  }

  return {
    ok: true,

    sessionId: id,

    saved,

    history: combinedHistory,

    stale,
  };
}

export async function generateSessionAnalysis(body) {
  const id = requireSessionId(body.sessionId);

  const result = await queuedSessionService.get({
    sessionId: id,
  });

  checkSessionRevision(
    body.expectedRevision,
    result.session.revision
  );

  if (result.session.status !== "finished") {
    fail(409, "Finish the session first.");
  }

  if (body.confirmed !== true) {
    fail(
      400,
      "Open the AI analysis page to confirm sending data to OpenAI."
    );
  }

  const options = sessionOptions(id);

  const preview = await previewAnalysis(options);

  const generated = await generateAnalysis({
    ...options,

    confirmed: true,

    contentHash: preview.contentHash,

    force: body.force === true,

    expectedRevision: body.expectedRevision,
  });

  return {
    ok: true,

    sessionId: id,

    cached: generated.cached,

    saved: generated.saved,

    history: generated.history,

    stale: generated.stale,

    tab: AI_ANALYSIS_TAB,
  };
}
