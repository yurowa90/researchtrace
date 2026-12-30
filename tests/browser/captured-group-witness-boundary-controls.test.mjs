// Public native controls only. These four checks do not implement P11 grouping.
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createP11WitnessHarness } from "../fixtures/record-extract/p11-witness-browser-harness.mjs";
import { registerExistingHarnessPretests } from "../fixtures/record-extract/p11-boundary-pretest-proposal.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const harness = createP11WitnessHarness({ root });
before(() => harness.start());
after(() => harness.close());
registerExistingHarnessPretests({ test, run: harness.run, positive: harness.positive });
