/**
 * Learning4Kids
 * Phase 2B + 2D — Session service.
 */

import {
  createHash,
} from "node:crypto";

import {
  createSession,
  updateSession,
  finishSession,
  reopenSession,
  activeObservations,
  sessionSummary,
  requireSessionId,
  requireRequestId,
  checkSessionRevision,
  checkDuplicateRequest,
  recordSessionRequest,
  SessionValidationError,
} from "../shared/session.js";

import {
  sessionStore,
} from "./session-store.js";

function fail(status, message) {
  throw new SessionValidationError(
    message,
    status
  );
}

/* ---------- Stable request hashing ---------- */

function canonicalJson(value) {
  if (Array.isArray(value)) {
    return (
      "[" +
      value.map(canonicalJson).join(",") +
      "]"
    );
  }

  if (
    value !== null &&
    typeof value === "object"
  ) {
    return (
      "{" +
      Object.keys(value)
        .sort()
        .filter(
          (key) => value[key] !== undefined
        )
        .map(
          (key) =>
            JSON.stringify(key) +
            ":" +
            canonicalJson(value[key])
        )
        .join(",") +
      "}"
    );
  }

  return JSON.stringify(value);
}

export function sessionRequestHash(
  operation,
  body
) {
  return createHash("sha256")
    .update(
      canonicalJson({
        operation,
        body,
      })
    )
    .digest("hex");
}

/* ---------- Public response ---------- */

export function publicSession(session) {
  return {
    version: session.version,

    schemaVersion: session.schemaVersion,

    sessionId: session.sessionId,

    revision: session.revision,

    status: session.status,

    information: session.information,

    observations: activeObservations(session),

    createdAt: session.createdAt,

    updatedAt: session.updatedAt,

    finishedAt: session.finishedAt,

    summary: sessionSummary(session),
  };
}

/* ---------- Service factory ---------- */

export function createSessionService(
  store = sessionStore
) {
  let queue = Promise.resolve();

  /**
   * Serialize read-check-write operations.
   *
   * This protects against overlapping writes
   * within one Node.js process.
   */

  function serialized(operation) {
    const result = queue.then(
      operation,
      operation
    );

    queue = result.then(
      () => undefined,
      () => undefined
    );

    return result;
  }

  function find(snapshot, sessionId) {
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

  function response(
    session,
    duplicate = false
  ) {
    return {
      ok: true,

      duplicate,

      session: publicSession(session),
    };
  }

  function checkObservationOwnership(
    snapshot,
    session
  ) {
    for (const observation of session.observations) {
      const existing =
        snapshot.observationIndex?.get(
          observation.observationId
        );

      if (
        existing &&
        existing.row[1] !== session.sessionId
      ) {
        fail(
          409,
          "An observation ID belongs to another session."
        );
      }
    }
  }

  /* ---------- Start ---------- */

  function start(body) {
    return serialized(async () => {
      requireSessionId(body.sessionId);

      requireRequestId(body.requestId);

      const hash = sessionRequestHash(
        "start",
        body
      );

      const snapshot = await store.read();

      const existing =
        snapshot.sessions.get(
          body.sessionId
        );

      if (existing) {
        if (
          !existing.deletedAt &&
          checkDuplicateRequest(
            existing,
            body.requestId,
            hash
          )
        ) {
          return response(existing, true);
        }

        fail(
          409,
          "This session ID already exists. Resume the existing session."
        );
      }

      const session = createSession(
        body.information,

        {
          sessionId: body.sessionId,
        }
      );

      const recorded = recordSessionRequest(
        session,
        body.requestId,
        hash
      );

      await store.write(
        snapshot,
        recorded
      );

      return response(recorded);
    });
  }

  /* ---------- Resume / get ---------- */

  function get(body) {
    return serialized(async () => {
      const snapshot = await store.read();

      const session = find(
        snapshot,
        body.sessionId
      );

      return response(session);
    });
  }

  /* ---------- History ---------- */

  function list(body = {}) {
    return serialized(async () => {
      const snapshot = await store.read();

      const status = body.status ?? "all";

      if (
        !["all", "active", "finished"]
          .includes(status)
      ) {
        fail(
          400,
          "Invalid session status filter."
        );
      }

      const sessions = [
        ...snapshot.sessions.values(),
      ]
        .filter(
          (session) => !session.deletedAt
        )
        .filter(
          (session) =>
            status === "all" ||
            session.status === status
        )
        .map((session) => {
          const summary =
            sessionSummary(session);

          return {
            sessionId: session.sessionId,

            date: summary.date,

            title: summary.title,

            type: summary.type,

            status: summary.status,

            revision: summary.revision,

            opponent:
              session.information.opponent,

            opponentLevel:
              session.information.opponentLevel,

            position:
              session.information.position,

            durationMinutes:
              session.information.durationMinutes,

            weeklyObservations:
              summary.weeklyObservations,

            monthlyObservations:
              summary.monthlyObservations,

            totalObservations:
              summary.totalObservations,

            totalActions:
              summary.totalActions,

            createdAt: summary.createdAt,

            updatedAt: summary.updatedAt,

            finishedAt: summary.finishedAt,
          };
        })
        .sort(
          (a, b) =>
            b.date.localeCompare(a.date) ||
            b.createdAt.localeCompare(a.createdAt)
        );

      return {
        ok: true,

        sessions,
      };
    });
  }

  /* ---------- Shared mutation handler ---------- */

  function mutate(operation, body) {
    return serialized(async () => {
      requireSessionId(body.sessionId);

      requireRequestId(body.requestId);

      const hash = sessionRequestHash(
        operation,
        body
      );

      const snapshot = await store.read();

      const current = find(
        snapshot,
        body.sessionId
      );

      if (
        checkDuplicateRequest(
          current,
          body.requestId,
          hash
        )
      ) {
        return response(current, true);
      }

      checkSessionRevision(
        body.expectedRevision,
        current.revision
      );

      const now = new Date().toISOString();

      let updated;

      if (
        operation === "save" ||
        operation === "finish"
      ) {
        updated = updateSession(
          current,

          {
            expectedRevision:
              body.expectedRevision,

            information:
              body.information,

            observations:
              body.observations,

            deletedObservationIds:
              body.deletedObservationIds ?? [],
          },

          {
            now,
          }
        );

        if (operation === "finish") {
          updated = finishSession(
            updated,
            {
              now,
            }
          );
        }
      } else if (operation === "reopen") {
        updated = reopenSession(
          current,
          {
            now,
          }
        );
      } else {
        fail(
          400,
          "Unsupported session operation."
        );
      }

      checkObservationOwnership(
        snapshot,
        updated
      );

      const recorded = recordSessionRequest(
        updated,

        body.requestId,

        hash
      );

      await store.write(
        snapshot,
        recorded
      );

      return response(recorded);
    });
  }

  return Object.freeze({
    start,

    get,

    resume: get,

    list,

    save(body) {
      return mutate("save", body);
    },

    finish(body) {
      return mutate("finish", body);
    },

    reopen(body) {
      return mutate("reopen", body);
    },
  });
}

export const sessionService =
  createSessionService();