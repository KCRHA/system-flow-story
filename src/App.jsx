import { useEffect, useMemo, useState } from "react";
import { loadDashboardData, loadMonthlyFlowForYear, loadQuarterlyFlowForDimension, filterRows, distinctValues } from "./lib/loadData.js";
import { DEMOGRAPHIC_TYPES, POPULATION_SEGMENTS } from "./components/FilterBar.jsx";
import LengthSection from "./components/sections/LengthSection.jsx";
import OutflowSection from "./components/sections/OutflowSection.jsx";
import CapacitySection from "./components/sections/CapacitySection.jsx";

// "Race / Ethnicity" is the one demographic type that isn't a 1-to-1 stand-in
// for a single pipeline dimension — each race is its own independent binary
// dimension (see config.py's RACE_DIMENSIONS), so a person can be
// "Included" in more than one at once (e.g. Black AND Hispanic/Latina/o).
// This maps the visible category label picked in the UI to the real
// (dimension, category) pair the data is actually keyed by — every other
// demographic type already has dimension === type, category === the
// picked label, so this is the one place that distinction matters.
const RACE_ETHNICITY_CATEGORY_DIMENSIONS = {
  "American Indian, Alaska Native, or Indigenous": "race_aian",
  "Asian or Asian American": "race_asian",
  "Black, African American, or African": "race_black",
  "Native Hawaiian or Pacific Islander": "race_nhpi",
  White: "race_white",
  "Hispanic/Latina/o": "race_hl",
  "Middle Eastern or North African": "race_mena",
  Multiracial: "race_multiracial",
};

// unsheltered_in_period's real categories are "Included"/"Not Included" —
// the same generic Included/Not Included convention every other binary
// dimension in the pipeline uses (see config.py's RACE_DIMENSIONS), not a
// label written for display. Same fix as RACE_ETHNICITY_CATEGORY_DIMENSIONS
// above: show a real label in the dropdown, translate it back to the
// dimension's actual category value in resolveDemographicScope.
const UNSHELTERED_CATEGORY_LABELS = {
  "Unsheltered this period": "Included",
  "Not unsheltered this period": "Not Included",
};

// Same pattern as RACE_ETHNICITY_CATEGORY_DIMENSIONS above: project type
// engagement is 5 independent binary dimensions (see pipeline/config.py's
// PROJECT_ENGAGEMENT_GROUPS), not one dimension with 5 overlapping
// categories, since a person can be engaged with more than one project
// type in the same period (e.g. Street Outreach AND Emergency Shelter).
// "Engaged" here means the person had an enrollment of that project type
// overlapping ANY part of the currently selected time period, not just one
// still open at the period's end. "Housing Programs" bundles PSH, RRH, and
// both generic PH types (Housing Only + Housing with Services).
const PROJECT_ENGAGEMENT_CATEGORY_DIMENSIONS = {
  "Emergency Shelter": "project_engaged_es",
  "Street Outreach": "project_engaged_so",
  "Housing Programs": "project_engaged_housing",
  "Transitional Housing": "project_engaged_th",
  "Coordinated Entry": "project_engaged_ce",
};

// Same pattern as PROJECT_ENGAGEMENT_CATEGORY_DIMENSIONS above: subregion
// engagement is 6 independent binary dimensions (see pipeline/config.py's
// SUBREGION_ENGAGEMENT_GROUPS), not one dimension with 6 overlapping
// categories, since a person can access services in more than one
// subregion in the same period (e.g. Seattle Metro AND South King County).
// "Engaged" here means the person had a homelessness-indicating event
// (ClientStatus == "Homeless" in event_systemwide) at a program located in
// that subregion, overlapping ANY part of the currently selected time
// period — not last_known_subregion's own person-level "where do they
// live" question (a different dimension, see RACE_ETHNICITY_CATEGORY_
// DIMENSIONS-style comment pattern). Label text ("Southeast King County")
// is the display spelling; the pipeline's own literal join value differs
// slightly ("South East King County", with a space) — see config.py's
// SUBREGION_ENGAGEMENT_GROUPS comment — but that distinction never reaches
// the frontend, which only ever sees the dimension key on the right.
// Urban Unincorporated (and Pierce County) programs are excluded from this
// breakdown entirely — confirmed with the dashboard owner, 2026-11-02 — so
// there's no entry for either here.
const ENGAGED_IN_SUBREGION_CATEGORY_DIMENSIONS = {
  "East King County": "engaged_in_subregion_east",
  "North King County": "engaged_in_subregion_north",
  "Seattle Metro": "engaged_in_subregion_seattle",
  "Snoqualmie Valley": "engaged_in_subregion_snoqualmie",
  "South King County": "engaged_in_subregion_south",
  "Southeast King County": "engaged_in_subregion_southeast",
};

