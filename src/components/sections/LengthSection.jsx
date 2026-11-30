import { useMemo } from "react";
import KpiCard from "../KpiCard.jsx";
import ChartLegend from "../ChartLegend.jsx";
import ReturnCohortChart from "../charts/ReturnCohortChart.jsx";
import LengthV4 from "./LengthV4.jsx";
import { filterRows, distinctValues } from "../../lib/loadData.js";
import { subjectFor } from "../../lib/demographics.js";
import { trendDirectionFor, trendPillTextPoints } from "../../lib/trend.js";
import { formatMonthLabel, formatQuarterLabel, formatYtdPriorLabel } from "../../lib/periodLabels.js";

export default function LengthSection({
  lengthRows,
  lengthByExitRows,
  lengthHeadlineRows,
  lengthHeadlineYtdPriorRows = [],
  lengthDistributionRows = [],
  lengthHeadlineByExitRows = [],
  lengthHeadlineByExitQuarterlyRows = [],
  lengthHeadlineByExitYtdPriorRows = [],
  lengthHeadlineMonthlyRows,
  lengthHeadlineQuarterlyRows,
  returnCohortRows,
  populationSegment,
  demographicType,
  demographicCategory,
  filterDimension,
  filterCategory,
  year,
  periodEndMonth,
  selectedQuarter,
  selectedMonth,
}) {
  // Run charts cover the last 2 years, ending at periodEndMonth when
  // OutflowSection's quarter/month drill-down is active, otherwise at the
  // selected Year's end (see LengthV4).
  const effectiveEndMonth = periodEndMonth ?? `${year}-12-31`;
  // Only cohorts whose 6-month return window has fully elapsed have a
  // reportable rate at all (see window_complete in dashboard_return_cohorts.json)
  // — everything more recent is excluded rather than shown as a partial/
  // misleading rate. The most recent 8 of those complete quarters (ending
  // at the selected Year, same as scopedLength above) is what actually
  // renders, i.e. roughly the last 2 years.
  const scopedReturns = useMemo(
    () =>
      filterRows(returnCohortRows, { populationSegment, dimension: filterDimension, category: filterCategory })
        .filter((r) => r.window_complete && Number(r.exit_quarter.slice(0, 4)) <= year)
        .sort((a, b) => a.exit_quarter.localeCompare(b.exit_quarter))
        .slice(-8),
    [returnCohortRows, populationSegment, filterDimension, filterCategory, year]
  );

  // The return-rate headline card is a standalone "most recent quarter"
  // snapshot, not tied to the Year/quarter/month drill-down the way the
  // length headline above is — it says so explicitly ("the most recent
  // quarter with six months of follow-up"), so it's built from every
  // window_complete cohort rather than scopedReturns' Year-capped, 8-quarter
  // window. Compared against the quarter right before it — headlineReturnRows
  // is already sorted ascending and window_complete-only, so the second-to-
  // last row is exactly that.
  const headlineReturnRows = useMemo(
    () =>
      filterRows(returnCohortRows, { populationSegment, dimension: filterDimension, category: filterCategory })
        .filter((r) => r.window_complete)
        .sort((a, b) => a.exit_quarter.localeCompare(b.exit_quarter)),
    [returnCohortRows, populationSegment, filterDimension, filterCategory]
  );
  const latestReturnCohort = headlineReturnRows.at(-1);
  const previousReturnCohort = headlineReturnRows.at(-2);
  // pct_returned is always null exactly when suppression_marker or
  // return_suppression_marker is set (see pipeline/suppression.py) — one
  // marker covers both cases for the headline cell.
  const returnRateCell = (row) =>
    row && {
      value: row.pct_returned != null ? row.pct_returned * 100 : null,
      marker: row.suppression_marker || row.return_suppression_marker,
    };
  const returnRateCurrent = returnRateCell(latestReturnCohort);
  const returnRatePrevious = returnRateCell(previousReturnCohort);
  const returnRatePreviousLabel = previousReturnCohort ? formatQuarterLabel(previousReturnCohort.exit_quarter) : null;
  const latestReturnQuarterLabel = latestReturnCohort ? formatQuarterLabel(latestReturnCohort.exit_quarter) : null;

  // The headline KPI card's universe matches whatever month/quarter/year
  // OutflowSection's own pills have drilled into (selectedMonth ??
  // selectedQuarter ?? year — same priority buildFlowPeriod/OutflowSection's
  // own `period` use), not always the full Year — each grain has its own
  // pooled table (build_length_by_exit.py's build_length_headline_monthly_
  // /_quarterly_/_rows), since "everyone active at any point in the period,
  // measured as of their exit date or period-end if still active" can't be
  // reconstructed by summing/averaging a finer or coarser grain's own rows
  // client-side (same reasoning as dashboard_flow_monthly/quarterly/yearly).
  const scopedHeadlineMonthly = useMemo(
    () => filterRows(lengthHeadlineMonthlyRows, { populationSegment, dimension: filterDimension, category: filterCategory }),
    [lengthHeadlineMonthlyRows, populationSegment, filterDimension, filterCategory]
  );
  const scopedHeadlineQuarterly = useMemo(
    () => filterRows(lengthHeadlineQuarterlyRows, { populationSegment, dimension: filterDimension, category: filterCategory }),
    [lengthHeadlineQuarterlyRows, populationSegment, filterDimension, filterCategory]
  );
  const scopedHeadlineYearly = useMemo(
    () => filterRows(lengthHeadlineRows, { populationSegment, dimension: filterDimension, category: filterCategory }),
    [lengthHeadlineRows, populationSegment, filterDimension, filterCategory]
  );
  const allHeadlineMonths = useMemo(() => distinctValues(scopedHeadlineMonthly, "month").sort(), [scopedHeadlineMonthly]);
  const allHeadlineQuarters = useMemo(() => distinctValues(scopedHeadlineQuarterly, "quarter").sort(), [scopedHeadlineQuarterly]);

  const headlineGrain = selectedMonth ? "month" : selectedQuarter ? "quarter" : "year";
  const headlinePeriodCol = headlineGrain === "month" ? "month" : headlineGrain === "quarter" ? "quarter" : "year";
  const headlinePeriodKey = selectedMonth ?? selectedQuarter ?? year;
  const headlineRows =
    headlineGrain === "month" ? scopedHeadlineMonthly : headlineGrain === "quarter" ? scopedHeadlineQuarterly : scopedHeadlineYearly;
  // Index into whichever grain's own sorted period list resolves "the
  // period immediately before this one" — same prior-period fallback
  // OutflowSection's own previousPeriod uses for its KPI cards' trend arrow,
  // just derived from the length-headline tables instead of the flow ones
  // so this section stays self-contained.
  const previousHeadlinePeriodKey =
    headlineGrain === "month"
      ? allHeadlineMonths[allHeadlineMonths.indexOf(selectedMonth) - 1] ?? null
      : headlineGrain === "quarter"
        ? allHeadlineQuarters[allHeadlineQuarters.indexOf(selectedQuarter) - 1] ?? null
        : year - 1;

  // The headline tooltip below says "still-active people are counted as of
  // {year}'s year-end" — true for a complete year, but wrong for the
  // current, still-in-progress one (build_length_headline_rows actually
  // counts them as of the year's *last available month*, which isn't
  // December yet). Detected the same way OutflowSection's own "Full Year
  // (through Aug)" pill label does (quartersForYear.length < 4), just from
  // dashboard_length_monthly's "overall" rows instead of quarterly flow
  // data, since that's what's already in scope here — every population
  // segment's "overall" dimension has one row per month it has any data
  // for at all, so a year missing a December row is necessarily the
  // current, incomplete one. Only relevant in the full-year view — a
  // selected month is always one real, complete month, and a selected
  // quarter is only ever published once all 3 of its months are (see
  // build_length_headline_quarterly_rows' own completeness guard), so
  // neither needs this caveat.
  const monthsThisYear = useMemo(
    () =>
      filterRows(lengthRows, { populationSegment, dimension: "overall", category: "Overall" })
        .filter((r) => Number(r.month.slice(0, 4)) === year)
        .map((r) => r.month)
        .sort(),
    [lengthRows, populationSegment, year]
  );
  const isPartialYear =
    headlineGrain === "year" && monthsThisYear.length > 0 && !monthsThisYear.some((m) => m.slice(5, 7) === "12");
  const throughLabel = isPartialYear
    ? new Date(monthsThisYear.at(-1)).toLocaleString("en-US", { month: "short", timeZone: "UTC" })
    : null;

  // A partial year's full-year view compares against the prior year capped
  // to the same months (dashboard_length_headline_ytd_prior, e.g. Jan-Oct
  // 2025), not the whole prior year: both then measure still-active people
  // as of the same point in the year. No pill if that row isn't published.
  const headlineRow = headlineRows.find((r) => r[headlinePeriodCol] === headlinePeriodKey);
  const ytdPriorHeadlineRow = isPartialYear
    ? filterRows(lengthHeadlineYtdPriorRows, { populationSegment, dimension: filterDimension, category: filterCategory }).find(
        (r) => r.year === year - 1
      )
    : undefined;
  const previousHeadlineRow = isPartialYear
    ? ytdPriorHeadlineRow
    : previousHeadlinePeriodKey != null
      ? headlineRows.find((r) => r[headlinePeriodCol] === previousHeadlinePeriodKey)
      : undefined;
  const headlinePeriodLabel =
    headlineGrain === "month" ? formatMonthLabel(selectedMonth) : headlineGrain === "quarter" ? formatQuarterLabel(selectedQuarter) : String(year);
  const previousHeadlinePeriodLabel = !previousHeadlineRow
    ? null
    : isPartialYear
      ? formatYtdPriorLabel(previousHeadlineRow.year, previousHeadlineRow.through_month)
      : headlineGrain === "month"
        ? formatMonthLabel(previousHeadlinePeriodKey)
        : headlineGrain === "quarter"
          ? formatQuarterLabel(previousHeadlinePeriodKey)
          : String(previousHeadlinePeriodKey);

  // The distribution is published per year only, so a month/quarter
  // drill-down still shows the whole year it falls in (or the year so far).
  const scopedDistribution = useMemo(
    () =>
      filterRows(lengthDistributionRows, { populationSegment, dimension: filterDimension, category: filterCategory }).filter(
        (r) => r.year === year
      ),
    [lengthDistributionRows, populationSegment, filterDimension, filterCategory, year]
  );
  const yearIsPartial = monthsThisYear.length > 0 && !monthsThisYear.some((m) => m.slice(5, 7) === "12");
  const distributionLabel = yearIsPartial ? `${year} so far` : String(year);

  // Scoping to a demographic category isn't visible once a reader has
  // scrolled past the filter controls above (OutflowSection), so the
  // blurb text says who's being measured explicitly — see subjectFor above.
  const subject = subjectFor(populationSegment, demographicType, demographicCategory);
  const headlineInfoBody =
    headlineGrain === "month"
      ? `All ${subject}, active at any point in ${headlinePeriodLabel}, counted as of their exit date if they left the system (Permanently Housed, Inactive, or Aged Out) or as of ${headlinePeriodLabel}'s month-end if they're still active.`
      : headlineGrain === "quarter"
        ? `All ${subject}, active at any point in ${headlinePeriodLabel}, counted as of their exit date if they left the system (Permanently Housed, Inactive, or Aged Out) or as of ${headlinePeriodLabel}'s quarter-end if they're still active.`
        : isPartialYear
          ? `All ${subject}, active at any point in ${year} so far (through ${throughLabel}), counted as of their exit date if they left the system (Permanently Housed, Inactive, or Aged Out) or as of the most recent available month if they're still active.`
          : `All ${subject}, active at any point in ${year}, counted as of their exit date if they left the system (Permanently Housed, Inactive, or Aged Out) or as of ${year}'s year-end if they're still active.`;

  const scope = useMemo(
    () => ({ populationSegment, dimension: filterDimension, category: filterCategory }),
    [populationSegment, filterDimension, filterCategory]
  );

  return (
    <section className="section">
      <h2 className="section-heading">How long are {subject} actively experiencing homelessness in our system?</h2>
      <p className="section-subhead">Time from becoming active in our system until people exit.</p>
      <LengthV4
        lengthRows={lengthRows}
        lengthByExitRows={lengthByExitRows}
        lengthHeadlineMonthlyRows={lengthHeadlineMonthlyRows}
        headlineByExitRows={lengthHeadlineByExitRows}
        headlineByExitQuarterlyRows={lengthHeadlineByExitQuarterlyRows}
        headlineByExitYtdPriorRows={lengthHeadlineByExitYtdPriorRows}
        scope={scope}
        effectiveEndMonth={effectiveEndMonth}
        headlineRow={headlineRow}
        previousHeadlineRow={previousHeadlineRow}
        headlineGrain={headlineGrain}
        headlinePeriodKey={headlinePeriodKey}
        previousHeadlinePeriodKey={previousHeadlinePeriodKey}
        headlinePeriodLabel={headlinePeriodLabel}
        previousHeadlinePeriodLabel={previousHeadlinePeriodLabel}
        isPartialYear={isPartialYear}
        year={year}
        scopedDistribution={scopedDistribution}
        distributionLabel={distributionLabel}
        subject={subject}
        populationSegment={populationSegment}
        headlineInfoBody={headlineInfoBody}
      />
      <h3 className="kpi-group-heading">What this shows</h3>
      <p className="chart-analysis">
        The time people are active in our system varies widely. Some people exit quickly, while others stay engaged
        for a long time as they wait for housing resources. A longer time isn't always a bad sign, since connecting
        people to housing takes time and staying engaged is better than losing contact. The goal is for people to
        stay connected until they're housed, and for that time to be as short as possible.
      </p>
      <hr className="definitions-divider" />
      <h2 className="section-heading">Do people who exit our system to permanent housing stay housed?</h2>
      <p className="section-subhead">Follows people for six months after they exit our system to permanent housing.</p>
      {latestReturnCohort ? (
        <div className="kpi-row kpi-row-hero">
          <KpiCard
            layout="stat"
            value={returnRateCurrent.marker ? undefined : returnRateCurrent.value != null ? `${Math.round(returnRateCurrent.value)}%` : undefined}
            marker={returnRateCurrent.marker}
            description={`returned to homelessness within six months, among ${subject} who exited our system to permanent housing in ${latestReturnQuarterLabel} (the most recent quarter with six months of follow-up)`}
            trendDirection={trendDirectionFor(returnRateCurrent, returnRatePrevious)}
            trendText={trendPillTextPoints(returnRateCurrent, returnRatePrevious, returnRatePreviousLabel)}
            goodDirection="down"
          />
        </div>
      ) : (
        <p className="chart-note">No data for this selection.</p>
      )}
      <div className="chart-frame-box">
        <p className="chart-frame-title">People who exited our system to permanent housing, by quarter of exit</p>
        <ChartLegend
          items={[
            { kind: "square", color: "var(--chart-2)", label: "Stayed housed" },
            { kind: "square", color: "var(--chart-3)", label: "Returned within six months" },
          ]}
        />
        <ReturnCohortChart rows={scopedReturns} />
        <p className="chart-group-caption">Recent quarters appear once six months have passed.</p>
      </div>
      <h3 className="kpi-group-heading">What this shows</h3>
      <p className="chart-analysis">
        A return means someone who exited our system to permanent housing became active in our system again within
        six months. Fewer returns suggest housing placements are lasting.
      </p>
    </section>
  );
}
