import { EmptyState } from "@/components/ui";

export default function NotFound() {
  return (
    <EmptyState
      title="That enquiry does not exist."
      body="It may have been merged into an earlier call from the same number, or the link is wrong."
      action={{ href: "/enquiries", label: "Back to enquiries" }}
    />
  );
}