// Same pattern as PROJECT_ENGAGEMENT_CATEGORY_DIMENSIONS above: household
// type is 3 independent binary dimensions (see pipeline/config.py's
// HOUSEHOLD_TYPE_GROUPS), Included if the person was in that household type
// at any point in the selected period, so someone whose household changed
// between episodes counts in more than one. People with an unknown
// household type aren't in any of them.
const HOUSEHOLD_TYPE_CATEGORY_DIMENSIONS = {
  "Adults and Children": "household_type_adults_children",
  "Adults Only": "household_type_adults_only",
  "Children Only": "household_type_children_only",
};

// Population segments that are themselves defined by household composition
// (pipeline/population.py: Single Adults = "Household without Children",
// Families = "Household with Children and Adults"), so a household type
// breakdown would only restate the segment. The filter is hidden for these,
// and the pipeline doesn't build it for them either (keep in sync with
// pipeline/config.py's SEGMENT_SKIPPED_DIMENSIONS).
const HOUSEHOLD_TYPE_HIDDEN_SEGMENTS = new Set(["single_adults", "family"]);

// Household types a segment can't contain. Seniors (55+) and veterans are
// adults, so they can never be in a children-only household. A segment
// missing here offers every household type. The pipeline skips these too
// (pipeline/config.py's SEGMENT_SKIPPED_DIMENSIONS).
const RESTRICTED_HOUSEHOLD_TYPES = {
  seniors: new Set(["Children Only"]),
  veterans: new Set(["Children Only"]),
};

// The Demographic/Characteristic options offered for a population segment.
function demographicTypesFor(populationSegment) {
  if (!HOUSEHOLD_TYPE_HIDDEN_SEGMENTS.has(populationSegment)) return DEMOGRAPHIC_TYPES;
  return DEMOGRAPHIC_TYPES.filter((opt) => opt.value !== "household_type");
}

// "We don't know" buckets. The export no longer publishes them at all
// (pipeline/config.py's UNPUBLISHED_CATEGORIES); this filter is just a guard
// in case an older data file still has them.
// Covers GenderIdentity/GenderAlignment's "Unknown" (see demographics.py),
// age_category's "Undefined" (EpisodeAgeTier/AgeTierAtEnrollment rows with
// no usable birth date — see build_flow.py), and last_known_subregion's own
// "Unknown" (no mappable King County subregion — see config.py's
// last_known_subregion comment).
const HIDDEN_CATEGORIES = new Set(["Unknown", "Undefined"]);

// Age tiers read youngest-to-oldest, not alphabetically — a plain .sort()
// would put "0 to 11"/"12 to 17" before "18 to 24" (fine) but "65 or Above"
// right after "55 to 64" only by luck of the leading digit, not by design.
// Any category not in this list (there shouldn't be any once
// HIDDEN_CATEGORIES is filtered out) is dropped rather than silently
// inserted in an arbitrary spot.
const AGE_CATEGORY_ORDER = ["0 to 11", "12 to 17", "18 to 24", "25 to 34", "35 to 44", "45 to 54", "55 to 64", "65 or Above"];

// The age tiers worth offering for the YYA population segment (see
// pipeline/population.py's YYA branches: "18 to 24" outright, plus minors
// who are their household's head of household, i.e. "0 to 11"/"12 to 17").
// "0 to 11" is in-scope there but always nets to zero in practice (no HoH
// that young), so it's left out here rather than offering a tier that can
// never show a count. Scopes age_category's own options for YYA to just
// these two instead of hiding the filter outright — the full tier list
// would otherwise show tiers (25-34 and up) that can never have a nonzero
// count for YYA either.
const YYA_AGE_CATEGORIES = new Set(["12 to 17", "18 to 24"]);

// The age tiers worth offering for the Seniors population segment (see
// pipeline/population.py's Senior branches: a straight age-tier membership
// check, unlike YYA, since Seniors isn't scoped to heads of household and
// nobody "ages out" of being a senior).
const SENIORS_AGE_CATEGORIES = new Set(["55 to 64", "65 or Above"]);

