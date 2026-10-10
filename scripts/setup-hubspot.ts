// npm run setup:hubspot
// Creates the Aangan custom contact properties. Safe to re-run: existing properties are left alone.
//
// Private app scopes needed:
//   crm.objects.contacts.read, crm.objects.contacts.write   (upsert contacts)
//   crm.objects.deals.read,    crm.objects.deals.write      (hot-lead deals)
//   crm.schemas.contacts.read, crm.schemas.contacts.write   (this script: create properties)
//   crm.schemas.deals.read                                  (list pipelines and stages, below)
//   crm.objects.owners.read                                 (list owners, below)
import { config } from "dotenv";
config({ path: ".env.local" });
config();

import { HubSpotError, hubspotRequest } from "@/lib/integrations/hubspot";

const GROUP = { name: "aangan", label: "Aangan enquiry desk", displayOrder: -1 };

const option = (v: string, i: number) => ({ label: v, value: v, displayOrder: i, hidden: false });

const PROPERTIES = [
  {
    name: "aangan_verdict",
    label: "Aangan verdict",
    type: "enumeration",
    fieldType: "select",
    options: ["super_hot", "hot", "nurture", "decline", "escalate", "missed", "unclassified"].map(option),
  },
  // Only filled when Vaani returns a score.
  { name: "aangan_score", label: "Aangan score (from Vaani)", type: "number", fieldType: "number" },
  { name: "aangan_source", label: "Aangan source", type: "enumeration", fieldType: "select", options: ["phone", "whatsapp", "webform"].map(option) },
  { name: "aangan_summary", label: "Aangan summary", type: "string", fieldType: "textarea" },
  { name: "aangan_transcript_url", label: "Aangan transcript URL", type: "string", fieldType: "text" },
];

async function main() {
  try {
    await hubspotRequest("POST", "/crm/v3/properties/contacts/groups", GROUP);
    console.log(`created group ${GROUP.name}`);
  } catch (err) {
    if (err instanceof HubSpotError && err.status === 409) console.log(`group ${GROUP.name} exists`);
    else throw err;
  }
  for (const p of PROPERTIES) {
    try {
      await hubspotRequest("POST", "/crm/v3/properties/contacts", { ...p, groupName: GROUP.name });
      console.log(`created ${p.name}`);
    } catch (err) {
      if (err instanceof HubSpotError && err.status === 409) console.log(`exists  ${p.name}`);
      else throw err;
    }
  }

  // Show deal pipelines and stages so HUBSPOT_DEAL_PIPELINE_ID / HUBSPOT_DEAL_STAGE_ID can be set.
  try {
    const pipelines = await hubspotRequest<{ results: { id: string; label: string; stages: { id: string; label: string }[] }[] }>(
      "GET",
      "/crm/v3/pipelines/deals",
    );
    console.log("\nDeal pipelines (pick one for HUBSPOT_DEAL_PIPELINE_ID and a stage for HUBSPOT_DEAL_STAGE_ID):");
    for (const pl of pipelines.results) {
      console.log(`  ${pl.id}  ${pl.label}`);
      for (const s of pl.stages) console.log(`      ${s.id}  ${s.label}`);
    }
  } catch (err) {
    console.log(`\nCould not list deal pipelines (${err instanceof Error ? err.message : err}). Needs crm.schemas.deals.read.`);
  }

  // Owners, so HUBSPOT_DEAL_OWNER_ID can be set (optional; blank leaves new deals unowned).
  try {
    const owners = await hubspotRequest<{ results: { id: string; firstName?: string; lastName?: string; email?: string }[] }>(
      "GET",
      "/crm/v3/owners?limit=100",
    );
    console.log("\nOwners (pick one for HUBSPOT_DEAL_OWNER_ID):");
    for (const o of owners.results) console.log(`  ${o.id}  ${[o.firstName, o.lastName].filter(Boolean).join(" ")} ${o.email ?? ""}`);
  } catch (err) {
    console.log(`\nCould not list owners (${err instanceof Error ? err.message : err}). Needs crm.objects.owners.read.`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  if (err instanceof HubSpotError && err.status === 403) {
    console.error("The private app is missing scopes. See the list at the top of scripts/setup-hubspot.ts.");
  }
  process.exit(1);
});
