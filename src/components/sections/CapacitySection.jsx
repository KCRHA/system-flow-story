import { useMemo } from "react";
import ChartLegend from "../ChartLegend.jsx";
import CapacityCardChart from "../charts/CapacityCardChart.jsx";
import { POPULATION_SEGMENTS } from "../FilterBar.jsx";

const PROJECT_TYPES = ["es", "th", "rrh", "ph"];
// Rapid Re-Housing has no fixed inventory (time-limited rental assistance in
// private-market housing — see the note under the card row below), so it's
// excluded from the unit-count/utilization cards, but still appears in
// turnover, which only needs enrollment/exit counts, not units.
const UNITS_AND_UTILIZATION_TYPES = PROJECT_TYPES.filter((t) => t !== "rrh");

const CARD_LABELS = { es: "Emergency shelter", th: "Transitional housing", ph: "Permanent housing" };
const TURNOVER_LABELS = { es: "Emergency shelter", th: "Transitional housing", rrh: "Rapid re-housing", ph: "Permanent housing" };
const GOAL_TEXT = {
  es: "Goal is for people to move on to stable housing",
  th: "Goal is for people to move on to stable housing",
  rrh: "Goal is for people to move on and keep their housing",
  ph: "Goal is for people to stay housed",
};

// Emergency Shelter is the one exception to this dashboard's usual unit/
// household capacity basis — see pipeline/build_capacity.py's module
// docstring. ES programs serve individuals who aren't necessarily part of a
// fixed household the way TH/RRH/PH enrollments are, so ES reads its
// inventory/utilization/turnover from the bed/person-based fields
// (beds_in_system, bed_pct_utilization, people_per_bed) instead of the
// unit/household ones (units_in_system, pct_utilization, households_per_unit)
// every other project type still uses. Both bases exist on every row
// regardless (see build_capacity.py) — this map is what actually picks.
const INVENTORY_FIELD = { es: "beds_in_system", th: "units_in_system", ph: "units_in_system" };
const UTILIZATION_FIELD = { es: "bed_pct_utilization", th: "pct_utilization", ph: "pct_utilization" };
const PER_UNIT_FIELD = { es: "people_per_bed", th: "households_per_unit", rrh: "households_per_unit", ph: "households_per_unit" };
const INVENTORY_UNIT_LABEL = { es: "beds", th: "units", ph: "units" };
const PER_UNIT_LABEL = { es: "bed", th: "unit", rrh: "unit", ph: "unit" };
const POPULATION_LABEL = { es: "people", th: "households", rrh: "households", ph: "households" };

function monthAbbrev(month) {
  return new Date(month).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
}
function shortMonthYearLabel(month) {
  const d = new Date(month);
  return `${d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })} ${d.getUTCFullYear()}`;
}

// Capacity carries one additional "subregion" row per (period, project_type)
// beyond its default system-wide totals — see pipeline/build_capacity.py and
// config.py's SUBREGION_DISPLAY_LABELS. Every row this component reads from
// capacityRows/capacityYearlyRows must be scoped to exactly one subregion
// value first (the unscoped "Overall" rows, or one specific subregion's own
// rows), same reasoning as every other section's own dimension/category
// filter — summing/averaging across subregion scopes afterward would double-
// count units and mis-derive the ratio fields (see build_capacity.py's own
// module docstring on why each scope's ratios are computed independently).
const OVERALL_SUBREGION = "Overall";

// Capacity rows are also scoped by population_segment (see
// pipeline/build_capacity.py's _with_scopes): Single Adults shows only
// adult-only programs and Families only family-only programs. Every other
// population selection shows all programs.
const ALL_POPULATION = "all_population";
const CAPACITY_POPULATION_SCOPES = {
  single_adults: "adult-only programs",
  family: "family-only programs",
};

