import {
  api,
  ApiError,
} from "/api.js";

import {
  isValidSessionId,
} from "/shared/session.js";

let currentSessionId = null;

/* ---------- Existing session requests ---------- */

async function request(
  operation,
  body = {},
  timeout = 120000
) {
  const result = await api(
    `/api/session/${operation}`,
    body,
    { timeout }
  );

  if (result.ok !== true) {
    throw new ApiError(
      "The server did not confirm the operation."
    );
  }

  if (
    result.session &&
    isValidSessionId(result.session.sessionId) &&
    [
      "start",
      "resume",
      "save",
      "finish",
      "reopen",
    ].includes(operation)
  ) {
    currentSessionId = result.session.sessionId;
  }

  if (
    operation === "analysis" &&
    isValidSessionId(result.sessionId)
  ) {
    currentSessionId = result.sessionId;
  }

  return result;
}

async function mutate(operation, body) {
  const result = await request(operation, body);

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

/* ---------- OpenAI navigation ---------- */

function openAnalysis(sessionId) {
  if (!isValidSessionId(sessionId)) {
    throw new ApiError(
      "Select a saved session before opening analysis."
    );
  }

  location.href =
    `/analysis?sessionId=${encodeURIComponent(sessionId)}`;
}

function installAnalysisNavigation() {
  if (location.pathname !== "/sessions") {
    return;
  }

  const link = document.querySelector(
    'header a[href="/analysis"]'
  );

  if (link) {
    link.textContent = "🧠 AI analysis";
  }

  const introduction = document.querySelector(
    "#analysisTab .card .subtle"
  );

  if (introduction) {
    introduction.textContent =
      "View saved analysis below or open the OpenAI analysis page. " +
      "Preview observations, choose English or Danish, compare periods " +
      "and review previous recommendations before generating.";
  }

  const button = document.getElementById(
    "analyzeBtn"
  );

  if (!button) {
    return;
  }

  /*
   * Handle this button before the existing
   * Phase 2 onclick handler.
   */

  button.addEventListener(
    "click",

    (event) => {
      event.preventDefault();

      event.stopImmediatePropagation();

      if (button.disabled) {
        return;
      }

      if (!isValidSessionId(currentSessionId)) {
        window.alert(
          "Reload the saved session before opening AI analysis."
        );

        return;
      }

      openAnalysis(currentSessionId);
    },

    true
  );

  const updateLabel = () => {
    const label = "🧠 Open OpenAI analysis";

    if (button.textContent !== label) {
      button.textContent = label;
    }
  };

  const observer = new MutationObserver(
    updateLabel
  );

  observer.observe(button, {
    childList: true,
    characterData: true,
    subtree: true,
  });

  updateLabel();

  document.getElementById("newBtn")
    ?.addEventListener(
      "click",

      () => {
        currentSessionId = null;
      },

      true
    );
}

if (document.readyState === "loading") {
  document.addEventListener(
    "DOMContentLoaded",
    installAnalysisNavigation,
    { once: true }
  );
} else {
  installAnalysisNavigation();
}

/* ---------- Public API ---------- */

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
      },
      180000
    );
  },

  analyze(sessionId) {
    openAnalysis(sessionId);

    return Promise.resolve({
      ok: true,
      redirected: true,
    });
  },
});
