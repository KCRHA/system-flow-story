import { useEffect, useRef } from "react";
import * as d3 from "d3";
import { clearTooltip, createTooltip } from "../../lib/tooltip.js";

// Five slices summed from the 3-month distribution buckets
// (dashboard_length_distribution_yearly's `bucket`). Colors are the
// every other step of the brand teal ramp, lightest to darkest, darker for longer.
export const DONUT_SLICES = [
  { key: "0to6", label: "Less than 6 months", buckets: ["0-3", "3-6"], color: "#c2e7e2" },
  { key: "6to12", label: "6 to 12 months", buckets: ["6-9", "9-12"], color: "#8ccec6" },
  { key: "12to18", label: "12 to 18 months", buckets: ["12-15", "15-18"], color: "#5eb6ab" },
  { key: "18to24", label: "18 to 24 months", buckets: ["18-21", "21-24"], color: "#399d91" },
  { key: "over24", label: "2 years or more", buckets: ["24+"], color: "#1b8477" },
];
const HIDDEN_COLOR = "var(--gray-light)";
const THRESHOLD = 11;
const SUPPRESSION_THRESHOLD_NOTE = "Shown together so a small number can't be calculated";

// "a", "a and b", "a, b and c"
const joinLabels = (labels) =>
  labels.length <= 2 ? labels.join(" and ") : `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;

/** Each slice's count from one panel's bucket rows. A slice whose buckets
 * are all visible is their sum. If exactly one slice has hidden buckets,
 * it's the panel total minus the other slices (the same sum a reader can
 * already work out from the bars). If two or more do, they can only be
 * shown together, as one grey "not shown" slice. A worked-out slice under
 * the suppression threshold is folded into that grey slice too, so no
 * small number is ever printed. */
export function donutSlices(rows) {
  const total = rows.find((r) => r.total != null)?.total ?? null;
  if (!total) return null;
  const byBucket = new Map(rows.map((r) => [r.bucket, r]));
  const isVisible = (b) => {
    const r = byBucket.get(b);
    return r != null && r.suppression_marker == null && r.count != null;
  };
  const slices = DONUT_SLICES.map((s) => ({
    ...s,
    known: s.buckets.every(isVisible),
    count: s.buckets.every(isVisible) ? d3.sum(s.buckets, (b) => byBucket.get(b).count) : null,
  }));
  const unknown = slices.filter((s) => !s.known);
  if (unknown.length === 1) {
    const rest = total - d3.sum(slices.filter((s) => s.known), (s) => s.count);
    if (rest === 0 || rest >= THRESHOLD) {
      unknown[0].count = rest;
      unknown[0].known = true;
    }
  }
  const shown = slices.filter((s) => s.known);
  const hiddenCount = total - d3.sum(shown, (s) => s.count);
  const out = shown.map((s) => ({ ...s, share: s.count / total }));
  if (shown.length < slices.length) {
    out.push({
      key: "hidden",
      label: joinLabels(slices.filter((s) => !s.known).map((s) => s.label)),
      hidden: true,
      count: hiddenCount,
      share: hiddenCount / total,
      color: HIDDEN_COLOR,
    });
  }
  return { total, slices: out };
}

/** Donut of one panel's people in five length groups: percentage labels
 * on the chart, people and percentage in the tooltip, panel total in the
 * middle. */
export default function LengthDonutChart({ rows, width = 380, height = 190, showTotal = true }) {
  const svgRef = useRef(null);

  useEffect(() => {
    const svg = d3.select(svgRef.current);
    const container = svgRef.current.parentElement;
    svg.selectAll("*").remove();
    clearTooltip(container);
    const data = donutSlices(rows ?? []);
    if (!data) return;

    svg.attr("viewBox", `0 0 ${width} ${height}`);
    const radius = Math.min(width, height) / 2 - 24;
    const inner = radius * 0.58;
    const g = svg.append("g").attr("transform", `translate(${width / 2},${height / 2})`);
    const tooltip = createTooltip(container);

    const pie = d3
      .pie()
      .sort(null)
      .value((d) => d.count);
    const arcs = pie(data.slices.filter((d) => d.count > 0));
    const arc = d3.arc().innerRadius(inner).outerRadius(radius).padAngle(0.01);
    const labelArc = d3
      .arc()
      .innerRadius(radius + 14)
      .outerRadius(radius + 14);
    const pct = (v) => `${Math.round(v * 100)}%`;

    g.selectAll("path.slice")
      .data(arcs)
      .join("path")
      .attr("class", "slice")
      .attr("d", arc)
      .attr("fill", (a) => a.data.color)
      .attr("stroke", "var(--bg, #fff)")
      .attr("stroke-width", 1)
      .on("mouseenter", (event, a) => {
        const d = a.data;
        const body = d.hidden
          ? d.count < THRESHOLD
            ? `<div>Small number hidden to preserve client privacy</div>`
            : `<div>${d.count.toLocaleString()} people (${pct(d.share)}) in total</div><div>${SUPPRESSION_THRESHOLD_NOTE}</div>`
          : `<div>${d.count.toLocaleString()} ${d.count === 1 ? "person" : "people"} (${pct(d.share)})</div>`;
        tooltip.show(`<div style="font-weight:600">${d.label}</div>${body}`, event);
      })
      .on("mousemove", (event) => tooltip.move(event))
      .on("mouseleave", () => tooltip.hide());

    // Percentage labels sit just outside their wedge. Where neighbours
    // would overlap, each side's labels are pushed apart vertically, and a
    // moved label gets a dotted leader back to its wedge.
    const LABEL_GAP = 14;
    const labelR = radius + 14;
    const yMin = -height / 2 + 8;
    const yMaxBound = height / 2 - 8;
    const labels = arcs
      .filter((a) => !(a.data.hidden && a.data.count < THRESHOLD))
      .map((a) => {
        const [x0, y0] = labelArc.centroid(a);
        const side = (a.startAngle + a.endAngle) / 2 > Math.PI ? -1 : 1;
        return { a, side, x0, y0, y: y0 };
      });
    for (const side of [-1, 1]) {
      const group = labels.filter((l) => l.side === side).sort((p, q) => p.y0 - q.y0);
      for (let i = 0; i < group.length; i++) {
        const floor = i === 0 ? yMin : group[i - 1].y + LABEL_GAP;
        group[i].y = Math.max(group[i].y0, floor);
      }
      for (let i = group.length - 1; i >= 0; i--) {
        const ceiling = i === group.length - 1 ? yMaxBound : group[i + 1].y - LABEL_GAP;
        group[i].y = Math.min(group[i].y, ceiling);
      }
    }
    labels.forEach((l) => {
      l.moved = Math.abs(l.y - l.y0) > 1;
      // A moved label slides along the label circle to its new height (or
      // just beside the ring past the top/bottom) so it stays clear of it.
      l.x = l.moved ? l.side * Math.max(Math.sqrt(Math.max(labelR * labelR - l.y * l.y, 0)), 10) : l.x0;
    });

    const edgeArc = d3
      .arc()
      .innerRadius(radius + 2)
      .outerRadius(radius + 2);
    g.selectAll("line.slice-leader")
      .data(labels.filter((l) => l.moved))
      .join("line")
      .attr("class", "slice-leader")
      .attr("x1", (l) => edgeArc.centroid(l.a)[0])
      .attr("y1", (l) => edgeArc.centroid(l.a)[1])
      .attr("x2", (l) => l.x - l.side * 3)
      .attr("y2", (l) => l.y)
      .attr("stroke", "var(--gray-mid)")
      .attr("stroke-width", 1)
      .attr("stroke-dasharray", "2,2");

    g.selectAll("text.slice-label")
      .data(labels)
      .join("text")
      .attr("class", "slice-label")
      .attr("x", (l) => l.x)
      .attr("y", (l) => l.y)
      .attr("text-anchor", (l) => (l.side < 0 ? "end" : "start"))
      .attr("dominant-baseline", "middle")
      .attr("font-size", 12)
      .attr("font-weight", 600)
      .attr("fill", "var(--text-navy)")
      .text((l) => pct(l.a.data.share));

    // The length section leaves the centre empty (showTotal false).
    if (!showTotal) return;
    g.append("text")
      .attr("text-anchor", "middle")
      .attr("dy", "-0.1em")
      .attr("font-size", 16)
      .attr("font-weight", 700)
      .attr("fill", "var(--text-navy)")
      .text(data.total.toLocaleString());
    g.append("text")
      .attr("text-anchor", "middle")
      .attr("dy", "1.2em")
      .attr("font-size", 11)
      .attr("fill", "var(--text-gray)")
      .text("people");
  }, [rows, width, height, showTotal]);

  return <svg ref={svgRef} style={{ width: "100%", height: "auto" }} />;
}
