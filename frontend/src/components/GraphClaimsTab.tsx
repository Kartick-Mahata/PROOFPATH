import { useState } from "react";
import type { EvidenceClaim, EvidenceGraphResponse, GraphNode } from "../types/api";
import { computeGraphLayout, truncateLabel } from "../utils/graphLayout";

interface GraphClaimsTabProps {
  graph: EvidenceGraphResponse | null;
  claims: EvidenceClaim[];
}

const NODE_COLORS: Record<GraphNode["node_type"], { fill: string; stroke: string }> = {
  case: { fill: "#172554", stroke: "#38bdf8" },
  requirement: { fill: "#1e1b4b", stroke: "#a78bfa" },
  evidence: { fill: "#064e3b", stroke: "#10b981" },
  claim: { fill: "#1e293b", stroke: "#94a3b8" },
};

const EDGE_STROKES: Record<string, { color: string; dash?: string; width: number }> = {
  HAS_REQUIREMENT: { color: "#475569", width: 1.5 },
  HAS_EVIDENCE: { color: "#475569", width: 1.5 },
  SATISFIES: { color: "#10b981", width: 2.2 },
  EXTRACTED_CLAIM: { color: "#38bdf8", width: 1.8 },
  CONTRADICTS: { color: "#ef4444", dash: "6 4", width: 2.6 },
};

export function GraphClaimsTab({ graph, claims }: GraphClaimsTabProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const layout = graph ? computeGraphLayout(graph) : null;
  const selectedNode =
    graph?.nodes.find((node) => node.id === selectedNodeId) ?? graph?.nodes[0] ?? null;

  return (
    <div className="stack">
      <section className="card">
        <div className="row-between" style={{ marginBottom: "0.75rem" }}>
          <h3 className="card-title" style={{ margin: 0 }}>
            Evidence Dependency Graph (NetworkX EDG)
          </h3>
          <div className="row-actions">
            <span className="pill">Nodes: {graph?.metrics.total_nodes ?? 0}</span>
            <span className="pill">Edges: {graph?.metrics.total_edges ?? 0}</span>
            <span className="pill pill-danger">
              Contradictions: {graph?.metrics.open_contradiction_count ?? 0}
            </span>
          </div>
        </div>

        <p className="muted" style={{ marginTop: 0 }}>
          Click any node to inspect provenance attributes. Red dashed arcs mark{" "}
          <span className="mono">CONTRADICTS</span> edges between conflicting claims.
        </p>

        {!graph || !layout || layout.nodes.length === 0 ? (
          <p className="muted">No graph data loaded for this case.</p>
        ) : (
          <div className="graph-wrapper">
            <svg
              role="img"
              aria-label="Evidence Dependency Graph"
              viewBox={`0 0 ${layout.width} ${layout.height}`}
              style={{ width: "100%", minWidth: "740px", height: "auto", display: "block" }}
            >
              <g aria-label="Graph column headers">
                <text x="32" y="24" fill="#94a3b8" fontSize="12" fontWeight="700">
                  CASE
                </text>
                <text x="245" y="24" fill="#94a3b8" fontSize="12" fontWeight="700">
                  REQUIREMENTS
                </text>
                <text x="485" y="24" fill="#94a3b8" fontSize="12" fontWeight="700">
                  EVIDENCE
                </text>
                <text x="730" y="24" fill="#94a3b8" fontSize="12" fontWeight="700">
                  CLAIMS
                </text>
              </g>

              <g aria-label="Graph edges">
                {layout.edges.map((edge) => {
                  const style = EDGE_STROKES[edge.relation] ?? EDGE_STROKES.HAS_EVIDENCE;
                  return (
                    <path
                      key={edge.id}
                      data-relation={edge.relation}
                      d={edge.pathD}
                      fill="none"
                      stroke={style.color}
                      strokeWidth={style.width}
                      strokeDasharray={style.dash}
                    />
                  );
                })}
              </g>

              <g aria-label="Graph nodes">
                {layout.nodes.map((item) => {
                  const palette = NODE_COLORS[item.node.node_type];
                  const isSelected = selectedNode?.id === item.node.id;
                  return (
                    <g
                      key={item.node.id}
                      data-node-type={item.node.node_type}
                      transform={`translate(${item.x}, ${item.y})`}
                      style={{ cursor: "pointer" }}
                      onClick={() => setSelectedNodeId(item.node.id)}
                    >
                      <rect
                        width={item.width}
                        height={item.height}
                        rx={8}
                        fill={palette.fill}
                        stroke={isSelected ? "#f8fafc" : palette.stroke}
                        strokeWidth={isSelected ? 2.5 : 1.5}
                      />
                      <text
                        x={10}
                        y={18}
                        fill="#94a3b8"
                        fontSize="10"
                        fontWeight="700"
                      >
                        {item.node.node_type.toUpperCase()}
                      </text>
                      <text x={10} y={36} fill="#f1f5f9" fontSize="12" fontWeight="600">
                        {truncateLabel(item.node.label, 23)}
                      </text>
                    </g>
                  );
                })}
              </g>
            </svg>
          </div>
        )}

        {selectedNode ? (
          <div className="card" style={{ marginTop: "0.9rem", background: "var(--bg-subtle)" }}>
            <div className="row-between">
              <strong>
                Selected {selectedNode.node_type.toUpperCase()}: {selectedNode.label}
              </strong>
              <span className="mono muted">{selectedNode.id}</span>
            </div>
            <pre className="mono" style={{ whiteSpace: "pre-wrap", marginBottom: 0 }}>
              {JSON.stringify(selectedNode.attributes, null, 2)}
            </pre>
          </div>
        ) : null}
      </section>

      <section className="card">
        <h3 className="card-title">Extracted Claims &amp; Source Excerpts ({claims.length})</h3>
        {claims.length === 0 ? (
          <p className="muted">No claims extracted yet. Extract claims in the Evidence tab.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Predicate &amp; Value</th>
                  <th>Confidence</th>
                  <th>Extractor Mode</th>
                  <th>Source Excerpt</th>
                </tr>
              </thead>
              <tbody>
                {claims.map((claim) => (
                  <tr key={claim.id}>
                    <td>
                      <span className="pill">{claim.claim_type}</span>
                    </td>
                    <td>
                      <div className="mono">{claim.predicate}</div>
                      <strong>
                        {claim.value}
                        {claim.unit ? ` ${claim.unit}` : ""}
                      </strong>
                    </td>
                    <td>{Math.round(claim.confidence * 100)}%</td>
                    <td className="mono">{claim.extractor_mode}</td>
                    <td className="muted">{claim.source_excerpt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
