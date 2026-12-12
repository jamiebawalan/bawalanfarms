import { Page } from "@/components/ui";
import { Ask } from "@/components/ask";

export const dynamic = "force-dynamic";

export default function AskPage() {
  return (
    <Page title="Ask" subtitle="Questions about the plots, in your own words.">
      <Ask />
    </Page>
  );
}
