/**
 * Learning4Kids
 * Phase 3B — Live observation service.
 */

import {
  updateSession,
  finishSession,
  requireSessionId,
  requireRequestId,
  requireRevision,
  checkSessionRevision,
  checkDuplicateRequest,
  recordSessionRequest,
  prepareSessionInformation,
  SessionValidationError,
} from "../shared/session.js";

import {
  createLiveSession,
  validateLiveSession,
  verifyLiveSessionBase,
  liveObservationsForSave,
  liveSessionSummary,
  LIVE_PERIOD_LABELS,
  formatLiveTime,
} from "../shared/live.js";

import {
  getSkillById,
} from "../shared/skills.js";

import {
  sessionService,
  sessionRequestHash,
  publicSession,
} from "./session-service.js";

import {
  liveStore,
} from "./live-store.js";

import {
  LIVE_EVENT_TAB,
} from "./live-schema.js";

/* ---------- Errors ---------- */

function fail(status, message) {
  throw new SessionValidationError(
    message,

    status
  );
}

/* ---------- Shared operation queue ---------- */

export function createOperationQueue() {
  let queue = Promise.resolve();

  return function serialized(operation) {
    const result = queue.then(
      operation,

      operation
    );

    queue = result.then(
      () => undefined,

      () => undefined
    );

    return result;
  };
}

export const sessionOperationQueue =
  createOperationQueue();

/**
 * Existing Phase 2 operations and Phase 3 live
 * operations must use the same outer queue.
 *
 * This prevents overlapping read-check-write
 * operations within one Node.js process.
 */

export function createQueuedSessionService(
  service = sessionService,

  serialized = sessionOperationQueue
) {
  const operations = [
    "start",
    "get",
    "resume",
    "list",
    "save",
    "finish",
    "reopen",
  ];

  const result = {};

  for (const operation of operations) {
    result[operation] = (body) =>
      serialized(
        () => service[operation](body)
      );
  }

  return Object.freeze(result);
}

export const queuedSessionService =
  createQueuedSessionService();

/* ---------- Session lookup ---------- */

function findSession(
  snapshot,
  sessionId
) {
  requireSessionId(sessionId);

  const session =
    snapshot.sessions.get(sessionId);

  if (!session || session.deletedAt) {
    fail(
      404,

      "Session not found."
    );
  }

  return session;
}

/* ---------- Request validation ---------- */

export function validateLiveFinishRequest(
  body
) {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body)
  ) {
    fail(
      400,

      "Invalid live finish request."
    );
  }

  requireSessionId(body.sessionId);

  requireRequestId(body.requestId);

  requireRevision(body.expectedRevision);

  validateLiveSession(body.live);

  if (
    body.live.sessionId !== body.sessionId
  ) {
    fail(
      409,

      "Live request belongs to another session."
    );
  }

  if (
    body.live.baseRevision !==
    body.expectedRevision
  ) {
    fail(
      409,

      "Live session revision mismatch."
    );
  }

  if (body.live.status !== "active") {
    fail(
      409,

      "Only active live drafts can be finished."
    );
  }

  if (body.live.timer.running) {
    fail(
      409,

      "Pause the live timer before finishing."
    );
  }

  return true;
}

/* ---------- Historical action protection ---------- */

function validateObservationOwnership(
  snapshot,
  live
) {
  for (const id of live.selectedSkillIds) {
    const item = live.observations[id];

    const existing =
      snapshot.observationIndex.get(
        item.observationId
      );

    if (!existing) {
      continue;
    }

    if (existing.row[1] !== live.sessionId) {
      fail(
        409,

        "An observation ID belongs to another session."
      );
    }

    if (existing.row[5] !== item.skillId) {
      fail(
        409,

        "An observation cannot change its skill."
      );
    }

    if (existing.row[33]) {
      fail(
        409,

        "A deleted observation ID cannot be reused."
      );
    }

    if (!item.existing) {
      fail(
        409,

        "A new observation cannot reuse an existing ID."
      );
    }
  }
}

/* ---------- Event ownership ---------- */

function validateEventOwnership(
  snapshot,
  live,
  requestId
) {
  if (
    snapshot.liveRequestIndex.has(requestId)
  ) {
    fail(
      409,

      "This live request has already been processed."
    );
  }

  for (const event of live.events) {
    if (
      snapshot.eventIndex.has(
        event.eventId
      )
    ) {
      fail(
        409,

        "A live event ID is already stored. " +
        "Reload the saved session before continuing."
      );
    }
  }
}

/* ---------- Session information protection ---------- */

/**
 * Live mode uses the saved session information.
 *
 * Session information must be edited using
 * the normal session editor before live mode
 * is opened.
 */

