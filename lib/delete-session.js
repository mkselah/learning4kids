import {
  requireSessionId,
  requireRequestId,
  requireRevision,
  checkSessionRevision,
  checkDuplicateRequest,
  recordSessionRequest,
  assertSessionEditable,
  activeObservations,
  updateSession,
  SessionValidationError,
} from "../shared/session.js";

import {
  sessionStore,
} from "./session-store.js";

import {
  sessionRequestHash,
} from "./session-service.js";

import {
  sessionOperationQueue,
  createOperationQueue,
} from "./live-service.js";

function fail(status, message) {
  throw new SessionValidationError(
    message,
    status
  );
}

export function createDeleteSessionService(
  store = sessionStore,

  serialized = createOperationQueue()
) {
  return function deleteSession(body = {}) {
    return serialized(async () => {
      requireSessionId(body.sessionId);

      requireRequestId(body.requestId);

      requireRevision(
        body.expectedRevision
      );

      if (body.confirmed !== true) {
        fail(
          400,
          "Session deletion must be confirmed."
        );
      }

      const hash = sessionRequestHash(
        "delete-session",
        body
      );

      const snapshot = await store.read();

      const current = snapshot.sessions.get(
        body.sessionId
      );

      if (!current) {
        fail(404, "Session not found.");
      }

      if (
        checkDuplicateRequest(
          current,
          body.requestId,
          hash
        )
      ) {
        if (!current.deletedAt) {
          fail(
            409,
            "The deletion could not be verified."
          );
        }

        return {
          ok: true,

          deleted: true,

          duplicate: true,

          sessionId: current.sessionId,

          revision: current.revision,

          deletedAt: current.deletedAt,
        };
      }

      if (current.deletedAt) {
        fail(
          404,
          "This session has already been deleted."
        );
      }

      checkSessionRevision(
        body.expectedRevision,
        current.revision
      );

      if (current.status !== "active") {
        fail(
          409,
          "Only active sessions can be deleted."
        );
      }

      assertSessionEditable(current);

      const now = new Date().toISOString();

      const observations =
        activeObservations(current);

      const updated = updateSession(
        current,

        {
          expectedRevision:
            current.revision,

          information:
            current.information,

          observations: [],

          deletedObservationIds:
            observations.map(
              (item) => item.observationId
            ),
        },

        {
          now,
        }
      );

      const deleted = {
        ...updated,

        deletedAt: now,

        updatedAt: now,
      };

      const recorded = recordSessionRequest(
        deleted,

        body.requestId,

        hash
      );

      await store.write(
        snapshot,
        recorded
      );

      return {
        ok: true,

        deleted: true,

        duplicate: false,

        sessionId: recorded.sessionId,

        revision: recorded.revision,

        deletedAt: recorded.deletedAt,

        deletedObservations:
          observations.length,
      };
    });
  };
}

export const deleteActiveSession =
  createDeleteSessionService(
    sessionStore,

    sessionOperationQueue
  );
