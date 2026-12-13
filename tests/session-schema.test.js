/**
 * Learning4Kids
 * Phase 2A — Spreadsheet schema tests.
 */

import test from "node:test";

import assert from "node:assert/strict";

import {
  SESSION_HEADER,
  SESSION_OBSERVATION_HEADER,
} from "../shared/session.js";

import {
  SESSION_TABLES,
  quoteSessionTab,
  validateSessionTableNames,
  inspectSessionHeader,
  spreadsheetColumnName,
  sessionCell,
  sessionRowData,
  createHeaderRequest,
  allocateSessionTabId,
} from "../lib/session-schema.js";

/* ---------- Table configuration ---------- */

test("Two session tables are configured", () => {
  assert.equal(
    SESSION_TABLES.length,
    2
  );
});

test("Session table configuration is valid", () => {
  assert.equal(
    validateSessionTableNames(),
    true
  );
});

test("Session table uses the shared session header", () => {
  assert.equal(
    SESSION_TABLES[0].header,
    SESSION_HEADER
  );
});

test("Observation table uses the shared observation header", () => {
  assert.equal(
    SESSION_TABLES[1].header,
    SESSION_OBSERVATION_HEADER
  );
});

test("Duplicate tab names are rejected", () => {
  assert.throws(
    () => validateSessionTableNames([
      {
        title: "Sessions",
        header: ["ID"],
      },

      {
        title: "sessions",
        header: ["ID"],
      },
    ])
  );
});

test("Original Skill log cannot become a session tab", () => {
  assert.throws(
    () => validateSessionTableNames([
      {
        title: "Skill log",

        header: ["ID"],
      },
    ])
  );
});

test("Original Notes analysis cannot become a session tab", () => {
  assert.throws(
    () => validateSessionTableNames([
      {
        title: "Notes analysis",

        header: ["ID"],
      },
    ])
  );
});

test("Form Responses 1 cannot become a session tab", () => {
  assert.throws(
    () => validateSessionTableNames([
      {
        title: "Form Responses 1",

        header: ["ID"],
      },
    ])
  );
});

test("Invalid tab names are rejected", () => {
  for (const title of [
    "",
    " ",
    "Missing/Name",
    "Invalid:Name",
    "Invalid?Name",
    "Invalid*Name",
    "Invalid[Name]",
    "a".repeat(101),
  ]) {
    assert.throws(
      () => validateSessionTableNames([
        {
          title,

          header: ["ID"],
        },
      ])
    );
  }
});

/* ---------- Header migration ---------- */

test("Empty headers can be initialized", () => {
  const result = inspectSessionHeader(
    [],
    SESSION_HEADER
  );

  assert.equal(
    result.status,
    "empty"
  );

  assert.equal(
    result.compatible,
    true
  );

  assert.deepEqual(
    result.missing,
    [...SESSION_HEADER]
  );
});

test("Existing complete headers require no upgrade", () => {
  const result = inspectSessionHeader(
    [...SESSION_HEADER],

    SESSION_HEADER
  );

  assert.equal(
    result.status,
    "current"
  );

  assert.equal(
    result.compatible,
    true
  );

  assert.deepEqual(
    result.missing,
    []
  );
});

test("Missing trailing columns can be appended", () => {
  const previous =
    SESSION_HEADER.slice(0, 10);

  const result = inspectSessionHeader(
    previous,

    SESSION_HEADER
  );

  assert.equal(
    result.status,
    "extend"
  );

  assert.equal(
    result.compatible,
    true
  );

  assert.deepEqual(
    result.missing,

    SESSION_HEADER.slice(10)
  );
});

test("Additional user columns are preserved", () => {
  const current = [
    ...SESSION_HEADER,

    "Custom column",

    "Personal comments",
  ];

  const result = inspectSessionHeader(
    current,

    SESSION_HEADER
  );

  assert.equal(
    result.status,
    "additional-columns"
  );

  assert.equal(
    result.compatible,
    true
  );

  assert.deepEqual(
    result.missing,
    []
  );
});

test("Incorrect first column is rejected", () => {
  const current = [...SESSION_HEADER];

  current[0] = "Unknown ID";

  const result = inspectSessionHeader(
    current,

    SESSION_HEADER
  );

  assert.equal(
    result.compatible,
    false
  );

  assert.equal(
    result.column,
    1
  );

  assert.equal(
    result.expected,
    "Session ID"
  );

  assert.equal(
    result.actual,
    "Unknown ID"
  );
});

test("Reordered columns are rejected", () => {
  const current = [...SESSION_HEADER];

  [
    current[0],
    current[1],
  ] = [
    current[1],
    current[0],
  ];

  const result = inspectSessionHeader(
    current,

    SESSION_HEADER
  );

  assert.equal(
    result.compatible,
    false
  );
});

test("Missing internal columns are rejected", () => {
  const current = [...SESSION_HEADER];

  current[5] = "";

  const result = inspectSessionHeader(
    current,

    SESSION_HEADER
  );

  assert.equal(
    result.compatible,
    false
  );

  assert.equal(
    result.column,
    6
  );
});

test("Trailing empty cells do not cause unnecessary upgrades", () => {
  const current = [
    ...SESSION_HEADER,

    "",

    "",
  ];

  const result = inspectSessionHeader(
    current,

    SESSION_HEADER
  );

  assert.equal(
    result.status,
    "current"
  );
});

test("Original observation headers are not mistaken for new headers", () => {
  const result = inspectSessionHeader(
    [
      "Saved at",
      "Session date",
      "Type",
      "Section",
      "Skill",
    ],

    SESSION_OBSERVATION_HEADER
  );

  assert.equal(
    result.compatible,
    false
  );
});

/* ---------- Spreadsheet columns ---------- */

