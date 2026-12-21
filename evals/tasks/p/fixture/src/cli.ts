import { writeFileSync } from "node:fs";
import { BRANCHES } from "./branches.ts";
import { reportCsv } from "./report.ts";
import { salesOf } from "./source.ts";

const date = process.argv[2] ?? new Date().toISOString().slice(0, 10);
writeFileSync(`report-${date}.csv`, reportCsv(BRANCHES, date, salesOf));
console.log("done");