function validateLiveInformation(
  live,
  current
) {
  const incoming =
    prepareSessionInformation(
      live.information
    );

  const saved =
    prepareSessionInformation(
      current.information
    );

  if (
    sessionRequestHash(
      "information",
      incoming
    ) !==
    sessionRequestHash(
      "information",
      saved
    )
  ) {
    fail(
      409,

      "Session information differs from the saved session. " +
      "Save your session information before entering live mode."
    );
  }
}

/* ---------- Initial period protection ---------- */

function validateInitialPeriod(
  live,
  current
) {
  const original = createLiveSession(
    current
  );

  if (
    original.initialPeriod !==
    live.initialPeriod
  ) {
    fail(
      409,

      "The initial live period does not match the saved session type."
    );
  }
}

/* ---------- Annotation descriptions ---------- */

export function formatLiveAnnotation(event) {
  const time = formatLiveTime(
    event.elapsedMs
  );

  const period =
    LIVE_PERIOD_LABELS[event.period] ||
    event.period;

  const skill = event.skillId
    ? getSkillById(event.skillId)
    : null;

  const skillText = skill
    ? ` · ${skill.name} (${skill.section})`
    : "";

  const prefix = event.type === "moment"
    ? "★ Important moment"
    : "Note";

  const text = event.text?.trim();

  return (
    `[${time} · ${period}${skillText}] ` +
    `${prefix}` +
    (text ? `: ${text}` : "")
  );
}

/* ---------- Build final session information ---------- */

export function liveInformationForSave(
  current,
  live
) {
  const information = {
    ...current.information,
  };

  /*
   * Preserve manually entered session duration.
   *
   * Otherwise derive duration from the live
   * timer, excluding pauses.
   */

  if (
    information.durationMinutes == null &&
    live.timer.elapsedMs > 0
  ) {
    information.durationMinutes = Math.max(
      1,

      Math.ceil(
        live.timer.elapsedMs / 60000
      )
    );
  }

  /*
   * Quick notes and important moments remain
   * permanently available in Live events.
   *
   * A readable copy is included in session notes
   * so Phase 2 review and AI analysis can use them.
   */

  const annotations = live.events
    .filter(
      (event) =>
        event.type === "note" ||
        event.type === "moment"
    )
    .map(formatLiveAnnotation);

  if (annotations.length) {
    const heading = "Live observations:";

    const block = [
      heading,

      ...annotations,
    ].join("\n");

    const combined = [
      information.sessionNotes,

      block,
    ]
      .filter(Boolean)
      .join("\n\n");

    if (combined.length <= 10000) {
      information.sessionNotes = combined;
    } else {
      /*
       * Never truncate existing session notes.
       * The complete timeline is still saved
       * separately in the Live events tab.
       */

      const reference =
        `Live observations: ${annotations.length} ` +
        "annotations saved in Live events.";

      const withReference = [
        information.sessionNotes,

        reference,
      ]
        .filter(Boolean)
        .join("\n\n");

      if (withReference.length <= 10000) {
        information.sessionNotes =
          withReference;
      }
    }
  }

  return prepareSessionInformation(
    information
  );
}

/* ---------- Public response ---------- */

function finishResponse(
  session,
  requestId,
  eventCount,
  duplicate = false
) {
  return {
    ok: true,

    duplicate,

    requestId,

    session: publicSession(session),

    live: {
      tab: LIVE_EVENT_TAB,

      eventsSaved: eventCount,

      revision: session.revision,
    },
  };
}

/* ---------- Service factory ---------- */