test("Spreadsheet column names are correct", () => {
  const cases = [
    [1, "A"],
    [2, "B"],
    [26, "Z"],
    [27, "AA"],
    [28, "AB"],
    [32, "AF"],
    [34, "AH"],
    [52, "AZ"],
    [53, "BA"],
    [702, "ZZ"],
    [703, "AAA"],
  ];

  for (const [number, expected] of cases) {
    assert.equal(
      spreadsheetColumnName(number),
      expected
    );
  }
});

test("Invalid column numbers are rejected", () => {
  for (const value of [
    0,
    -1,
    1.5,
    "1",
    null,
  ]) {
    assert.throws(
      () => spreadsheetColumnName(value)
    );
  }
});

/* ---------- Spreadsheet range safety ---------- */

test("Tab names with spaces are quoted", () => {
  assert.equal(
    quoteSessionTab(
      "Session observations"
    ),

    "'Session observations'"
  );
});

test("Apostrophes in tab names are escaped", () => {
  assert.equal(
    quoteSessionTab(
      "Player's sessions"
    ),

    "'Player''s sessions'"
  );
});

/* ---------- Cell serialization ---------- */

test("Strings are written using stringValue", () => {
  assert.deepEqual(
    sessionCell("Passing"),

    {
      userEnteredValue: {
        stringValue: "Passing",
      },
    }
  );
});

test("Formula-like notes remain plain text", () => {
  const cell = sessionCell(
    "=SUM(A1:A100)"
  );

  assert.equal(
    cell.userEnteredValue.stringValue,

    "=SUM(A1:A100)"
  );

  assert.equal(
    cell.userEnteredValue.formulaValue,

    undefined
  );
});

test("Dates remain exact ISO strings", () => {
  const cell = sessionCell(
    "2026-05-10"
  );

  assert.equal(
    cell.userEnteredValue.stringValue,

    "2026-05-10"
  );
});

test("Numbers remain numeric", () => {
  assert.deepEqual(
    sessionCell(67.777777777),

    {
      userEnteredValue: {
        numberValue: 67.777777777,
      },
    }
  );
});

test("Zero remains numeric zero", () => {
  assert.deepEqual(
    sessionCell(0),

    {
      userEnteredValue: {
        numberValue: 0,
      },
    }
  );
});

test("True remains boolean true", () => {
  assert.deepEqual(
    sessionCell(true),

    {
      userEnteredValue: {
        boolValue: true,
      },
    }
  );
});

test("False remains boolean false", () => {
  assert.deepEqual(
    sessionCell(false),

    {
      userEnteredValue: {
        boolValue: false,
      },
    }
  );
});

test("Missing spreadsheet values remain blank", () => {
  assert.deepEqual(
    sessionCell(null),

    {}
  );

  assert.deepEqual(
    sessionCell(undefined),

    {}
  );

  assert.deepEqual(
    sessionCell(""),

    {}
  );
});

test("Invalid numbers cannot be stored", () => {
  assert.throws(
    () => sessionCell(NaN)
  );

  assert.throws(
    () => sessionCell(Infinity)
  );
});

test("Unexpected objects cannot be stored", () => {
  assert.throws(
    () => sessionCell({
      value: 1,
    })
  );
});

test("Oversized spreadsheet cells are rejected", () => {
  assert.throws(
    () => sessionCell(
      "a".repeat(50001)
    )
  );
});

test("Spreadsheet rows preserve value order", () => {
  const result = sessionRowData([
    "Passing",
    0,
    3,
    false,
    null,
  ]);

  assert.equal(
    result.values.length,
    5
  );

  assert.equal(
    result.values[0]
      .userEnteredValue.stringValue,

    "Passing"
  );

  assert.equal(
    result.values[1]
      .userEnteredValue.numberValue,

    0
  );

  assert.equal(
    result.values[2]
      .userEnteredValue.numberValue,

    3
  );

  assert.equal(
    result.values[3]
      .userEnteredValue.boolValue,

    false
  );

  assert.deepEqual(
    result.values[4],

    {}
  );
});

/* ---------- Header requests ---------- */

test("New header requests start in row one", () => {
  const request = createHeaderRequest(
    123,

    SESSION_HEADER
  );

  assert.equal(
    request.updateCells.start.rowIndex,
    0
  );

  assert.equal(
    request.updateCells.start.columnIndex,
    0
  );

  assert.equal(
    request.updateCells.start.sheetId,
    123
  );

  assert.equal(
    request.updateCells.rows[0].values.length,

    SESSION_HEADER.length
  );
});

test("Header extension starts after existing columns", () => {
  const request = createHeaderRequest(
    123,

    [
      "New column A",
      "New column B",
    ],

    18
  );

  assert.equal(
    request.updateCells.start.columnIndex,

    18
  );

  assert.equal(
    request.updateCells.rows[0].values.length,

    2
  );
});

test("Header requests cannot overwrite data rows", () => {
  const request = createHeaderRequest(
    123,

    SESSION_OBSERVATION_HEADER
  );

  assert.equal(
    request.updateCells.start.rowIndex,
    0
  );

  assert.equal(
    request.updateCells.rows.length,
    1
  );
});

/* ---------- Numeric tab IDs ---------- */

test("New numeric tab IDs avoid existing tabs", () => {
  const used = new Set([
    0,
    1,
    1000000000,
  ]);

  const id = allocateSessionTabId(
    used
  );

  assert.equal(
    id,
    1000000001
  );

  assert.ok(
    used.has(id)
  );
});

test("Multiple new tabs receive different IDs", () => {
  const used = new Set();

  const first = allocateSessionTabId(
    used
  );

  const second = allocateSessionTabId(
    used
  );

  assert.notEqual(
    first,
    second
  );
});