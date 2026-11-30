import { useEffect, useRef } from "react";
import * as d3 from "d3";
import { clearTooltip, createTooltip } from "../../lib/tooltip.js";
import { INSUFFICIENT_POPULATION_MARKER, suppressedMessage } from "../../lib/loadData.js";

const monthFormat = d3.utcFormat("%b %Y");

/** Average (mean) line over months, for the length section's run charts
 * (see LengthV4). `yMax`, when given, fixes the y-domain's upper bound so
 * the average and median charts share one scale. `yAxisLabel`, when given,
 * draws a rotated axis label in the left margin. `isExit` (default true)
 * picks the empty-month tooltip's wording: "No one exited this way" for a
 * real exit (Permanently Housed, Inactive, Aged Out), "No one was active
 * this way" for Still Active. */
export default function LengthChart({ rows, width = 720, height = 380, yMax = null, yAxisLabel = null, isExit = true }) {
  const svgRef = useRef(null);

  useEffect(() => {
    const svg = d3.select(svgRef.current);
    const container = svgRef.current.parentElement;
    svg.selectAll("*").remove();
    clearTooltip(container);
    if (!rows?.length) return;
    const margin = { top: 20, right: 20, bottom: 30, left: 56 };
    const innerW = width - margin.left - margin.right;
    const innerH = height - margin.top - margin.bottom;
    const tickFontSize = 11;
    const yTicks = 3;

    const parsed = rows
      .map((r) => ({ ...r, date: new Date(r.month) }))
      .sort((a, b) => a.date - b.date);

    // scaleUtc/utcFormat, not scaleTime/timeFormat: "YYYY-MM-DD" parses as
    // UTC midnight, but timeFormat renders in the browser's local
    // timezone — for anyone west of UTC (all of the US) that silently
    // shifts every month label back by one (e.g. "2024-03-01" -> "Feb
    // 2024" in Pacific time). Treating dates as UTC throughout sidesteps
    // the conversion entirely.
    const x = d3.scaleUtc().domain(d3.extent(parsed, (d) => d.date)).range([0, innerW]);
    const localMax = d3.max(parsed, (d) => d.mean_days) ?? 0;
    const y = d3
      .scaleLinear()
      .domain([0, yMax ?? (localMax > 0 ? localMax * 1.1 : 1)])
      .range([innerH, 0])
      .nice();

    svg.attr("viewBox", `0 0 ${width} ${height}`);
    const g = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);

    const tooltip = createTooltip(container);

    // One tick per calendar year (e.g. "Jan 2024", "Jan 2025") rather than
    // an arbitrary evenly-spaced count — matches the approved mockup's
    // sparser x-axis and reads more naturally for a ~2-year trailing window
    // than mid-year tick labels would.
    // Grey tick text (not d3's default black) on both axes — less jarring
    // against the rest of the dashboard's muted secondary-text color.
    g.append("g")
      .attr("transform", `translate(0,${innerH})`)
      .call(d3.axisBottom(x).ticks(d3.utcYear.every(1)).tickFormat(d3.utcFormat("%b %Y")))
      .attr("font-size", tickFontSize)
      .call((axisG) => axisG.selectAll("text").attr("fill", "var(--text-gray)"));

    // Full-width gridlines (not just tick marks) at each y-tick, matching
    // HomelessnessTrendChart's own axis convention — the domain line itself
    // is removed since the gridlines already mark the baseline.
    g.append("g")
      .call(d3.axisLeft(y).ticks(yTicks).tickSize(-innerW))
      .attr("font-size", tickFontSize)
      .call((axisG) => axisG.selectAll(".tick line").attr("stroke", "var(--gray-light)").attr("stroke-opacity", 0.7))
      .call((axisG) => axisG.selectAll("text").attr("fill", "var(--text-gray)"))
      .call((axisG) => axisG.select(".domain").remove());

    if (yAxisLabel) {
      svg
        .append("text")
        .attr("transform", `translate(12,${margin.top + innerH / 2}) rotate(-90)`)
        .attr("text-anchor", "middle")
        .attr("font-size", tickFontSize)
        .attr("font-weight", 600)
        .attr("fill", "var(--text-navy)")
        .text(yAxisLabel);
    }

    // `.defined()` on the full `parsed` series (not a pre-filtered
    // suppressed-free subset) so the average line below breaks at a
    // suppressed month instead of silently bridging straight over it —
    // connecting across a suppressed gap would draw a smooth, confident line
    // through months whose real value is unknown (see
    // HomelessnessTrendChart's own line generator for the same convention).
    //
    // mean_days == null also has to count as "no data" here, same as a
    // suppressed month, even when suppression_marker itself is unset — a
    // true n=0 (nobody in this bucket that month) is never suppressed (see
    // pipeline/suppression.py: "a true zero can't identify a person"), but
    // there's still no average to plot. Without this check, +null
    // coerces to 0 in d3's scale, so this read as a real "everyone exited
    // in 0 days" point — a filled dot sitting on the axis and a tooltip
    // claiming "0 days" for a month
    // that actually had zero people, not zero duration.
    const hasData = (d) => d.mean_days != null;
    const defined = (d) => !d.suppression_marker && hasData(d);

    const suppressed = parsed.filter((d) => d.suppression_marker);
    const noData = parsed.filter((d) => !d.suppression_marker && !hasData(d));
    const visible = parsed.filter((d) => !d.suppression_marker && hasData(d));

    // curveMonotoneX, matching HomelessnessTrendChart's own run chart.
    const line = d3
      .line()
      .defined(defined)
      .curve(d3.curveMonotoneX)
      .x((d) => x(d.date))
      .y((d) => y(d.mean_days));

    g.append("path")
      .datum(parsed)
      .attr("fill", "none")
      .attr("stroke", "var(--chart-2)")
      .attr("stroke-width", 2.5)
      .attr("d", line);

    g.selectAll("text.suppressed-mark")
      .data(suppressed)
      .join("text")
      .attr("class", "suppressed-mark")
      .attr("x", (d) => x(d.date))
      // Not innerH/2 (plain vertical centering, tied to nothing about the
      // data) — y(10) instead, since a suppressed cell here means the
      // underlying population was below 11, i.e. close to zero. Anchoring
      // the mark there reads as "small value," where mid-chart could be
      // mistaken for a real plotted point in that range.
      .attr("y", y(10))
      .attr("text-anchor", "middle")
      .attr("font-size", (d) => (d.suppression_marker === INSUFFICIENT_POPULATION_MARKER ? 10 : 13))
      .attr("fill", "var(--gray-mid)")
      .text((d) => (d.suppression_marker === INSUFFICIENT_POPULATION_MARKER ? "too small" : d.suppression_marker))
      .on("mouseenter", (event, d) => {
        const message = suppressedMessage(d.suppression_marker);
        tooltip.show(`<div style="font-weight:600">${monthFormat(d.date)}</div><div>${message}</div>`, event);
      })
      .on("mousemove", (event) => tooltip.move(event))
      .on("mouseleave", () => tooltip.hide());

    // A true n=0 month (nobody in this bucket at all — never suppressed,
    // see hasData's comment above) gets its own quiet "0" mark right on the
    // axis, rather than either a plotted point (misleadingly implying a
    // real 0-day average) or silence (indistinguishable from the suppressed
    // months next to it, which DO have real, hidden people behind them).
    g.selectAll("text.no-data-mark")
      .data(noData)
      .join("text")
      .attr("class", "no-data-mark")
      .attr("x", (d) => x(d.date))
      .attr("y", innerH - 6)
      .attr("text-anchor", "middle")
      .attr("font-size", tickFontSize)
      .attr("fill", "var(--gray-mid)")
      .text("0")
      .on("mouseenter", (event, d) => {
        tooltip.show(
          `<div style="font-weight:600">${monthFormat(d.date)}</div><div>No one ${isExit ? "exited this way" : "was active this way"} this month</div>`,
          event
        );
      })
      .on("mousemove", (event) => tooltip.move(event))
      .on("mouseleave", () => tooltip.hide());

    g.selectAll("circle.mean-point")
      .data(visible)
      .join("circle")
      .attr("class", "mean-point")
      .attr("cx", (d) => x(d.date))
      .attr("cy", (d) => y(d.mean_days))
      .attr("r", 3)
      .attr("fill", "var(--chart-2)")
      .on("mouseenter", (event, d) => {
        tooltip.show(
          `<div style="font-weight:600">${monthFormat(d.date)}</div>` +
            `<div>Average: ${Math.round(d.mean_days).toLocaleString()} days</div>`,
          event
        );
      })
      .on("mousemove", (event) => tooltip.move(event))
      .on("mouseleave", () => tooltip.hide());

    // Value label on the most recent plotted month only, so the current
    // level reads without hovering. Only when that month is the series'
    // own last month: a label on an older point would read as current.
    // Right-aligned to the point so it never runs past the plot's right
    // edge; above the point unless that would clip the top, then below.
    const last = parsed[parsed.length - 1];
    if (last && defined(last)) {
      const ly = y(last.mean_days);
      const above = ly - 9 >= 8;
      g.append("text")
        .attr("class", "last-point-label")
        .attr("x", x(last.date))
        .attr("y", above ? ly - 9 : ly + 15)
        .attr("text-anchor", "end")
        .attr("font-size", 12)
        .attr("font-weight", 600)
        .attr("fill", "var(--chart-2)")
        .attr("paint-order", "stroke")
        .attr("stroke", "var(--bg, #fff)")
        .attr("stroke-width", 3)
        .attr("stroke-linejoin", "round")
        .text(`${Math.round(last.mean_days).toLocaleString()} days`);
    }
  }, [rows, width, height, yMax, yAxisLabel, isExit]);

  return <svg ref={svgRef} style={{ width: "100%", height: "auto" }} />;
}
