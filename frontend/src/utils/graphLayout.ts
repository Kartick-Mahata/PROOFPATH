import type {
  EvidenceGraphResponse,
  GraphEdgeRelation,
  GraphNode,
  GraphNodeType,
} from "../types/api";

export interface PositionedNode {
  node: GraphNode;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PositionedEdge {
  id: string;
  source: string;
  target: string;
  relation: GraphEdgeRelation;
  pathD: string;
  attributes: Record<string, unknown>;
}

export interface GraphLayout {
  width: number;
  height: number;
  nodes: PositionedNode[];
  edges: PositionedEdge[];
}

const COLUMN_X: Record<GraphNodeType, number> = {
  case: 32,
  requirement: 245,
  evidence: 485,
  claim: 730,
};

const NODE_WIDTH = 178;
const NODE_HEIGHT = 48;
const ROW_GAP = 72;
const TOP_PADDING = 52;
const CANVAS_WIDTH = 960;

export function truncateLabel(label: string, maxLength = 24): string {
  if (label.length <= maxLength) {
    return label;
  }
  return `${label.slice(0, maxLength - 1)}…`;
}

export function computeGraphLayout(graph: EvidenceGraphResponse): GraphLayout {
  const buckets: Record<GraphNodeType, GraphNode[]> = {
    case: [],
    requirement: [],
    evidence: [],
    claim: [],
  };

  for (const node of graph.nodes) {
    buckets[node.node_type].push(node);
  }

  for (const typeKey of Object.keys(buckets) as GraphNodeType[]) {
    buckets[typeKey].sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
  }

  const maxRows = Math.max(
    1,
    buckets.case.length,
    buckets.requirement.length,
    buckets.evidence.length,
    buckets.claim.length,
  );
  const canvasHeight = Math.max(300, TOP_PADDING * 2 + maxRows * ROW_GAP);

  const positionedNodes: PositionedNode[] = [];
  const nodeMap = new Map<string, PositionedNode>();

  for (const nodeType of ["case", "requirement", "evidence", "claim"] as const) {
    const columnNodes = buckets[nodeType];
    const totalColHeight = columnNodes.length * ROW_GAP;
    const startY = Math.max(TOP_PADDING, (canvasHeight - totalColHeight) / 2 + 12);

    columnNodes.forEach((node, index) => {
      const positioned: PositionedNode = {
        node,
        x: COLUMN_X[nodeType],
        y: Math.round(startY + index * ROW_GAP),
        width: NODE_WIDTH,
        height: NODE_HEIGHT,
      };
      positionedNodes.push(positioned);
      nodeMap.set(node.id, positioned);
    });
  }

  const positionedEdges: PositionedEdge[] = [];
  graph.edges.forEach((edge, index) => {
    const src = nodeMap.get(edge.source);
    const dst = nodeMap.get(edge.target);
    if (!src || !dst) {
      return;
    }

    let pathD: string;
    if (edge.relation === "CONTRADICTS" && src.x === dst.x) {
      const xStart = src.x + src.width;
      const yStart = src.y + src.height / 2;
      const xEnd = dst.x + dst.width;
      const yEnd = dst.y + dst.height / 2;
      const arcOffset = Math.min(82, 34 + Math.abs(yEnd - yStart) * 0.22);
      const ctrlX = Math.max(xStart, xEnd) + arcOffset;
      pathD = `M ${xStart} ${yStart} C ${ctrlX} ${yStart}, ${ctrlX} ${yEnd}, ${xEnd} ${yEnd}`;
    } else {
      const xStart = src.x + src.width;
      const yStart = src.y + src.height / 2;
      const xEnd = dst.x;
      const yEnd = dst.y + dst.height / 2;
      const midX = Math.round((xStart + xEnd) / 2);
      pathD = `M ${xStart} ${yStart} C ${midX} ${yStart}, ${midX} ${yEnd}, ${xEnd} ${yEnd}`;
    }

    positionedEdges.push({
      id: `${edge.source}->${edge.target}:${edge.relation}:${index}`,
      source: edge.source,
      target: edge.target,
      relation: edge.relation,
      pathD,
      attributes: edge.attributes,
    });
  });

  return {
    width: CANVAS_WIDTH,
    height: canvasHeight,
    nodes: positionedNodes,
    edges: positionedEdges,
  };
}
