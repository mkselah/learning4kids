/**
 * Learning4Kids
 * Shared browser API client.
 */

let passwordPrompt = null;

let memoryPassword = "";

export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message);

    this.name = "ApiError";
    this.status = status;
  }
}

function readPassword() {
  try {
    return (
      localStorage.getItem("appPassword") ||
      memoryPassword
    );
  } catch {
    return memoryPassword;
  }
}

function storePassword(password) {
  memoryPassword = password;

  try {
    localStorage.setItem(
      "appPassword",
      password
    );
  } catch {
    // Continue using the in-memory password.
  }
}

function requestPassword() {
  if (!passwordPrompt) {
    passwordPrompt = Promise.resolve()
      .then(() => {
        const password = window.prompt(
          "Password:"
        );

        if (password === null) {
          throw new ApiError(
            "Password required.",
            401
          );
        }

        storePassword(password);

        return password;
      })
      .finally(() => {
        passwordPrompt = null;
      });
  }

  return passwordPrompt;
}

/**
 * POST JSON to a local API endpoint.
 *
 * Only authentication failures are retried.
 * Failed save requests are never automatically
 * repeated because they could create duplicates.
 */
export async function api(
  path,
  body = {},
  options = {}
) {
  if (
    typeof path !== "string" ||
    !path.startsWith("/api/")
  ) {
    throw new ApiError(
      "Invalid API endpoint."
    );
  }

  const url = new URL(
    path,
    window.location.origin
  );

  if (
    url.origin !== window.location.origin ||
    !url.pathname.startsWith("/api/")
  ) {
    throw new ApiError(
      "Invalid API endpoint."
    );
  }

  const {
    timeout = 90000,
  } = options;

  const payload = JSON.stringify(body);

  let password = readPassword();

  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();

    const timer = setTimeout(
      () => controller.abort(),
      timeout
    );

    try {
      const response = await fetch(url, {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
          "X-App-Password": password,
        },

        credentials: "same-origin",

        redirect: "error",

        body: payload,

        signal: controller.signal,
      });

      if (response.status === 401) {
        if (attempt === 2) {
          throw new ApiError(
            "Wrong password.",
            401
          );
        }

        password = await requestPassword();

        continue;
      }

      const text = await response.text();

      let result;

      try {
        result = JSON.parse(text);
      } catch {
        throw new ApiError(
          `Invalid server response (${response.status}).`,
          response.status
        );
      }

      if (!response.ok) {
        throw new ApiError(
          result?.error ||
          response.statusText ||
          "Server request failed.",
          response.status
        );
      }

      if (
        result === null ||
        typeof result !== "object"
      ) {
        throw new ApiError(
          "Unexpected server response.",
          response.status
        );
      }

      return result;
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }

      if (error.name === "AbortError") {
        throw new ApiError(
          "The server request timed out."
        );
      }

      throw new ApiError(
        "Cannot reach the server. Check your connection."
      );
    } finally {
      clearTimeout(timer);
    }
  }

  throw new ApiError(
    "Authentication failed.",
    401
  );
}

export const dashboardApi = Object.freeze({
  load(source) {
    return api("/api/data", {
      source,
    });
  },
});

export const guideApi = Object.freeze({
  async save(observation) {
    const result = await api(
      "/api/save",
      observation
    );

    if (result.ok !== true) {
      throw new ApiError(
        "The server did not confirm the save."
      );
    }

    return result;
  },
});

export const analysisApi = Object.freeze({
  sessions(source) {
    return api("/api/sessions", {
      source,
    });
  },

  get(source, date) {
    return api("/api/analysis", {
      source,
      date,
    });
  },

  analyze(source, date) {
    return api(
      "/api/analyze",
      {
        source,
        date,
      },
      {
        timeout: 120000,
      }
    );
  },
});