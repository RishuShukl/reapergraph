"use client";

import { useMemo } from "react";
import {
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import {
  Camera,
  CheckSquare,
  CloudOff,
  Cpu,
  Database,
  Globe,
  HardDrive,
  Lock,
  Network,
  ScrollText,
  Shield,
  Square,
} from "lucide-react";
import type { AwsResource, LineageCluster, ResourceType } from "@/types/reaper";

interface LineageGraphProps {
  clusters: LineageCluster[];
  resources: AwsResource[];
  selectedIds: Set<string>;
  focusedResourceId: string | null;
  onToggleSelect: (id: string) => void;
  onSelectCluster: (clusterId: string) => void;
  onFocusResource: (id: string) => void;
}

type ClusterNodeData = {
  cluster: LineageCluster;
  onSelectCluster: (clusterId: string) => void;
};

type ResourceNodeData = {
  resource: AwsResource;
  isSelected: boolean;
  isFocused: boolean;
  onToggleSelect: (id: string) => void;
  onFocusResource: (id: string) => void;
};

function TypeIcon({ type }: { type: ResourceType }) {
  switch (type) {
    case "EBS_VOLUME":
      return <HardDrive className="h-3.5 w-3.5 text-amber-400" />;
    case "EIP":
      return <Globe className="h-3.5 w-3.5 text-sky-400" />;
    case "NAT_GATEWAY":
      return <Network className="h-3.5 w-3.5 text-rose-400" />;
    case "ENI":
      return <Cpu className="h-3.5 w-3.5 text-purple-400" />;
    case "SECURITY_GROUP":
      return <Shield className="h-3.5 w-3.5 text-indigo-400" />;
    case "LOG_GROUP":
      return <ScrollText className="h-3.5 w-3.5 text-teal-400" />;
  }
}

function ClusterParentNode({ data }: NodeProps<Node<ClusterNodeData>>) {
  const { cluster, onSelectCluster } = data;
  const isDeleted = cluster.parentStatus === "DELETED";

  return (
    <div
      className={`w-64 rounded-xl border p-3 shadow-xl transition ${
        isDeleted
          ? "border-rose-500/40 bg-slate-900/95 shadow-rose-950/30"
          : "border-emerald-500/40 bg-slate-900/95 shadow-emerald-950/30"
      }`}
    >
      <Handle type="source" position={Position.Bottom} className="!bg-slate-400" />
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <div
            className={`rounded-lg p-1.5 ${
              isDeleted ? "bg-rose-500/15 text-rose-400" : "bg-emerald-500/15 text-emerald-400"
            }`}
          >
            {isDeleted ? <CloudOff className="h-4 w-4" /> : <Database className="h-4 w-4" />}
          </div>
          <div className="min-w-0">
            <div className="truncate text-xs font-bold text-slate-100">{cluster.parentName}</div>
            <div className="text-[10px] text-slate-400">
              {cluster.parentType} · {cluster.region}
            </div>
          </div>
        </div>
        <span
          className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
            isDeleted
              ? "bg-rose-500/20 text-rose-300"
              : "bg-emerald-500/20 text-emerald-300"
          }`}
        >
          {cluster.parentStatus}
        </span>
      </div>

      <div className="mt-2 flex items-center justify-between border-t border-slate-800 pt-2 text-[11px]">
        <span className="text-slate-400">
          {cluster.correlationMethod === "HYBRID"
            ? "Tag + CloudTrail"
            : cluster.correlationMethod === "SYSTEM_TAG"
              ? "System Tag"
              : "CloudTrail Window"}
        </span>
        {isDeleted ? (
          <span className="font-mono font-semibold text-rose-300">
            ${cluster.totalMonthlyWasteUsd.toFixed(2)}/mo
          </span>
        ) : (
          <span className="font-mono text-emerald-300">Protected</span>
        )}
      </div>

      {isDeleted && cluster.orphanCount > 0 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelectCluster(cluster.id);
          }}
          className="mt-2 w-full rounded-md border border-slate-700 bg-slate-800/80 py-1 text-[11px] font-medium text-slate-200 hover:border-emerald-500/50 hover:bg-slate-800"
        >
          Select Cluster Orphans ({cluster.orphanCount})
        </button>
      )}
    </div>
  );
}

function ResourceChildNode({ data }: NodeProps<Node<ResourceNodeData>>) {
  const { resource, isSelected, isFocused, onToggleSelect, onFocusResource } = data;
  const isProtected = resource.confidence === "IN_USE_PROTECTED";
  const isSnoozed = Boolean(resource.snoozedUntil);

  const badgeStyle =
    resource.confidence === "SAFE_TO_REAP"
      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
      : resource.confidence === "NEEDS_SNAPSHOT"
        ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
        : "border-rose-500/40 bg-rose-500/15 text-rose-300";

  return (
    <div
      onClick={() => onFocusResource(resource.id)}
      className={`w-60 cursor-pointer rounded-xl border p-2.5 shadow-lg transition ${
        isFocused
          ? "border-sky-400 bg-slate-800/95 ring-2 ring-sky-500/30"
          : isSelected
            ? "border-emerald-500 bg-slate-900"
            : "border-slate-700/80 bg-slate-900/95 hover:border-slate-500"
      } ${isSnoozed ? "opacity-60" : ""}`}
    >
      <Handle type="target" position={Position.Top} className="!bg-slate-500" />
      <Handle type="source" position={Position.Right} id="dep-out" className="!bg-amber-400" />
      <Handle type="target" position={Position.Left} id="dep-in" className="!bg-amber-400" />

      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <TypeIcon type={resource.type} />
          <div className="min-w-0">
            <div className="truncate font-mono text-[11px] font-semibold text-slate-100">
              {resource.name}
            </div>
            <div className="truncate font-mono text-[10px] text-slate-500">{resource.id}</div>
          </div>
        </div>
        <button
          type="button"
          disabled={isProtected}
          onClick={(e) => {
            e.stopPropagation();
            if (!isProtected) onToggleSelect(resource.id);
          }}
          title={isProtected ? "Protected resource locked" : "Toggle selection"}
          className="shrink-0 text-slate-400 hover:text-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isProtected ? (
            <Lock className="h-3.5 w-3.5 text-rose-400" />
          ) : isSelected ? (
            <CheckSquare className="h-3.5 w-3.5 text-emerald-400" />
          ) : (
            <Square className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      <div className="mt-2 flex items-center justify-between gap-1">
        <span className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold ${badgeStyle}`}>
          {resource.confidence === "SAFE_TO_REAP"
            ? "SAFE TO REAP"
            : resource.confidence === "NEEDS_SNAPSHOT"
              ? "NEEDS SNAPSHOT"
              : "IN-USE / PROTECTED"}
        </span>
        <div className="flex items-center gap-1.5">
          {resource.recommendedSnapshot && (
            <span title="Snapshot recommended before delete" className="text-amber-400">
              <Camera className="h-3 w-3" />
            </span>
          )}
          <span className="font-mono text-[11px] font-bold text-slate-200">
            ${resource.monthlyCostUsd.toFixed(2)}/mo
          </span>
        </div>
      </div>

      {resource.blockedByIds.length > 0 && (
        <div className="mt-1.5 truncate rounded bg-amber-500/10 px-1.5 py-0.5 font-mono text-[9px] text-amber-300">
          Blocked by {resource.blockedByIds.length} dep(s)
        </div>
      )}
    </div>
  );
}

