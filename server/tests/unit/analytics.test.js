import { it, expect } from "vitest";
import { csvCell, operationalCsv } from "../../src/utils/operational-csv.js";
it("neutralizes spreadsheet formulas and escapes quotes, delimiters and line breaks", () => {
  for (const value of ["=1", " -2", "@x", "+x", "\t=1", "\r\n@x", "＋abc"])
    expect(csvCell(value).startsWith(`"'`)).toBe(true);
  expect(csvCell('a,"b"\nc')).toBe('"a,""b""\nc"');
});
it("rejects oversized aggregate exports", () => {
  expect(() =>
    operationalCsv({ summary: {}, trend: Array(5000).fill({}) }),
  ).toThrow("5,000");
});