// Single adults are adult-only households, so the child tiers ("0 to 11",
// "12 to 17") aren't offered. They're zero in practice apart from the odd
// suppressed handful from record mismatches, which stay in the segment's
// overall totals.
const SINGLE_ADULTS_AGE_CATEGORIES = new Set(AGE_CATEGORY_ORDER.filter((c) => c !== "0 to 11" && c !== "12 to 17"));

// Looked up by populationSegment in demographicCategories below — a
// segment missing here (e.g. "all_population") offers every age tier.
const RESTRICTED_AGE_CATEGORIES = {
  yya: YYA_AGE_CATEGORIES,
  seniors: SENIORS_AGE_CATEGORIES,
  single_adults: SINGLE_ADULTS_AGE_CATEGORIES,
};

// last_known_city filter temporarily disabled — see FilterBar.jsx's
// DEMOGRAPHIC_TYPES and demographicCategories below.
// The 10 King County cities worth offering for last_known_city, ranked by
// population (highest first — see pipeline/config.py's
// TOP_10_KING_COUNTY_CITIES, which this list mirrors) rather than
// alphabetically, same ordering rationale as AGE_CATEGORY_ORDER above.
// "Other" (export.py's catch-all for every city outside this list, plus
// anyone with no known city) is deliberately left off, which is what
// keeps it out of the dropdown — see HIDDEN_CATEGORIES' own comment.
// const LAST_KNOWN_CITY_ORDER = ["Seattle", "Bellevue", "Kent", "Renton", "Federal Way", "Kirkland", "Redmond", "Auburn", "Sammamish", "Shoreline"];

function resolveDemographicScope(demographicType, demographicCategory) {
  if (demographicType === "race_ethnicity") {
    return { dimension: RACE_ETHNICITY_CATEGORY_DIMENSIONS[demographicCategory], category: "Included" };
  }
  if (demographicType === "unsheltered_in_period") {
    return { dimension: demographicType, category: UNSHELTERED_CATEGORY_LABELS[demographicCategory] };
  }
  if (demographicType === "project_type_engagement") {
    return { dimension: PROJECT_ENGAGEMENT_CATEGORY_DIMENSIONS[demographicCategory], category: "Included" };
  }
  if (demographicType === "engaged_in_subregion") {
    return { dimension: ENGAGED_IN_SUBREGION_CATEGORY_DIMENSIONS[demographicCategory], category: "Included" };
  }
  if (demographicType === "household_type") {
    return { dimension: HOUSEHOLD_TYPE_CATEGORY_DIMENSIONS[demographicCategory], category: "Included" };
  }
  return { dimension: demographicType, category: demographicCategory };
}

