/**
 * Learning4Kids
 * Phase 3B — Live spreadsheet upgrade utility.
 *
 * Preview:
 * npm run live:preview
 *
 * Apply:
 * npm run live:upgrade
 */

import {
  getSessionSheetId,
  planSessionUpgrade,
} from "../lib/session-schema.js";

import {
  LIVE_SCHEMA_VERSION,
  LIVE_EVENT_TAB,
  LIVE_EVENT_HEADER,
  planLiveUpgrade,
  upgradeLiveSchema,
} from "../lib/live-schema.js";

/* ---------- Arguments ---------- */

const args = process.argv.slice(2);

const apply = args.includes("--apply");

const unknown = args.filter(
  (argument) => argument !== "--apply"
);

if (unknown.length) {
  console.error(
    "Unknown arguments:",
    unknown.join(", ")
  );

  process.exit(1);
}

/* ---------- Output ---------- */

function heading() {
  console.log("");

  console.log(
    "Learning4Kids — Phase 3B"
  );

  console.log(
    "Live observation spreadsheet upgrade"
  );

  console.log(
    "======================================"
  );

  console.log("");

  console.log(
    `Schema version: ${LIVE_SCHEMA_VERSION}`
  );

  console.log(
    `Mode: ${apply ? "APPLY" : "PREVIEW ONLY"}`
  );

  console.log(
    `Live events tab: ${LIVE_EVENT_TAB}`
  );

  console.log(
    `Columns: ${LIVE_EVENT_HEADER.length}`
  );

  console.log("");
}

/* ---------- Main ---------- */

async function main() {
  heading();

  const sheetId = getSessionSheetId();

  console.log(
    "Checking existing Phase 2 tables..."
  );

  const sessionPlan =
    await planSessionUpgrade(
      sheetId
    );

  console.log("");

  console.log(
    `Spreadsheet: ${sessionPlan.spreadsheetTitle}`
  );

  console.log("");

  console.table(
    sessionPlan.operations
  );

  console.log("");

  console.log(
    "Checking Phase 3 live events table..."
  );

  const livePlan =
    await planLiveUpgrade(
      sheetId
    );

  console.log("");

  console.table(
    livePlan.operations
  );

  console.log("");

  console.log(
    "Live event columns:"
  );

  console.table(
    LIVE_EVENT_HEADER.map(
      (name, index) => ({
        Column: index + 1,

        Name: name,
      })
    )
  );

  console.log("");

  if (
    !sessionPlan.requiresUpgrade &&
    !livePlan.requiresUpgrade
  ) {
    console.log(
      "✓ Spreadsheet structure is already current."
    );

    console.log("");

    return;
  }

  if (!apply) {
    console.log(
      "PREVIEW ONLY — No spreadsheet changes were made."
    );

    console.log("");

    console.log(
      "Review the spreadsheet name and planned operations."
    );

    console.log("");

    console.log(
      "To apply the upgrade:"
    );

    console.log("");

    console.log(
      "  npm run live:upgrade"
    );

    console.log("");

    return;
  }

  console.log(
    "Applying spreadsheet upgrade..."
  );

  const result =
    await upgradeLiveSchema(
      sheetId
    );

  console.log("");

  console.table([
    {
      Tab: result.title,

      Columns: result.header.length,

      Status: "Ready",
    },
  ]);

  console.log("");

  console.log(
    result.upgraded
      ? "✓ Live events spreadsheet tab created."
      : "✓ Live events spreadsheet tab verified."
  );

  console.log("");

  console.log(
    "Existing observation records were not rewritten."
  );

  console.log(
    "Existing skill logs and analysis records were preserved."
  );

  console.log("");
}

main().catch((error) => {
  console.error("");

  console.error(
    "Live spreadsheet upgrade failed."
  );

  console.error("");

  console.error(error.message);

  console.error("");

  console.error(
    "Run npm run live:preview to inspect the spreadsheet."
  );

  console.error("");

  process.exitCode = 1;
});