const nodeTypes = {
  clusterParent: ClusterParentNode,
  resourceChild: ResourceChildNode,
};

export function LineageGraph({
  clusters,
  resources,
  selectedIds,
  focusedResourceId,
  onToggleSelect,
  onSelectCluster,
  onFocusResource,
}: LineageGraphProps) {
  const { nodes, edges } = useMemo(() => {
    const resMap = new Map(resources.map((r) => [r.id, r]));
    const builtNodes: Node[] = [];
    const builtEdges: Edge[] = [];

    let clusterXOffset = 40;
    const colGap = 270;
    const clusterGap = 110;

    for (const cluster of clusters) {
      const clusterResources = cluster.resourceIds
        .map((id) => resMap.get(id))
        .filter((r): r is AwsResource => Boolean(r));

      if (clusterResources.length === 0) continue;

      const cols = Math.min(3, Math.max(1, Math.ceil(Math.sqrt(clusterResources.length))));
      const clusterWidth = cols * colGap;
      const parentX = clusterXOffset + clusterWidth / 2 - 135;

      builtNodes.push({
        id: cluster.id,
        type: "clusterParent",
        position: { x: parentX, y: 20 },
        data: { cluster, onSelectCluster },
      });

      clusterResources.forEach((res, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const x = clusterXOffset + col * colGap;
        const y = 210 + row * 145;

        builtNodes.push({
          id: res.id,
          type: "resourceChild",
          position: { x, y },
          data: {
            resource: res,
            isSelected: selectedIds.has(res.id),
            isFocused: focusedResourceId === res.id,
            onToggleSelect,
            onFocusResource,
          },
        });

        // Lineage parent -> child edge
        builtEdges.push({
          id: `lineage-${cluster.id}-${res.id}`,
          source: cluster.id,
          target: res.id,
          animated: cluster.parentStatus === "DELETED" && res.isOrphan,
          style: {
            stroke: cluster.parentStatus === "DELETED" ? "#f43f5e" : "#10b981",
            strokeDasharray: "5 4",
            strokeWidth: 1.5,
          },
        });
      });

      clusterXOffset += clusterWidth + clusterGap;
    }

    // Dependency edges: blocker -> blocked (must execute blocker first)
    for (const res of resources) {
      for (const blockerId of res.blockedByIds) {
        if (resMap.has(blockerId)) {
          builtEdges.push({
            id: `dep-${blockerId}-${res.id}`,
            source: blockerId,
            sourceHandle: "dep-out",
            target: res.id,
            targetHandle: "dep-in",
            label: "delete 1st",
            labelStyle: { fill: "#fbbf24", fontSize: 10, fontWeight: 600 },
            labelBgStyle: { fill: "#0f172a", fillOpacity: 0.9 },
            animated: true,
            style: { stroke: "#f59e0b", strokeWidth: 2 },
          });
        }
      }
    }

    return { nodes: builtNodes, edges: builtEdges };
  }, [clusters, resources, selectedIds, focusedResourceId, onToggleSelect, onSelectCluster, onFocusResource]);

  return (
    <div className="relative h-[500px] w-full overflow-hidden rounded-xl border border-slate-800 bg-slate-950/90">
      <div className="pointer-events-none absolute top-3 left-3 z-10 flex flex-wrap items-center gap-3 rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-1.5 text-[11px] text-slate-300 backdrop-blur">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-rose-500" />
          Deleted Parent Lineage
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-emerald-500" />
          Active Production
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 bg-amber-500" />
          DAG Dependency (Delete 1st)
        </span>
      </div>

      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.18 }}
        minZoom={0.35}
        maxZoom={1.5}
      >
        <Background color="#1e293b" gap={20} size={1} />
        <Controls />
        <MiniMap
          nodeColor={(n) => {
            if (n.type === "clusterParent") return "#f43f5e";
            return "#334155";
          }}
          maskColor="rgba(2, 6, 23, 0.75)"
        />
      </ReactFlow>
    </div>
  );
}