export default function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  // ?population=<segment value> (e.g. ?population=yya) sets the starting
  // population filter, so a page can embed the dashboard pre-filtered.
  // Readers can still change it. Unknown values fall back to all_population.
  const [populationSegment, setPopulationSegment] = useState(() => {
    const requested = new URLSearchParams(window.location.search).get("population");
    return POPULATION_SEGMENTS.some((s) => s.value === requested) ? requested : "all_population";
  });
  const [selectedYear, setSelectedYear] = useState(null);
  const [selectedDemographicType, setSelectedDemographicType] = useState("overall");
  const [selectedDemographicCategory, setSelectedDemographicCategory] = useState("Overall");
  // The end of OutflowSection's own quarter/month drill-down, bubbled up via
  // its onPeriodEndMonthChange (see that component's own comment) — null in
  // its Full Year view. LengthSection's "by last housing status" small
  // multiples use this to end their trailing window at the same point
  // Outflow's own KPI cards/run chart already do, instead of always running
  // to the selected Year's end.
  const [periodEndMonth, setPeriodEndMonth] = useState(null);
  // The exact month/quarter OutflowSection's own pills have drilled into
  // (both null in its Full Year view) — see its onSelectedPeriodChange
  // comment. LengthSection's headline KPI card uses this to re-scope to the
  // same period every other KPI card on the page already does, instead of
  // always showing the selected Year's pooled number.
  const [selectedPeriod, setSelectedPeriod] = useState({ quarter: null, month: null });

  useEffect(() => {
    loadDashboardData().then(setData).catch(setError);
  }, []);

  // Derived from dashboard_flow_yearly — capacity/length/return-cohort data
  // all share the same export window (see get_export_window in the
  // pipeline), so this year list applies across every section that uses
  // one. Deliberately not dashboard_flow_monthly: that export is too large
  // to publish on every deploy target (see loadData.js), and yearly covers
  // the exact same year range since it's aggregated from it.
  const years = useMemo(() => {
    if (!data) return [];
    return [...new Set(filterRows(data.flowYearly, { populationSegment, dimension: "overall", category: "Overall" }).map((r) => r.year))].sort(
      (a, b) => b - a
    );
  }, [data, populationSegment]);
  // Falls back to the most recent available year whenever the current
  // selection isn't valid (first load, or a population switch whose data
  // spans a different range of years).
  const year = years.includes(selectedYear) ? selectedYear : years[0] ?? null;

  // dashboard_flow_monthly is pre-split one file per year (~35-45MB each —
  // see loadData.js's loadMonthlyFlowForYear), so only the currently
  // selected year's rows are ever fetched, and each year fetched once is
  // kept here rather than re-fetched on every switch back to it. A year
  // not yet in the cache resolves to OutflowSection's flowMonthlyRows as
  // [] (see MonthPills, which renders an empty pill row rather than
  // crashing) while its fetch is in flight, not undefined/broken.
  const [monthlyFlowByYear, setMonthlyFlowByYear] = useState({});
  useEffect(() => {
    if (year == null || monthlyFlowByYear[year]) return;
    let cancelled = false;
    loadMonthlyFlowForYear(year).then((rows) => {
      if (!cancelled) setMonthlyFlowByYear((prev) => ({ ...prev, [year]: rows }));
    });
    return () => {
      cancelled = true;
    };
  }, [year, monthlyFlowByYear]);
  const monthlyFlowLoading = year != null && !monthlyFlowByYear[year];

  // dashboard_flow_quarterly is pre-split one file per dimension (~1-15MB
  // each, not one ~110MB blob covering every dimension's full history at
  // once — see pipeline/export.py's _write_quarterly_flow_split), so only
  // the dimension(s) actually in view this render are ever fetched. Same
  // cache-after-first-fetch shape as monthlyFlowByYear above, just keyed by
  // dimension instead of year, and fetching a small set of needed keys at
  // once instead of one — see the effect below, placed after filterDimension
  // is resolved, and loadData.js's loadQuarterlyFlowForDimension.
  const [quarterlyFlowByDimension, setQuarterlyFlowByDimension] = useState({});

  // Falls back to "overall" when the selected type isn't offered for this
  // population (e.g. household_type after switching to Single Adults).
  const demographicTypeOptions = useMemo(() => demographicTypesFor(populationSegment), [populationSegment]);
  const demographicType = demographicTypeOptions.some((opt) => opt.value === selectedDemographicType)
    ? selectedDemographicType
    : "overall";

  // Every category dashboard_flow_quarterly carries for the selected
  // demographic type — data-derived, not hardcoded, so it always matches
  // what the export actually contains (see distinctValues/filterRows,
  // loadData.js). "overall" only ever has "Overall". "race_ethnicity" is
  // the one exception: its 8 visible categories are fixed labels (see
  // RACE_ETHNICITY_CATEGORY_DIMENSIONS above), not derived from any single
  // dimension's own distinct category values, since there is no single
  // "race_ethnicity" dimension in the data anymore.
  const demographicCategories = useMemo(() => {
    if (!data || demographicType === "overall") return ["Overall"];
    if (demographicType === "race_ethnicity") return Object.keys(RACE_ETHNICITY_CATEGORY_DIMENSIONS);
    // Same reasoning as race_ethnicity above: fixed display labels, not
    // derived from the dimension's own raw Included/Not Included values.
    if (demographicType === "unsheltered_in_period") return Object.keys(UNSHELTERED_CATEGORY_LABELS);
    if (demographicType === "project_type_engagement") return Object.keys(PROJECT_ENGAGEMENT_CATEGORY_DIMENSIONS);
    if (demographicType === "engaged_in_subregion") return Object.keys(ENGAGED_IN_SUBREGION_CATEGORY_DIMENSIONS);
    if (demographicType === "household_type") {
      // Minus the household types this segment can't contain (see
      // RESTRICTED_HOUSEHOLD_TYPES).
      const excluded = RESTRICTED_HOUSEHOLD_TYPES[populationSegment];
      return Object.keys(HOUSEHOLD_TYPE_CATEGORY_DIMENSIONS).filter((category) => !excluded?.has(category));
    }
    const categories = distinctValues(
      filterRows(quarterlyFlowByDimension[demographicType] ?? [], { dimension: demographicType }),
      "category"
    ).filter((category) => !HIDDEN_CATEGORIES.has(category));
    if (demographicType === "age_category") {
      // The export carries every age tier for every population segment
      // (categories are derived once, globally, in the pipeline — see
      // config.py's age_category comment), so for YYA/Seniors this list is
      // narrowed to the tiers that segment can actually contain instead
      // of showing tiers that would always be zero.
      const restriction = RESTRICTED_AGE_CATEGORIES[populationSegment];
      const order = restriction ? AGE_CATEGORY_ORDER.filter((c) => restriction.has(c)) : AGE_CATEGORY_ORDER;
      return order.filter((category) => categories.includes(category));
    }
    // last_known_city filter temporarily disabled:
    // if (demographicType === "last_known_city") {
    //   // Same "filter by a fixed ordered list" shape as age_category above,
    //   // but there's no per-segment restriction to look up — just the one
    //   // fixed, population-ranked list every segment offers in full.
    //   return LAST_KNOWN_CITY_ORDER.filter((category) => categories.includes(category));
    // }
    return categories.sort();
    // quarterlyFlowByDimension is read above (for the data-derived category
    // branch) but intentionally omitted here: that lazy-loaded dimension
    // data arrives after this memo's first run for a freshly-selected
    // demographicType, and without it as a dep, React keeps serving the
    // stale (empty) category list from before the fetch resolved — visible
    // as a blank Category dropdown and every Year stuck "(partial year)"
    // until something else (e.g. populationSegment) forces a recompute.
  }, [data, demographicType, populationSegment, quarterlyFlowByDimension]);
  // Same fallback pattern as `year` above — lands on the first available
  // category whenever the current selection isn't valid for the freshly
  // chosen demographic type.
  const demographicCategory = demographicCategories.includes(selectedDemographicCategory)
    ? selectedDemographicCategory
    : demographicCategories[0] ?? "Overall";
  // The real (dimension, category) pair the data is filtered by — distinct
  // from demographicType/demographicCategory above, which are what the
  // dropdowns show and what the blurb text displays (see
  // resolveDemographicScope's own comment).
  const { dimension: filterDimension, category: filterCategory } = resolveDemographicScope(demographicType, demographicCategory);
  // "overall" is every reader's default selection, fetched unconditionally
  // alongside demographicType's own dimension (covers this dropdown's
  // category list for the 4 demographic types whose categories are
  // data-derived — see demographicCategories above) and filterDimension
  // (covers OutflowSection's chart rows — see its own flowQuarterlyRows
  // prop below). The three are often the same string (e.g. age_category),
  // in which case this fetches it once, not three times — see the `prev[d]`
  // check below, same guard shape as monthlyFlowByYear's own effect.
  const neededQuarterlyDimensions = [...new Set(["overall", demographicType, filterDimension])];
  useEffect(() => {
    const missing = neededQuarterlyDimensions.filter((dim) => !quarterlyFlowByDimension[dim]);
    if (missing.length === 0) return;
    let cancelled = false;
    Promise.all(missing.map((dim) => loadQuarterlyFlowForDimension(dim).then((rows) => [dim, rows]))).then((pairs) => {
      if (cancelled) return;
      setQuarterlyFlowByDimension((prev) => {
        const next = { ...prev };
        for (const [dim, rows] of pairs) next[dim] = rows;
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [neededQuarterlyDimensions.join(","), quarterlyFlowByDimension]);
  // Capacity has no per-person dimension to filter by at all (see
  // CapacitySection.jsx/pipeline/config.py's SUBREGION_DISPLAY_LABELS own
  // comment), but both subregion-flavored filters pick a real subregion
  // name as their demographicCategory already ("Seattle Metro", etc. — see
  // ENGAGED_IN_SUBREGION_CATEGORY_DIMENSIONS/the data's own
  // last_known_subregion categories, which share that exact spelling), so
  // that name is passed straight through rather than via filterDimension/
  // filterCategory, whose meaning differs per demographicType (e.g.
  // engaged_in_subregion's own filterCategory is always "Included", not the
  // subregion name). null for every other demographicType, including
  // "overall" — CapacitySection falls back to its unscoped "Overall" rows.
  const capacitySubregion =
    demographicType === "last_known_subregion" || demographicType === "engaged_in_subregion" ? demographicCategory : null;

  if (error) return <div className="hero">Couldn't load dashboard data: {error.message}</div>;
  if (!data) return <div className="hero">Loading…</div>;

  return (
    <div>
      <header className="hero">
        <h1>King County's Homelessness System Flow</h1>
      </header>
      <section className="section intro-section">
        <p>
          Data is one of our most powerful tools for ending homelessness. This dashboard follows how people move
          into, through, and out of King County's homelessness response system: who enters, who's active, who
          exits and to where, how much shelter and housing capacity exists to meet the need, and how long people
          experience homelessness.
        </p>
        <p>
          On this page, you'll see, for a selected time frame, how many people are moving from intake to services to
          exit, and how long that process takes. To see how the different parts of the system work together, you'll
          also find shelter and housing program capacity and utilization rates here, framed the same system-flow
          way. Together, this gives an integrated view of both people's experience and the system's capacity to meet
          it.
        </p>
      </section>
      <OutflowSection
        flowYearlyRows={data.flowYearly}
        flowYtdPriorRows={data.flowYtdPrior}
        flowQuarterlyRows={quarterlyFlowByDimension[filterDimension] ?? []}
        flowQuarterlyLoading={!quarterlyFlowByDimension[filterDimension]}
        flowMonthlyRows={monthlyFlowByYear[year] ?? []}
        flowMonthlyLoading={monthlyFlowLoading}
        populationSegment={populationSegment}
        onPopulationChange={setPopulationSegment}
        years={years}
        year={year}
        onYearChange={setSelectedYear}
        demographicType={demographicType}
        onDemographicTypeChange={setSelectedDemographicType}
        demographicTypeOptions={demographicTypeOptions}
        demographicCategory={demographicCategory}
        onDemographicCategoryChange={setSelectedDemographicCategory}
        demographicCategoryOptions={demographicCategories}
        filterDimension={filterDimension}
        filterCategory={filterCategory}
        onPeriodEndMonthChange={setPeriodEndMonth}
        onSelectedPeriodChange={setSelectedPeriod}
      />
      <LengthSection
        lengthRows={data.length}
        lengthByExitRows={data.lengthByExit}
        lengthHeadlineRows={data.lengthHeadline}
        lengthHeadlineYtdPriorRows={data.lengthHeadlineYtdPrior}
        lengthDistributionRows={data.lengthDistribution}
        lengthHeadlineMonthlyRows={data.lengthHeadlineMonthly}
        lengthHeadlineQuarterlyRows={data.lengthHeadlineQuarterly}
        lengthHeadlineByExitRows={data.lengthHeadlineByExit}
        lengthHeadlineByExitQuarterlyRows={data.lengthHeadlineByExitQuarterly}
        lengthHeadlineByExitYtdPriorRows={data.lengthHeadlineByExitYtdPrior}
        returnCohortRows={data.returnCohorts}
        populationSegment={populationSegment}
        demographicType={demographicType}
        demographicCategory={demographicCategory}
        filterDimension={filterDimension}
        filterCategory={filterCategory}
        year={year}
        periodEndMonth={periodEndMonth}
        selectedQuarter={selectedPeriod.quarter}
        selectedMonth={selectedPeriod.month}
      />
      <CapacitySection
        capacityRows={data.capacity}
        capacityYearlyRows={data.capacityYearly}
        year={year}
        populationSegment={populationSegment}
        demographicType={demographicType}
        demographicCategory={demographicCategory}
        capacitySubregion={capacitySubregion}
      />
      <footer className="data-footnote">
        <p>
          <strong>*</strong> and <strong>**</strong> mark numbers withheld to protect individual privacy, not a
          value of zero. <strong>*</strong> means the true count is too small (fewer than 11 people) to show
          without risking identifying someone. <strong>**</strong> means the value that would normally be shown
          here is 11 people or more, but showing it would make a nearby suppressed number (fewer than 11 people)
          calculable, so it's hidden too.
        </p>
      </footer>
    </div>
  );
}