export default function CapacitySection({ capacityRows, capacityYearlyRows, year, populationSegment, demographicType, demographicCategory, capacitySubregion }) {
  const subregionScope = capacitySubregion ?? OVERALL_SUBREGION;
  const populationScope = populationSegment in CAPACITY_POPULATION_SCOPES ? populationSegment : ALL_POPULATION;
  const inScope = (r) =>
    (r.subregion ?? OVERALL_SUBREGION) === subregionScope && (r.population_segment ?? ALL_POPULATION) === populationScope;
  // `r.subregion ?? OVERALL_SUBREGION`, not a bare `r.subregion` compare —
  // an export built before this column existed carries no "subregion" field
  // at all, which must still read as the unscoped "Overall" row it always
  // was, not silently fail to match and empty out the whole section.
  const scopedCapacityRows = useMemo(
    () => capacityRows.filter(inScope),
    [capacityRows, subregionScope, populationScope]
  );
  const scopedCapacityYearlyRows = useMemo(
    () => capacityYearlyRows.filter(inScope),
    [capacityYearlyRows, subregionScope, populationScope]
  );
  const yearRows = useMemo(
    () => scopedCapacityRows.filter((r) => Number(r.month.slice(0, 4)) === year).sort((a, b) => a.month.localeCompare(b.month)),
    [scopedCapacityRows, year]
  );
  const monthsInYear = useMemo(() => [...new Set(yearRows.map((r) => r.month))].sort(), [yearRows]);
  const latestMonth = monthsInYear.at(-1);
  // Mirrors LengthSection's own isPartialYear: a year missing a December row
  // is necessarily the current, still-in-progress one — every completed year
  // in this export runs through December.
  const isPartialYear = monthsInYear.length > 0 && !monthsInYear.some((m) => m.slice(5, 7) === "12");
  const throughAbbrev = isPartialYear ? monthAbbrev(latestMonth) : null;

  // One snapshot per year (that year's last available month) from 2021
  // through the selected year, per project type — the trend each card's own
  // mini chart plots. Built from the full scopedCapacityRows history (not
  // yearRows, which is scoped to the selected year alone), so each card
  // shows multiple years of capacity/utilization even though only the
  // selected year's headline figures are called out in text.
  const cardYears = useMemo(() => {
    const years = [...new Set(scopedCapacityRows.map((r) => Number(r.month.slice(0, 4))))].filter((y) => y <= year);
    return years.sort((a, b) => a - b);
  }, [scopedCapacityRows, year]);
  const cardSeries = useMemo(
    () =>
      UNITS_AND_UTILIZATION_TYPES.map((type) => {
        const inventoryField = INVENTORY_FIELD[type];
        const utilizationField = UTILIZATION_FIELD[type];
        return {
          project_type: type,
          points: cardYears.map((y) => {
            const monthsForYear = scopedCapacityRows
              .filter((r) => r.project_type === type && Number(r.month.slice(0, 4)) === y)
              .sort((a, b) => a.month.localeCompare(b.month));
            const last = monthsForYear.at(-1);
            // Inventory is the year's last-month snapshot; utilization is
            // the annual figure (total nights used / total nights
            // available across the year, or year to date for the current
            // one) from the yearly export, so beds that opened mid-year
            // only count for the nights they existed.
            const yearlyRow = scopedCapacityYearlyRows.find((r) => r.project_type === type && r.year === y);
            // CapacityCardChart.jsx stays generic over units_in_system/
            // pct_utilization — this is where ES's beds_in_system/
            // bed_pct_utilization get mapped into those same field names.
            return {
              year: y,
              month: last?.month ?? null,
              units_in_system: last?.[inventoryField] ?? null,
              pct_utilization: yearlyRow?.[utilizationField] ?? null,
            };
          }),
        };
      }),
    [scopedCapacityRows, scopedCapacityYearlyRows, cardYears]
  );

  // Sourced from the separate yearly export (dashboard_capacity_yearly.json),
  // not derived from yearRows/the monthly table — EnrolledDuringTimeframe
  // is a monthly snapshot, so summing 12 months would count a household
  // once per month of their stay instead of once for the year.
  const turnoverRows = useMemo(
    () =>
      PROJECT_TYPES.map((type) => {
        const row = scopedCapacityYearlyRows.find((r) => r.project_type === type && r.year === year);
        return {
          project_type: type,
          pct_exited: row?.pct_exited ?? null,
          per_unit: row?.[PER_UNIT_FIELD[type]] ?? null,
        };
      }),
    [scopedCapacityYearlyRows, year]
  );

  // Capacity is program-level inventory data (see build_capacity.py), so
  // most of the person-level filters up top can't carry through to it.
  // Always spell out which do and which don't, since readers otherwise
  // assume every filter follows them down the page. Year always applies;
  // Population only for Single Adults/Families (adult-only/family-only
  // programs); Demographic/Characteristic only for the two subregion
  // types, which scope by program_attributes.Subregion (see
  // capacitySubregion's own comment in App.jsx).
  const populationLabel = POPULATION_SEGMENTS.find((o) => o.value === populationSegment)?.label;
  const applied = ["Year"];
  const notApplied = [];
  if (populationScope !== ALL_POPULATION) {
    applied.push(`Population (${populationLabel}, showing ${CAPACITY_POPULATION_SCOPES[populationScope]})`);
  } else if (populationSegment !== ALL_POPULATION) {
    notApplied.push(`Population (${populationLabel})`);
  }
  if (capacitySubregion != null) {
    applied.push(`Demographic/Characteristic (${capacitySubregion} programs)`);
  } else if (demographicType !== "overall") {
    notApplied.push(`Demographic/Characteristic (${demographicCategory})`);
  }
  const filterNote = (
    <p className="section-filter-scope">
      {`Filters applied here: ${applied.join("; ")}.`}
      {notApplied.length > 0
        ? ` Not applied here: ${notApplied.join("; ")}. Capacity is counted by program, not by person.`
        : applied.length === 1
          ? " Other filters only apply here for Single Adults, Families with Children, or a subregion, because capacity is counted by program, not by person."
          : ""}
    </p>
  );

  if (!yearRows.length) {
    return (
      <section className="section">
        <h2 className="section-heading">
          How much capacity does our system have, and how quickly does it turn over?
        </h2>
        {filterNote}
        <p className="suppressed-note">No data available for this year.</p>
      </section>
    );
  }

  return (
    <section className="section">
      <h2 className="section-heading">
        How much capacity does our system have, and how quickly does it turn over?
      </h2>
      {filterNote}

      <div className="section-header">
        <div>
          <h3 className="chart-frame-title">How full is each program type?</h3>
          <p className="section-subhead">
            Utilization near 100% means a program type has little room left. Across years and program types,
            utilization stays consistently high, so the system is running near capacity.
          </p>
        </div>
        <ChartLegend
          items={[
            { kind: "line", color: "var(--text-navy)", label: "Capacity" },
            { kind: "band", color: "var(--chart-7)", label: "In use" },
            { kind: "ring", color: "var(--text-navy)", label: "Selected year" },
          ]}
        />
      </div>
      <div className="capacity-card-row">
        {UNITS_AND_UTILIZATION_TYPES.map((type) => {
          const series = cardSeries.find((s) => s.project_type === type);
          const latest = series?.points.at(-1);
          const pct = latest?.pct_utilization != null ? Math.round(latest.pct_utilization * 100) : null;
          const unitLabel = INVENTORY_UNIT_LABEL[type];
          return (
            <div className="kpi-card capacity-card" key={type}>
              <h4 className="length-panel-title">{CARD_LABELS[type]}</h4>
              {latest?.units_in_system != null ? (
                <>
                  <div className="kpi-value-row">
                    <span className="kpi-value">{Math.round(latest.units_in_system).toLocaleString()}</span>
                    <span className="kpi-percent-total">
                      {unitLabel} as of {shortMonthYearLabel(latest.month)}
                    </span>
                  </div>
                  <p className="kpi-description">
                    {pct != null ? `${pct}%` : "—"} in use in {year}
                    {isPartialYear && ` (through ${throughAbbrev})`}
                  </p>
                </>
              ) : (
                <p className="suppressed-note">No data available.</p>
              )}
              <div className="capacity-card-chart">
                <CapacityCardChart points={series?.points ?? []} unitLabel={unitLabel} />
              </div>
            </div>
          );
        })}
      </div>
      <p className="chart-note-left">
        Rapid re-housing isn't included. It provides time-limited rental assistance in private-market housing, so
        there are no fixed units in our inventory to measure.
      </p>

      <div className="section-header">
        <h3 className="chart-frame-title">How quickly does each program type turn over?</h3>
        <ChartLegend
          items={[
            { kind: "square", color: "var(--chart-2)", label: "Exited" },
            { kind: "square", color: "var(--gray-light)", label: "Still in program" },
          ]}
        />
      </div>
      <div className="turnover-card">
        {turnoverRows.map((row) => {
          const pctExited = row.pct_exited != null ? Math.round(row.pct_exited * 100) : null;
          const populationLabel = POPULATION_LABEL[row.project_type];
          const perUnitLabel = PER_UNIT_LABEL[row.project_type];
          return (
            <div className="turnover-row" key={row.project_type}>
              <div className="turnover-col">
                <h4 className="length-panel-title">{TURNOVER_LABELS[row.project_type]}</h4>
                <p className="kpi-description">{GOAL_TEXT[row.project_type]}</p>
              </div>
              <div className="turnover-col">
                {row.per_unit != null ? (
                  <>
                    <div className="kpi-value-row">
                      <span className="kpi-value">{row.per_unit.toFixed(1)}</span>
                    </div>
                    <p className="kpi-description">
                      average {populationLabel} served per {perUnitLabel} in {year}
                      {isPartialYear && ` (through ${throughAbbrev})`}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="turnover-no-data">No per-{perUnitLabel} figure</p>
                    <p className="kpi-description">See note below</p>
                  </>
                )}
              </div>
              <div className="turnover-col">
                <p className="turnover-bar-label">
                  {pctExited != null ? `${pctExited}%` : "No data"} of people served in {year} exited
                </p>
                <div className="turnover-bar-track">
                  {pctExited != null && <div className="turnover-bar-fill" style={{ width: `${pctExited}%` }} />}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <p className="chart-note-left">
        Rapid re-housing has no per-unit figure. It provides time-limited rental assistance in private-market
        housing, so there are no fixed units in our inventory to measure.
      </p>

      <h3 className="kpi-group-heading">What this shows</h3>
      <p className="chart-analysis">
        Capacity shows how much room the system has, and turnover shows how many people each unit or bed serves in a
        year.{" "}
        <strong>Permanent housing succeeds when people stay housed.</strong>{" "}
        <strong>Shelter, Transitional, and Rapid-Rehousing succeed when people move on to stable housing</strong>, so
        where people go matters as much as how many people leave. For length of stay, see the{" "}
        <a href="https://kcrha.org/community-data/system-performance/" target="_blank" rel="noreferrer">
          System Performance Dashboard
        </a>
        .
      </p>
    </section>
  );
}
