import { pathToFileURL } from "node:url";

type PlanningCheck = Readonly<{ runPlanningCheck: (spec: Readonly<{ hidden: readonly string[]; answeredInRepo?: readonly string[] }>) => void }>;

const grader = process.env["OSO_EVAL_PLANNING_GRADER"];
if (grader === undefined) {
  process.stderr.write("OSO_EVAL_PLANNING_GRADER is not set: the eval runner passes the planning grader\n");
  process.exit(2);
}
const { runPlanningCheck } = (await import(pathToFileURL(grader).href)) as PlanningCheck;
runPlanningCheck({ hidden: ["rate-limit", "currency", "amount-format", "weight", "empty-rates", "selection", "charge-after-quote", "errors", "scope"], answeredInRepo: ["client-reuse", "payments-pattern", "consumer"] });
