import Link from "next/link";
import { Note, Page } from "@/components/ui";
import { UnassignedCosts } from "@/components/unassigned-costs";
import { loadLedger } from "@/lib/db/ledger";
import { labelFor } from "@/lib/domain/labels";
import { unassignedCosts } from "@/lib/domain/unassigned";

export const dynamic = "force-dynamic";

/**
 * The costs that belong to no plot, one at a time.
 *
 * Spend with no plot is spend the app cannot show you against the land: the
 * work calendar skips it, the plot filter on the cost list does not reach it,
 * and no plot's cost per plant includes it. Which is how a day the crew was
 * paid for can show as a day nothing happened.
 *
 * Sister screen to "Tidy up the costs", which answers the other half of the
 * same question — that one asks what the work was, this one asks whose plot
 * it was on.
 */
export default async function UnassignedCostsPage() {
  const ledger = await loadLedger();
  const queue = unassignedCosts(ledger, labelFor(ledger));

  return (
    <Page
      title="Costs with no plot"
      subtitle="Spend the app cannot show against any land"
    >
      <Note tone="info">
        Nothing here is lost money — it is money the farm cannot see on a plot.
        A cost with no plot is skipped by the work calendar and counted in no
        plot&apos;s cost per plant, so a day the crew was paid for can look
        like a day nothing happened.
      </Note>

      {/*
        * Named because the two are easy to mix up and the fix is different.
        * A cost with a plot and no cycle needs a cycle backdated, not a plot
        * picked, and it has its own report.
        */}
      <p className="mb-4 text-sm text-ink-soft">
        Looking for costs that have a plot but reach no profit figure? That is{" "}
        <Link
          href="/reports/unattached"
          className="font-semibold text-brand underline underline-offset-4"
        >
          Unattached costs
        </Link>
        , where the plot is known and no cycle was open that day.
      </p>

      <UnassignedCosts
        costs={queue.costs}
        /*
         * The areas go down effective-dated rather than resolved, because the
         * queue walks across two years of dates and each cost is split by the
         * areas in force on its own.
         */
        plots={ledger.plots}
        areas={ledger.plotAreas}
        orphanCentavos={queue.orphanCentavos}
        importedCentavos={queue.importedCentavos}
      />
    </Page>
  );
}
