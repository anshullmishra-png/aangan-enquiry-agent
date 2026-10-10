// npm run vaani:ranking-config [-- --out vaani/ranking-config.json]
// Builds the body for Vaani's PATCH /api/agent/{agent_id}/analysis from the rule files in content/.
// Vaani ranks in its post-call analysis, and its docs only say the knowledge base is used on live
// calls, so the rubric text is put inline in the disposition prompt (decided 2026-10-10).
// This script only prints or writes the JSON; it does not change anything in Vaani. Paste it in the
// dashboard or send it yourself. Our app never reads these files to decide anything.
import fs from "node:fs";
import path from "node:path";

const read = (f: string) => {
  const p = path.join("content", f);
  if (!fs.existsSync(p)) throw new Error(`content/${f} is missing. It is the rubric source; add it before building the config.`);
  return fs.readFileSync(p, "utf8").trim();
};

const VERDICT = process.env.VAANI_VERDICT_FIELD || "lead_verdict";
const REASON = process.env.VAANI_REASON_FIELD || "verdict_reason";

function build() {
  const qualified = read("qualified.md");
  const services = read("services.md");
  const superHot = read("super-hot.md");

  const prompt = `Rank this inbound enquiry for Aangan Studio using ONLY the rules below.

<qualified.md>
${qualified}
</qualified.md>

<super-hot.md>
${superHot}
</super-hot.md>

<services.md>
${services}
</services.md>

Choose exactly one tag:
- super_hot: passes qualified.md and meets super-hot.md.
- hot: passes qualified.md but does not meet super-hot.md.
- nurture: would qualify, but the caller is not ready to book now (wants to think and call back, or the only workable start is later).
- decline: fails qualified.md (outside the service area, advice only, a volunteered budget clearly below scope, out-of-scope project, and so on).
- escalate: an existing client with a complaint or anything that needs a senior person now.
Asking about price never disqualifies.`;

  return {
    evaluations: {
      dispositions: {
        enabled: true,
        prompt_based: [
          {
            name: VERDICT,
            type: "string",
            prompt,
            list_of_tags: {
              super_hot: "Passes qualified.md and meets super-hot.md",
              hot: "Passes qualified.md, not super hot",
              nurture: "Would qualify but not ready to book now",
              decline: "Fails qualified.md or out of scope",
              escalate: "Existing client complaint or needs a senior person now",
            },
          },
        ],
      },
    },
    extraction: {
      data_collection: {
        enabled: true,
        data_points: [
          {
            name: REASON,
            prompt: `In one plain sentence, give the reason for the ${VERDICT} tag you chose, naming the deciding rule from qualified.md or super-hot.md.`,
            nullable: false,
          },
        ],
      },
    },
  };
}

const outIdx = process.argv.indexOf("--out");
let json: string;
try {
  json = JSON.stringify(build(), null, 2);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
if (outIdx >= 0) {
  fs.writeFileSync(process.argv[outIdx + 1], json + "\n");
  console.log(`Wrote ${process.argv[outIdx + 1]} (${json.length} characters; Vaani's prompt length limit is not documented).`);
} else {
  console.log(json);
}
