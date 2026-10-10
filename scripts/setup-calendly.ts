// npm run setup:calendly
// Read-only. Lists the organisation's members (user URIs for seed/designers.json) and event types
// (pick the round-robin consultation event type for settings `calendly_event_type_uri`).
import { config } from "dotenv";
config({ path: ".env.local" });
config();

import { calendly } from "@/lib/integrations/calendly";

type Page<T> = { collection: T[]; pagination: { next_page: string | null } };

async function all<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  let next: string | null = path;
  while (next) {
    const page: Page<T> = await calendly<Page<T>>("GET", next);
    out.push(...page.collection);
    next = page.pagination.next_page;
  }
  return out;
}

async function main() {
  const me = await calendly<{ resource: { uri: string; name: string; current_organization: string } }>("GET", "/users/me");
  const org = me.resource.current_organization;
  console.log(`Token owner: ${me.resource.name}\nOrganisation: ${org}\n`);

  const members = await all<{ role: string; user: { uri: string; name: string; email: string } }>(
    `/organization_memberships?organization=${encodeURIComponent(org)}&count=100`,
  );
  console.log("Members (calendly_user_uri for seed/designers.json):");
  for (const m of members) console.log(`  ${m.user.uri}  ${m.user.name}  ${m.user.email}  [${m.role}]`);

  const types = await all<{ uri: string; name: string; active: boolean; pooling_type: string | null; kind: string; duration: number; profile?: { type: string; name: string } }>(
    `/event_types?organization=${encodeURIComponent(org)}&count=100`,
  );
  console.log("\nEvent types (round_robin team types marked *):");
  for (const t of types) {
    const rr = t.pooling_type === "round_robin";
    console.log(`  ${rr ? "*" : " "} ${t.uri}  ${t.name}  ${t.duration} min  ${t.pooling_type ?? t.kind}${t.profile ? `  (${t.profile.type}: ${t.profile.name})` : ""}${t.active ? "" : "  [inactive]"}`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  if (String(err).includes("403")) console.error("Check the token's scopes and that the account is on a paid plan (round robin needs Teams or above).");
  process.exit(1);
});
