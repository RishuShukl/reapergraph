export type ResourceType =
  | "EBS_VOLUME"
  | "EIP"
  | "NAT_GATEWAY"
  | "ENI"
  | "SECURITY_GROUP"
  | "LOG_GROUP";

export type ConfidenceLevel =
  | "SAFE_TO_REAP"
  | "NEEDS_SNAPSHOT"
  | "IN_USE_PROTECTED";

export type ScanMode = "DEMO" | "LIVE_AWS";

export interface ResourceTag {
  key: string;
  value: string;
}

export interface CloudTrailOrigin {
  eventName: string;
  eventTime: string;
  username: string;
  iamRoleArn?: string;
  sourceIp?: string;
}

export interface AwsResource {
  id: string;
  name: string;
  type: ResourceType;
  region: string;
  state: string;
  createdAt: string;
  daysSinceCreation: number;
  daysIdle: number;
  tags: Record<string, string>;
  cloudTrail?: CloudTrailOrigin;

  // Type-specific metadata
  sizeGiB?: number;
  volumeType?: "gp2" | "gp3" | "io1" | "io2" | "st1" | "sc1" | string;
  iops?: number;
  encrypted?: boolean;
  snapshotId?: string;
  hasData?: boolean;

  // Network / VPC metadata
  vpcId?: string;
  subnetId?: string;
  publicIp?: string;
  allocationId?: string;
  associationId?: string;
  attachedResourceId?: string; // e.g., nat-xxx or i-xxx
  securityGroupIds?: string[];
  referencedBySecurityGroupIds?: string[];
  referencesSecurityGroupIds?: string[];
  isDefaultSg?: boolean;
  hasActiveRouteTargets?: boolean;

  // CloudWatch / traffic metadata
  bytesLast7Days?: number;
  storedBytes?: number;
  lastEventTimestamp?: string | null;
  retentionInDays?: number | null; // null/undefined = Never Expire

  // Computed / enriched fields
  monthlyCostUsd: number;
  annualCostUsd: number;
  isOrphan: boolean;
  confidence: ConfidenceLevel;
  confidenceReasons: string[];
  protectionReasons: string[];
  recommendedSnapshot: boolean;

  // Lineage
  lineageClusterId?: string;
  inferredParentName?: string;
  inferredParentType?: string;

  // Dependencies: resource IDs that MUST be deleted BEFORE this resource can be deleted
  blockedByIds: string[];
  // Resource IDs that depend on this resource (for UI display)
  blocksIds: string[];

  // Lifecycle state in session
  snoozedUntil?: string | null;
  snoozeReason?: string | null;
  deleted?: boolean;
  deletedAt?: string | null;
  createdSnapshotId?: string | null;
}

export interface LineageCluster {
  id: string;
  parentName: string;
  parentType: "EKS_CLUSTER" | "CLOUDFORMATION_STACK" | "SAGEMAKER_DOMAIN" | "EC2_DEPLOYMENT" | "ACTIVE_PROD" | "UNATTRIBUTED";
  parentStatus: "DELETED" | "ACTIVE";
  region: string;
  correlationMethod: "SYSTEM_TAG" | "CLOUDTRAIL_WINDOW" | "HYBRID";
  actor?: string;
  deploymentWindowStart?: string;
  deploymentWindowEnd?: string;
  resourceIds: string[];
  totalMonthlyWasteUsd: number;
  orphanCount: number;
}

export interface ServiceWarning {
  service: string;
  region: string;
  code: string;
  message: string;
}

export interface ScanSummary {
  scanId: string;
  scannedAt: string;
  mode: ScanMode;
  accountLabel: string;
  regions: string[];
  resources: AwsResource[];
  clusters: LineageCluster[];
  warnings: ServiceWarning[];
  metrics: {
    totalResources: number;
    orphanCount: number;
    protectedCount: number;
    snoozedCount: number;
    totalMonthlyWasteUsd: number;
    annualizedWasteUsd: number;
    reclaimedMonthlyUsd: number;
    reclaimedAnnualUsd: number;
    reapedCount: number;
  };
}

export interface TeardownStep {
  stepOrder: number;
  phaseTier: number;
  resourceId: string;
  resourceName: string;
  resourceType: ResourceType;
  region: string;
  action: string;
  apiCalls: string[];
  awsCliCommands: string[];
  createSnapshotFirst: boolean;
  dependsOnCompletedSteps: number[];
  dependsOnResourceIds: string[];
  monthlySavingsUsd: number;
  confidence: ConfidenceLevel;
  warning?: string;
}

export interface DryRunResult {
  dryRunId: string;
  timestamp: string;
  mode: ScanMode;
  requestedIds: string[];
  steps: TeardownStep[];
  blockedOrProtected: {
    resourceId: string;
    name: string;
    reason: string;
  }[];
  autoAddedDependencies: {
    resourceId: string;
    name: string;
    requiredForId: string;
  }[];
  projectedMonthlySavingsUsd: number;
  projectedAnnualSavingsUsd: number;
  snapshotsPlanned: number;
  canProceed: boolean;
  notes: string[];
}

export interface ReapExecutionStepResult {
  stepOrder: number;
  resourceId: string;
  resourceName: string;
  resourceType: ResourceType;
  region: string;
  action: string;
  status: "SUCCESS" | "SKIPPED" | "FAILED";
  snapshotId?: string;
  detail: string;
  monthlySavingsUsd: number;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  action: "SCAN" | "DRY_RUN" | "REAP" | "SNOOZE" | "UNSNOOZE" | "RESET" | "AWS_CONNECT" | "AWS_DISCONNECT";
  mode: ScanMode;
  summary: string;
  monthlySavingsUsd?: number;
  resourcesAffected: string[];
  steps?: ReapExecutionStepResult[];
}

export interface ReapResult {
  reapId: string;
  timestamp: string;
  mode: ScanMode;
  executedSteps: ReapExecutionStepResult[];
  reclaimedMonthlyUsd: number;
  reclaimedAnnualUsd: number;
  auditEntry: AuditLogEntry;
  scan: ScanSummary;
}
