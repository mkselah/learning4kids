/**
 * Learning4Kids
 * Phase 3C — Live observation API client.
 */

import {
  api,
  ApiError,
} from "/api.js";

import {
  requireSessionId,
  requireRevision,
  requireRequestId,
} from "/shared/session.js";

import {
  validateLiveSession,
} from "/shared/live.js";

async function request(
  operation,
  body,
  timeout = 120000
) {
  const result = await api(
    `/api/live/${operation}`,
    body,
    { timeout }
  );

  if (result.ok !== true) {
    throw new ApiError(
      "The server did not confirm the live operation."
    );
  }

  return result;
}

export const liveApi = Object.freeze({
  async open(sessionId) {
    requireSessionId(sessionId);

    const result = await request(
      "open",
      { sessionId }
    );

    if (
      result.session?.sessionId !== sessionId ||
      result.live?.sessionId !== sessionId ||
      result.session.status !== "active" ||
      result.live.baseRevision !== result.session.revision
    ) {
      throw new ApiError(
        "Unexpected live session response."
      );
    }

    validateLiveSession(result.live);

    return result;
  },

  async check(live) {
    validateLiveSession(live);

    const result = await request(
      "check",
      {
        sessionId: live.sessionId,
        expectedRevision: live.baseRevision,
        live,
      }
    );

    if (
      result.sessionId !== live.sessionId ||
      typeof result.compatible !== "boolean"
    ) {
      throw new ApiError(
        "Unexpected draft compatibility response."
      );
    }

    return result;
  },

  async timeline(sessionId) {
    requireSessionId(sessionId);

    const result = await request(
      "timeline",
      { sessionId }
    );

    if (
      result.sessionId !== sessionId ||
      !Array.isArray(result.events) ||
      result.totalEvents !== result.events.length ||
      result.events.some(
        (event) => event.sessionId !== sessionId
      )
    ) {
      throw new ApiError(
        "Unexpected saved timeline response."
      );
    }

    return result;
  },

  async finish(body) {
    requireSessionId(body.sessionId);

    requireRevision(body.expectedRevision);

    requireRequestId(body.requestId);

    validateLiveSession(body.live);

    if (
      body.live.sessionId !== body.sessionId ||
      body.live.baseRevision !== body.expectedRevision ||
      body.live.timer.running
    ) {
      throw new ApiError(
        "Invalid live finish request.",
        400
      );
    }

    const result = await request(
      "finish",
      body,
      180000
    );

    if (
      result.requestId !== body.requestId ||
      result.session?.sessionId !== body.sessionId ||
      result.session.status !== "finished" ||
      !Number.isSafeInteger(result.session.revision) ||
      result.session.revision <= body.expectedRevision ||
      result.live?.eventsSaved !== body.live.events.length ||
      result.live.revision !== result.session.revision
    ) {
      throw new ApiError(
        "The live save confirmation could not be verified."
      );
    }

    return result;
  },
});