export function createLiveService(
  store = liveStore,

  serialized = createOperationQueue()
) {
  /* ---------- Open live session ---------- */

  function open(body) {
    return serialized(async () => {
      requireSessionId(body?.sessionId);

      const snapshot = await store.read();

      const session = findSession(
        snapshot,

        body.sessionId
      );

      if (session.status !== "active") {
        fail(
          409,

          "Only active sessions can enter live observation."
        );
      }

      const live = createLiveSession(
        session
      );

      const previousEvents =
        snapshot.eventsBySession.get(
          session.sessionId
        ) ?? [];

      return {
        ok: true,

        session: publicSession(session),

        live,

        previousEventCount:
          previousEvents.length,

        summary: liveSessionSummary(live),
      };
    });
  }

  /* ---------- Check draft compatibility ---------- */

  function check(body) {
    return serialized(async () => {
      requireSessionId(body?.sessionId);

      requireRevision(
        body.expectedRevision
      );

      const snapshot = await store.read();

      const current = findSession(
        snapshot,

        body.sessionId
      );

      let compatible =
        current.status === "active" &&
        current.revision ===
          body.expectedRevision;

      let reason = "";

      if (current.status !== "active") {
        reason =
          "The session has already been finished.";
      } else if (
        current.revision !==
        body.expectedRevision
      ) {
        reason =
          "The saved session has a newer revision.";
      }

      if (compatible && body.live) {
        try {
          verifyLiveSessionBase(
            body.live,

            current
          );

          validateLiveInformation(
            body.live,

            current
          );

          validateInitialPeriod(
            body.live,

            current
          );

          validateObservationOwnership(
            snapshot,

            body.live
          );
        } catch (error) {
          if (error.status !== 409) {
            throw error;
          }

          compatible = false;

          reason = error.message;
        }
      }

      return {
        ok: true,

        compatible,

        reason,

        sessionId: current.sessionId,

        revision: current.revision,

        status: current.status,

        session: publicSession(current),
      };
    });
  }

  /* ---------- Saved timeline ---------- */

  function timeline(body) {
    return serialized(async () => {
      requireSessionId(body?.sessionId);

      const snapshot = await store.read();

      const session = findSession(
        snapshot,

        body.sessionId
      );

      const events =
        snapshot.eventsBySession.get(
          session.sessionId
        ) ?? [];

      return {
        ok: true,

        sessionId: session.sessionId,

        revision: session.revision,

        status: session.status,

        totalEvents: events.length,

        totalActions: events.filter(
          (event) => event.type === "action"
        ).length,

        totalNotes: events.filter(
          (event) => event.type === "note"
        ).length,

        totalMoments: events.filter(
          (event) => event.type === "moment"
        ).length,

        events,
      };
    });
  }

  /* ---------- Finish live session ---------- */

  function finish(body) {
    return serialized(async () => {
      validateLiveFinishRequest(body);

      const requestHash =
        sessionRequestHash(
          "live-finish",

          body
        );

      const snapshot = await store.read();

      const current = findSession(
        snapshot,

        body.sessionId
      );

      /*
       * Duplicate detection must happen before
       * checking status and revision.
       *
       * A successfully finished session is no
       * longer active when the browser retries.
       */

      if (
        checkDuplicateRequest(
          current,

          body.requestId,

          requestHash
        )
      ) {
        const savedEvents =
          snapshot.eventsBySession.get(
            current.sessionId
          ) ?? [];

        const matchingEvents =
          savedEvents.filter(
            (event) =>
              event.requestId === body.requestId
          );

        if (
          current.status !== "finished" ||
          matchingEvents.length !==
            body.live.events.length
        ) {
          fail(
            500,

            "The previous live save could not be verified. " +
            "Existing spreadsheet data was not modified."
          );
        }

        return finishResponse(
          current,

          body.requestId,

          matchingEvents.length,

          true
        );
      }

      checkSessionRevision(
        body.expectedRevision,

        current.revision
      );

      if (current.status !== "active") {
        fail(
          409,

          "This session is already finished."
        );
      }

      /*
       * Validate every existing action,
       * observation ID and timeline event.
       */

      verifyLiveSessionBase(
        body.live,

        current
      );

      validateLiveInformation(
        body.live,

        current
      );

      validateInitialPeriod(
        body.live,

        current
      );

      validateObservationOwnership(
        snapshot,

        body.live
      );

      validateEventOwnership(
        snapshot,

        body.live,

        body.requestId
      );

      /*
       * Generate observations using the shared
       * Phase 3A engine.
       */

      const observations =
        liveObservationsForSave(
          body.live
        );

      const information =
        liveInformationForSave(
          current,

          body.live
        );

      const now = new Date().toISOString();

      /*
       * Phase 2 recalculates all scores.
       *
       * Browser-provided statistics and scores
       * are never trusted.
       */

      const updated = updateSession(
        current,

        {
          expectedRevision:
            body.expectedRevision,

          information,

          observations,

          deletedObservationIds: [],
        },

        {
          now,
        }
      );

      const finished = finishSession(
        updated,

        {
          now,
        }
      );

      const recorded =
        recordSessionRequest(
          finished,

          body.requestId,

          requestHash
        );

      /*
       * One atomic storage operation.
       */

      await store.write(
        snapshot,

        recorded,

        body.live,

        body.requestId
      );

      return finishResponse(
        recorded,

        body.requestId,

        body.live.events.length
      );
    });
  }

  return Object.freeze({
    open,

    check,

    timeline,

    finish,
  });
}

/* ---------- Production service ---------- */

export const liveService =
  createLiveService(
    liveStore,

    sessionOperationQueue
  );