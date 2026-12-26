import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "./jobId" || specifier === "@/lib/jobId") {
      return nextResolve(new URL("../src/lib/jobId.ts", import.meta.url).href, context);
    }
    return nextResolve(specifier, context);
  },
});

const { parseApplicationsFromCSV } = await import("../src/lib/csv.ts");

// 1. Multiline quoted notes + BOM + ISO timestamp date
const multilineCsv =
  '\uFEFFCompany,Role,Status,Date Applied,Cycle,Posting URL,Notes\n' +
  '"Acme, Inc.",Software Engineer,Interview,2026-05-01T00:00:00Z,Summer 2026,https://acme.test/1,"Line 1\nLine 2\n""Quoted"""\n' +
  'Beta Corp,Product Intern,Applied,2026-05-02,,https://beta.test/2,Simple note\n';

const parsed = parseApplicationsFromCSV(multilineCsv);
assert.equal(parsed.count, 2, "Should parse multiline quoted CSV into exactly 2 rows");
assert.equal(parsed.rows[0].company, "Acme, Inc.");
assert.equal(parsed.rows[0].appliedDate, "2026-05-01", "ISO UTC date must not shift back by timezone");
assert.equal(parsed.rows[0].cycle, "Summer 2026");
assert.equal(parsed.rows[0].notes, 'Line 1\nLine 2\n"Quoted"');
assert.equal(parsed.rows[1].company, "Beta Corp");

// 2. TSV detection on header only (tab inside notes shouldn't misclassify CSV as TSV)
const csvWithTabInBody =
  'Company,Role,Notes\n' +
  'Gamma,SWE,"has\ttab"\n';
const parsedTab = parseApplicationsFromCSV(csvWithTabInBody);
assert.equal(parsedTab.count, 1);
assert.equal(parsedTab.rows[0].company, "Gamma");
assert.equal(parsedTab.rows[0].notes, "has\ttab");

console.log("All CSV parser checks passed successfully!");
