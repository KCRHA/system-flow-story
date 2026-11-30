import { useMemo, useState } from "react";
import KpiCard from "../KpiCard.jsx";
import ChartLegend from "../ChartLegend.jsx";
import FilterBar from "../FilterBar.jsx";
import LengthChart from "../charts/LengthChart.jsx";
import LengthChartMedian from "../charts/LengthChartMedian.jsx";
import LengthDonutChart, { DONUT_SLICES } from "../charts/LengthDonutChart.jsx";
import { filterRows, INSUFFICIENT_POPULATION_MARKER, suppressedMessage } from "../../lib/loadData.js";
import { trendDirectionFor, trendPillText } from "../../lib/trend.js";

// The length-of-time section's five visuals (the donut, average and median
// tiles, and their run charts) for everyone by default, switchable to one
// outflow type with the dropdown. LengthSection
// works out the period (year/quarter/month drill-down) and passes it in.

const OUTFLOW_OPTIONS = [
  { value: "all", label: "Everyone" },
  { value: "permanently_housed", label: "Permanently Housed" },
  { value: "inactive", label: "Inactive (excluding deceased)" },
  { value: "still_active", label: "Still Active" },
  { value: "aged_out", label: "Aged Out", yyaOnly: true },
];
const PANEL_TYPES = ["permanently_housed", "inactive", "still_active", "aged_out"];

// Who a tile counts, for its description line.
function whoFor(outflow, subject, period) {
  switch (outflow) {
    case "permanently_housed":
      return `${subject} who exited to permanent housing in ${period}`;
    case "inactive":
      return `${subject} who became inactive in ${period}`;
    case "still_active":
      return period.endsWith(" so far")
        ? `${subject} still active as of the most recent month of ${period.replace(" so far", "")}`
        : `${subject} still active at the end of ${period}`;
    case "aged_out":
      return `${subject} who aged out of youth and young adult services in ${period}`;
    default:
      return `all ${subject} active in ${period}`;
  }
}

/** "Everyone" donut rows, summed from the per-outflow panels. A bucket is
 * shown only when it's shown in every panel, so nothing hidden in a panel
 * can be worked out from the sum. Null when a panel is blanked whole (its
 * people can't be counted in), which the caller explains. */
function combinePanels(rows) {
  const panels = PANEL_TYPES.map((t) => rows.filter((r) => r.exit_type === t)).filter((p) => p.length);
  if (!panels.length) return [];
  if (panels.some((p) => p.every((r) => r.suppression_marker === INSUFFICIENT_POPULATION_MARKER))) return null;
  const total = panels.reduce((sum, p) => sum + (p.find((r) => r.total != null)?.total ?? 0), 0);
  const buckets = [...new Set(panels.flatMap((p) => p.map((r) => r.bucket)))];
  return buckets.map((bucket) => {
    const parts = panels.map((p) => p.find((r) => r.bucket === bucket));
    const hidden = parts.some((r) => !r || r.suppression_marker != null || r.count == null);
    return {
      bucket,
      total,
      count: hidden ? null : parts.reduce((sum, r) => sum + r.count, 0),
      suppression_marker: hidden ? "*" : null,
    };
  });
}

