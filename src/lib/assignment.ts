import type { Designer, Enquiry } from "@/lib/db/schema";

// How a hot lead is matched to one of the designers is open item 2 (area, project type, round robin
// or a triage person). Until it is decided this returns no designer, and the pipeline records the
// notify and book stages as blocked rather than guessing.

export type AssignmentResult = { designer: Designer; why: string } | { designer: null; why: string };

export type AssignmentRule = (enquiry: Enquiry, activeDesigners: Designer[]) => AssignmentResult | Promise<AssignmentResult>;

const notDecided: AssignmentRule = () => ({ designer: null, why: "Designer assignment rule not decided yet (open item 2)." });

const rules: Record<string, AssignmentRule> = {
  // Register the agreed rule here, then select it with ASSIGNMENT_RULE.
};

export async function assignDesigner(enquiry: Enquiry, activeDesigners: Designer[]): Promise<AssignmentResult> {
  if (activeDesigners.length === 0) return { designer: null, why: "No active designers in the database. Run the designer seed." };
  const rule = rules[process.env.ASSIGNMENT_RULE ?? ""] ?? notDecided;
  return rule(enquiry, activeDesigners);
}
