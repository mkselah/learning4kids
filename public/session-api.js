/**
 * Learning4Kids
 * Session frontend API client.
 */

import {
  api,
  ApiError,
} from "/api.js";

async function request(
  operation,
  body = {},
  timeout = 120000
) {
  const result = await api(
    `/api/session/${operation}`,

    body,

    {
      timeout,
    }
  );

  if (result.ok !== true) {
    throw new ApiError(
      "The server did not confirm the operation."
    );
  }

  return result;
}

async function mutate(operation, body) {
  const result = await request(
    operation,
    body
  );

  if (
    !result.session ||
    result.session.sessionId !== body.sessionId ||
    !Number.isSafeInteger(result.session.revision)
  ) {
    throw new ApiError(
      "Unexpected session confirmation."
    );
  }

  return result;
}

export const sessionApi = Object.freeze({
  start(body) {
    return mutate("start", body);
  },

  get(sessionId) {
    return request("get", {
      sessionId,
    });
  },

  resume(sessionId) {
    return request("resume", {
      sessionId,
    });
  },

  list(status = "all") {
    return request("list", {
      status,
    });
  },

  save(body) {
    return mutate("save", body);
  },

  finish(body) {
    return mutate("finish", body);
  },

  reopen(body) {
    return mutate("reopen", body);
  },

  historical() {
    return request("historical");
  },

  historicalGet(source, date) {
    return request(
      "historical/get",

      {
        source,
        date,
      }
    );
  },

  analysis(sessionId) {
    return request(
      "analysis",

      {
        sessionId,
      }
    );
  },

  analyze(
    sessionId,
    expectedRevision,
    force = false
  ) {
    return request(
      "analyze",

      {
        sessionId,
        expectedRevision,
        force,
      },

      180000
    );
  },
});