export default function LengthV4({
  lengthRows,
  lengthByExitRows,
  lengthHeadlineMonthlyRows,
  headlineByExitRows,
  headlineByExitQuarterlyRows,
  headlineByExitYtdPriorRows,
  scope,
  effectiveEndMonth,
  headlineRow,
  previousHeadlineRow,
  headlineGrain,
  headlinePeriodKey,
  previousHeadlinePeriodKey,
  headlinePeriodLabel,
  previousHeadlinePeriodLabel,
  isPartialYear,
  year,
  scopedDistribution,
  distributionLabel,
  subject,
  populationSegment,
  headlineInfoBody,
}) {
  const [outflow, setOutflow] = useState("all");
  const options = OUTFLOW_OPTIONS.filter((o) => !o.yyaOnly || populationSegment === "yya");
  const active = options.some((o) => o.value === outflow) ? outflow : "all";

  // Monthly run-chart rows for the chosen outflow, last 24 months.
  const runRows = useMemo(() => {
    const source =
      active === "all"
        ? filterRows(lengthHeadlineMonthlyRows, scope)
        : active === "still_active"
          ? filterRows(lengthRows, scope)
          : filterRows(lengthByExitRows, scope).filter((r) => r.exit_type === active);
    return source
      .filter((r) => r.month <= effectiveEndMonth)
      .sort((a, b) => a.month.localeCompare(b.month))
      .slice(-24);
  }, [active, lengthHeadlineMonthlyRows, lengthRows, lengthByExitRows, scope, effectiveEndMonth]);

  // Tile rows for the chosen outflow: the headline itself for everyone;
  // otherwise the headline split by outflow (year/quarter), or that
  // month's own row of the monthly tables in a month drill-down.
  const tileRowFor = (periodKey, previous) => {
    if (periodKey == null) return undefined;
    if (active === "all") return previous ? previousHeadlineRow : headlineRow;
    if (headlineGrain === "month") {
      const monthly = active === "still_active" ? filterRows(lengthRows, scope) : filterRows(lengthByExitRows, scope).filter((r) => r.exit_type === active);
      return monthly.find((r) => r.month === periodKey);
    }
    if (headlineGrain === "quarter") {
      return filterRows(headlineByExitQuarterlyRows, scope).find((r) => r.exit_type === active && r.quarter === periodKey);
    }
    const yearly = previous && isPartialYear ? headlineByExitYtdPriorRows : headlineByExitRows;
    return filterRows(yearly, scope).find((r) => r.exit_type === active && r.year === periodKey);
  };
  const tileRow = tileRowFor(headlinePeriodKey, false);
  const previousTileRow = tileRowFor(isPartialYear ? year - 1 : previousHeadlinePeriodKey, true);
  const cell = (row, col) => row && { value: row[col], marker: row.suppression_marker };

  const periodText = `${headlinePeriodLabel}${isPartialYear ? " so far" : ""}`;
  const who = whoFor(active, subject, periodText);
  const activeLabel = options.find((o) => o.value === active).label;

  const donutRows = useMemo(
    () => (active === "all" ? combinePanels(scopedDistribution) : scopedDistribution.filter((r) => r.exit_type === active)),
    [active, scopedDistribution]
  );

  // Average and median charts share one scale so the gap between them reads.
  const yMax = useMemo(() => {
    const values = runRows.flatMap((r) => [r.mean_days, r.p75_days, r.median_days]).filter((v) => v != null);
    return values.length ? Math.max(...values) * 1.1 : null;
  }, [runRows]);
  const isExit = active !== "all" && active !== "still_active";

  const tile = (kind) => {
    const col = kind === "average" ? "mean_days" : "median_days";
    const current = cell(tileRow, col);
    const previous = cell(previousTileRow, col);
    const label = kind === "average" ? "Average days experiencing homelessness" : "Median days experiencing homelessness";
    return (
      <div className="kpi-row kpi-row-hero kpi-row-hero--pair">
        <KpiCard
          label={label}
          value={current?.value != null ? `${Math.round(current.value).toLocaleString()} days` : undefined}
          marker={current?.marker}
          description={who}
          trendDirection={trendDirectionFor(current, previous)}
          trendText={trendPillText(current, previous, previousHeadlinePeriodLabel)}
          goodDirection="down"
          info={{
            title: label,
            body:
              active === "all"
                ? headlineInfoBody
                : `${headlineInfoBody} This tile counts only those whose longest time in our system in the period ended this way (${activeLabel}).`,
          }}
        />
      </div>
    );
  };

  return (
    <>
      <div className="length-v4-top">
        <div className="length-v4-intro">
          <p className="length-v4-blurb">
            <strong>Average</strong> is the total time experienced by everyone, divided by the number of people.
            People who experience homelessness for a very long time pull the average up, so a relatively small group
            has a large effect on it. It often aligns more closely with what providers observe, because people who
            experience homelessness for longer are present in the system for more of the year and are encountered
            more often.
          </p>
          <p className="length-v4-blurb">
            <strong>Median</strong> is the middle value: if everyone were lined up from the shortest time experiencing
            homelessness to the longest, it is the time of the person in the middle. Because a small number of very
            long stays doesn't move it, the median is usually lower than the average and can appear lower than what
            providers see day to day.
          </p>
          <p className="length-v4-blurb">
            The donut chart shows how time experiencing homelessness is distributed. Most people experience
            homelessness for a relatively short time, while a smaller group experiences it for much longer. The
            median always falls within the wedge that contains the person in the middle (the bottom center of the
            donut chart).
          </p>
          <FilterBar>
            <label>
              Outflow type
              <select value={active} onChange={(e) => setOutflow(e.target.value)}>
                {options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          </FilterBar>
        </div>
        <div className="chart-frame-box length-v4-donut">
          <p className="length-panel-title">
            Time experiencing homelessness, {active === "all" ? "everyone" : activeLabel}, {distributionLabel}
          </p>
          <ChartLegend items={DONUT_SLICES.map((s) => ({ kind: "dot", color: s.color, label: s.label }))} />
          {donutRows === null ? (
            <p className="chart-note">
              Not shown for everyone in this selection: one outflow type is too small to show safely. Choose an
              outflow type above.
            </p>
          ) : !donutRows.length ? (
            <p className="chart-note">No one in this group.</p>
          ) : donutRows.every((r) => r.suppression_marker === INSUFFICIENT_POPULATION_MARKER) ? (
            <p className="chart-note">{suppressedMessage(INSUFFICIENT_POPULATION_MARKER)}.</p>
          ) : (
            <LengthDonutChart rows={donutRows} height={240} showTotal={false} />
          )}
        </div>
      </div>
      <div className="length-v4-pair">
        <div>
          {tile("average")}
          <div className="chart-frame-box">
            <p className="length-panel-title">Average days, by month</p>
            <ChartLegend items={[{ kind: "line", color: "var(--chart-2)", label: "Monthly average" }]} />
            {runRows.length ? (
              <LengthChart rows={runRows} width={560} height={300} yMax={yMax} yAxisLabel="Days" isExit={isExit} />
            ) : (
              <p className="chart-note">No data for this selection.</p>
            )}
          </div>
        </div>
        <div>
          {tile("median")}
          <div className="chart-frame-box">
            <p className="length-panel-title">Median days, by month</p>
            <ChartLegend
              items={[
                { kind: "line", color: "var(--chart-2)", label: "Monthly median" },
                { kind: "band", color: "var(--chart-7)", label: "Middle 50% of people" },
              ]}
            />
            {runRows.length ? (
              <LengthChartMedian rows={runRows} width={560} height={300} yMax={yMax} yAxisLabel="Days" isExit={isExit} />
            ) : (
              <p className="chart-note">No data for this selection.</p>
            )}
          </div>
        </div>
      </div>
      {active === "all" && headlineGrain !== "month" && (
        <p className="chart-group-caption length-v4-caption">
          Each point on the lines counts everyone active that month. People who experience homelessness for a long
          time are active every month, while people with short stays appear in only a month or two, so long stays
          make up a larger share of any single month. This is why the monthly lines sit higher than the tiles, which
          count each person active during the period once.
        </p>
      )}
    </>
  );
}
