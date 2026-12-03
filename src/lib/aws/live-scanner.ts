import {
  CloudTrailClient,
  LookupEventsCommand,
  type Event as CloudTrailEvent,
} from "@aws-sdk/client-cloudtrail";
import {
  CloudWatchClient,
  GetMetricStatisticsCommand,
} from "@aws-sdk/client-cloudwatch";
import {
  CloudWatchLogsClient,
  DescribeLogGroupsCommand,
  DeleteLogGroupCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import {
  EC2Client,
  DescribeVolumesCommand,
  DescribeAddressesCommand,
  DescribeNatGatewaysCommand,
  DescribeNetworkInterfacesCommand,
  DescribeSecurityGroupsCommand,
  DescribeRouteTablesCommand,
  DisassociateAddressCommand,
  ReleaseAddressCommand,
  DeleteNatGatewayCommand,
  DeleteNetworkInterfaceCommand,
  RevokeSecurityGroupIngressCommand,
  DeleteSecurityGroupCommand,
  CreateSnapshotCommand,
  DeleteVolumeCommand,
  type Tag,
} from "@aws-sdk/client-ec2";
import { STSClient, GetCallerIdentityCommand } from "@aws-sdk/client-sts";
import type { RawResourceInput } from "@/lib/engine/detector";
import type {
  AwsResource,
  CloudTrailOrigin,
  ServiceWarning,
  TeardownStep,
} from "@/types/reaper";

export interface AwsCredentialsInput {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  regions: string[];
}

function tagsArrayToRecord(tags?: Tag[]): Record<string, string> {
  const rec: Record<string, string> = {};
  if (!tags) return rec;
  for (const t of tags) {
    if (t.Key) rec[t.Key] = t.Value ?? "";
  }
  return rec;
}

function isAuthCredentialFailure(err: unknown): boolean {
  const code = (err as { name?: string; Code?: string })?.name ?? (err as { Code?: string })?.Code ?? "";
  return [
    "InvalidClientTokenId",
    "SignatureDoesNotMatch",
    "ExpiredToken",
    "ExpiredTokenException",
    "UnrecognizedClientException",
  ].includes(code);
}

function isAccessDenied(err: unknown): boolean {
  const code = (err as { name?: string; Code?: string })?.name ?? (err as { Code?: string })?.Code ?? "";
  return (
    code.includes("AccessDenied") ||
    code.includes("UnauthorizedOperation") ||
    code === "AccessDeniedException"
  );
}

function toWarning(service: string, region: string, err: unknown): ServiceWarning {
  const e = err as { name?: string; Code?: string; message?: string };
  return {
    service,
    region,
    code: e.name ?? e.Code ?? "ServiceError",
    message: e.message ?? "Permission denied or service unavailable",
  };
}

function daysBetween(startIso: string | Date | undefined): number {
  if (!startIso) return 0;
  const ms = typeof startIso === "string" ? Date.parse(startIso) : startIso.getTime();
  if (Number.isNaN(ms)) return 0;
  return Math.max(0, Math.floor((Date.now() - ms) / 86_400_000));
}

export async function scanLiveAwsAccount(creds: AwsCredentialsInput): Promise<{
  accountLabel: string;
  rawResources: RawResourceInput[];
  warnings: ServiceWarning[];
}> {
  const awsCreds = {
    accessKeyId: creds.accessKeyId,
    secretAccessKey: creds.secretAccessKey,
    ...(creds.sessionToken ? { sessionToken: creds.sessionToken } : {}),
  };

  const primaryRegion = creds.regions[0] || "us-east-1";
  let accountLabel = "AWS Live Account";

  try {
    const sts = new STSClient({ region: primaryRegion, credentials: awsCreds });
    const id = await sts.send(new GetCallerIdentityCommand({}));
    accountLabel = `AWS ${id.Account ?? "Account"} (${id.Arn?.split(":").pop() ?? "IAM"})`;
  } catch (err) {
    if (isAuthCredentialFailure(err)) {
      throw new Error(
        `AWS authentication failed (${(err as Error).name}): verify Access Key, Secret Key, and Session Token.`
      );
    }
    // Non-fatal if sts:GetCallerIdentity is restricted
  }

  const rawResources: RawResourceInput[] = [];
  const warnings: ServiceWarning[] = [];

  for (const region of creds.regions) {
    const ec2 = new EC2Client({ region, credentials: awsCreds });
    const cw = new CloudWatchClient({ region, credentials: awsCreds });
    const logs = new CloudWatchLogsClient({ region, credentials: awsCreds });
    const ct = new CloudTrailClient({ region, credentials: awsCreds });

    // 1. CloudTrail LookupEvents for lineage correlation
    const trailByResourceId = new Map<string, CloudTrailOrigin>();
    const targetEvents = [
      "CreateVolume",
      "AllocateAddress",
      "CreateNatGateway",
      "CreateNetworkInterface",
      "CreateSecurityGroup",
      "CreateLogGroup",
    ];
    try {
      for (const eventName of targetEvents) {
        const res = await ct.send(
          new LookupEventsCommand({
            LookupAttributes: [{ AttributeKey: "EventName", AttributeValue: eventName }],
            MaxResults: 25,
          })
        );
        for (const ev of (res.Events ?? []) as CloudTrailEvent[]) {
          const origin: CloudTrailOrigin = {
            eventName: ev.EventName ?? eventName,
            eventTime: (ev.EventTime ?? new Date()).toISOString(),
            username: ev.Username ?? "unknown-principal",
          };
          for (const r of ev.Resources ?? []) {
            if (r.ResourceName && !trailByResourceId.has(r.ResourceName)) {
              trailByResourceId.set(r.ResourceName, origin);
            }
          }
        }
      }
    } catch (err) {
      if (isAuthCredentialFailure(err)) throw err;
      if (isAccessDenied(err)) {
        warnings.push(toWarning("CloudTrail", region, err));
      }
    }

    // 2. EC2 EBS Volumes
    try {
      const vols = await ec2.send(new DescribeVolumesCommand({}));
      for (const v of vols.Volumes ?? []) {
        if (!v.VolumeId) continue;
        const tags = tagsArrayToRecord(v.Tags);
        const attachment = v.Attachments?.[0];
        const createdAt = (v.CreateTime ?? new Date()).toISOString();
        const ageDays = daysBetween(createdAt);
        rawResources.push({
          id: v.VolumeId,
          name: tags.Name || v.VolumeId,
          type: "EBS_VOLUME",
          region,
          state: v.State ?? "unknown",
          createdAt,
          daysSinceCreation: ageDays,
          daysIdle: v.State === "available" ? ageDays : 0,
          sizeGiB: v.Size ?? 0,
          volumeType: v.VolumeType ?? "gp3",
          iops: v.Iops,
          encrypted: Boolean(v.Encrypted),
          snapshotId: v.SnapshotId,
          hasData: true,
          attachedResourceId: attachment?.InstanceId,
          tags,
          cloudTrail: trailByResourceId.get(v.VolumeId),
        });
      }
    } catch (err) {
      if (isAuthCredentialFailure(err)) throw err;
      warnings.push(toWarning("EC2:Volumes", region, err));
    }

    // 3. EC2 Elastic IPs
    try {
      const addrs = await ec2.send(new DescribeAddressesCommand({}));
      for (const a of addrs.Addresses ?? []) {
        const id = a.AllocationId || a.PublicIp;
        if (!id) continue;
        const tags = tagsArrayToRecord(a.Tags);
        const trail = trailByResourceId.get(id);
        const createdAt = trail?.eventTime ?? new Date(Date.now() - 14 * 86_400_000).toISOString();
        const ageDays = daysBetween(createdAt);
        rawResources.push({
          id,
          name: tags.Name || a.PublicIp || id,
          type: "EIP",
          region,
          state: a.AssociationId ? "associated" : "unassociated",
          createdAt,
          daysSinceCreation: ageDays,
          daysIdle: a.AssociationId ? 0 : Math.max(ageDays, 1),
          publicIp: a.PublicIp,
          allocationId: a.AllocationId,
          associationId: a.AssociationId,
          attachedResourceId: a.InstanceId || a.NetworkInterfaceId,
          tags,
          cloudTrail: trail,
        });
      }
    } catch (err) {
      if (isAuthCredentialFailure(err)) throw err;
      warnings.push(toWarning("EC2:ElasticIPs", region, err));
    }

    // 4. EC2 NAT Gateways + Route Tables + CloudWatch 7-day bytes
    let routeTableNatIdsWithActiveTargets: Set<string> | null = null;
    try {
      const rts = await ec2.send(new DescribeRouteTablesCommand({}));
      routeTableNatIdsWithActiveTargets = new Set<string>();
      for (const rt of rts.RouteTables ?? []) {
        for (const route of rt.Routes ?? []) {
          if (route.NatGatewayId && route.State === "active") {
            routeTableNatIdsWithActiveTargets.add(route.NatGatewayId);
          }
        }
      }
    } catch {
      routeTableNatIdsWithActiveTargets = null;
    }

    try {
      const nats = await ec2.send(new DescribeNatGatewaysCommand({}));
      for (const ng of nats.NatGateways ?? []) {
        if (!ng.NatGatewayId || ng.State === "deleted") continue;
        const tags = tagsArrayToRecord(ng.Tags);
        const createdAt = (ng.CreateTime ?? new Date()).toISOString();
        let bytesLast7Days = 0;

        try {
          const endTime = new Date();
          const startTime = new Date(endTime.getTime() - 7 * 86_400_000);
          for (const metricName of ["BytesOutToDestination", "BytesInFromSource"]) {
            const m = await cw.send(
              new GetMetricStatisticsCommand({
                Namespace: "AWS/NATGateway",
                MetricName: metricName,
                Dimensions: [{ Name: "NatGatewayId", Value: ng.NatGatewayId }],
                StartTime: startTime,
                EndTime: endTime,
                Period: 86400 * 7,
                Statistics: ["Sum"],
              })
            );
            for (const dp of m.Datapoints ?? []) {
              bytesLast7Days += dp.Sum ?? 0;
            }
          }
        } catch (cwErr) {
          if (isAccessDenied(cwErr)) {
            warnings.push(toWarning("CloudWatch:Metrics", region, cwErr));
          }
        }

        rawResources.push({
          id: ng.NatGatewayId,
          name: tags.Name || ng.NatGatewayId,
          type: "NAT_GATEWAY",
          region,
          state: ng.State ?? "available",
          createdAt,
          daysSinceCreation: daysBetween(createdAt),
          daysIdle: bytesLast7Days < 1_048_576 ? Math.max(7, daysBetween(createdAt)) : 0,
          vpcId: ng.VpcId,
          subnetId: ng.SubnetId,
          bytesLast7Days,
          hasActiveRouteTargets: routeTableNatIdsWithActiveTargets
            ? routeTableNatIdsWithActiveTargets.has(ng.NatGatewayId) && bytesLast7Days >= 1_048_576
            : bytesLast7Days >= 1_048_576,
          tags,
          cloudTrail: trailByResourceId.get(ng.NatGatewayId),
        });
      }
    } catch (err) {
      if (isAuthCredentialFailure(err)) throw err;
      warnings.push(toWarning("EC2:NatGateways", region, err));
    }

    // 5. EC2 Network Interfaces (ENIs)
    const attachedSgIds = new Set<string>();
    try {
      const enis = await ec2.send(new DescribeNetworkInterfacesCommand({}));
      for (const eni of enis.NetworkInterfaces ?? []) {
        if (!eni.NetworkInterfaceId) continue;
        const tags = tagsArrayToRecord(eni.TagSet);
        const sgIds = (eni.Groups ?? []).map((g) => g.GroupId).filter((g): g is string => Boolean(g));
        if (eni.Status === "in-use") {
          for (const sgId of sgIds) attachedSgIds.add(sgId);
        }
        const trail = trailByResourceId.get(eni.NetworkInterfaceId);
        const createdAt = trail?.eventTime ?? new Date(Date.now() - 14 * 86_400_000).toISOString();
        const ageDays = daysBetween(createdAt);
        rawResources.push({
          id: eni.NetworkInterfaceId,
          name: tags.Name || eni.Description || eni.NetworkInterfaceId,
          type: "ENI",
          region,
          state: eni.Status ?? "available",
          createdAt,
          daysSinceCreation: ageDays,
          daysIdle: eni.Status === "available" ? Math.max(ageDays, 1) : 0,
          vpcId: eni.VpcId,
          subnetId: eni.SubnetId,
          attachedResourceId: eni.Attachment?.InstanceId || eni.Attachment?.AttachmentId,
          securityGroupIds: sgIds,
          tags,
          cloudTrail: trail,
        });
      }
    } catch (err) {
      if (isAuthCredentialFailure(err)) throw err;
      warnings.push(toWarning("EC2:NetworkInterfaces", region, err));
    }

    // 6. EC2 Security Groups (with cross-reference detection)
    try {
      const sgs = await ec2.send(new DescribeSecurityGroupsCommand({}));
      const sgList = sgs.SecurityGroups ?? [];
      const referencedBy = new Map<string, string[]>();
      const references = new Map<string, string[]>();

      for (const sg of sgList) {
        if (!sg.GroupId) continue;
        const perms = [...(sg.IpPermissions ?? []), ...(sg.IpPermissionsEgress ?? [])];
        for (const p of perms) {
          for (const pair of p.UserIdGroupPairs ?? []) {
            if (pair.GroupId && pair.GroupId !== sg.GroupId) {
              referencedBy.set(pair.GroupId, [...(referencedBy.get(pair.GroupId) ?? []), sg.GroupId]);
              references.set(sg.GroupId, [...(references.get(sg.GroupId) ?? []), pair.GroupId]);
            }
          }
        }
      }

      for (const sg of sgList) {
        if (!sg.GroupId) continue;
        const tags = tagsArrayToRecord(sg.Tags);
        const trail = trailByResourceId.get(sg.GroupId);
        const createdAt = trail?.eventTime ?? new Date(Date.now() - 30 * 86_400_000).toISOString();
        const isAttached = attachedSgIds.has(sg.GroupId);
        rawResources.push({
          id: sg.GroupId,
          name: sg.GroupName || sg.GroupId,
          type: "SECURITY_GROUP",
          region,
          state: isAttached ? "attached" : "unattached",
          createdAt,
          daysSinceCreation: daysBetween(createdAt),
          daysIdle: isAttached ? 0 : Math.max(daysBetween(createdAt), 14),
          vpcId: sg.VpcId,
          isDefaultSg: sg.GroupName === "default",
          attachedResourceId: isAttached ? "active-eni" : undefined,
          referencedBySecurityGroupIds: Array.from(new Set(referencedBy.get(sg.GroupId) ?? [])),
          referencesSecurityGroupIds: Array.from(new Set(references.get(sg.GroupId) ?? [])),
          tags,
          cloudTrail: trail,
        });
      }
    } catch (err) {
      if (isAuthCredentialFailure(err)) throw err;
      warnings.push(toWarning("EC2:SecurityGroups", region, err));
    }

    // 7. CloudWatch Log Groups
    try {
      const lgs = await logs.send(new DescribeLogGroupsCommand({ limit: 50 }));
      for (const lg of lgs.logGroups ?? []) {
        if (!lg.logGroupName) continue;
        const createdAt = lg.creationTime ? new Date(lg.creationTime).toISOString() : new Date().toISOString();
        const lastEvent = lg.creationTime
          ? new Date(lg.creationTime).toISOString()
          : createdAt;
        const daysIdle = daysBetween(lastEvent);
        rawResources.push({
          id: lg.logGroupName,
          name: lg.logGroupName,
          type: "LOG_GROUP",
          region,
          state: "active",
          createdAt,
          daysSinceCreation: daysBetween(createdAt),
          daysIdle,
          storedBytes: lg.storedBytes ?? 0,
          lastEventTimestamp: lastEvent,
          retentionInDays: lg.retentionInDays ?? null,
          tags: {},
          cloudTrail: trailByResourceId.get(lg.logGroupName),
        });
      }
    } catch (err) {
      if (isAuthCredentialFailure(err)) throw err;
      warnings.push(toWarning("CloudWatchLogs", region, err));
    }
  }

  return { accountLabel, rawResources, warnings };
}

/**
 * Executes a single topological teardown step against a live AWS account.
 */
export async function executeLiveAwsStep(
  creds: AwsCredentialsInput,
  step: TeardownStep,
  resource: AwsResource
): Promise<{ snapshotId?: string; detail: string }> {
  const awsCreds = {
    accessKeyId: creds.accessKeyId,
    secretAccessKey: creds.secretAccessKey,
    ...(creds.sessionToken ? { sessionToken: creds.sessionToken } : {}),
  };

  const ec2 = new EC2Client({ region: step.region, credentials: awsCreds });
  const logs = new CloudWatchLogsClient({ region: step.region, credentials: awsCreds });

  switch (step.resourceType) {
    case "EIP": {
      if (resource.associationId) {
        await ec2.send(new DisassociateAddressCommand({ AssociationId: resource.associationId }));
      }
      await ec2.send(
        new ReleaseAddressCommand({ AllocationId: resource.allocationId ?? resource.id })
      );
      return { detail: `Released Elastic IP ${resource.id} in ${step.region}` };
    }

    case "NAT_GATEWAY": {
      await ec2.send(new DeleteNatGatewayCommand({ NatGatewayId: resource.id }));
      return { detail: `Initiated deletion of NAT Gateway ${resource.id}` };
    }

    case "ENI": {
      await ec2.send(new DeleteNetworkInterfaceCommand({ NetworkInterfaceId: resource.id }));
      return { detail: `Deleted Network Interface ${resource.id}` };
    }

    case "SECURITY_GROUP": {
      for (const refSgId of resource.referencedBySecurityGroupIds ?? []) {
        try {
          await ec2.send(
            new RevokeSecurityGroupIngressCommand({
              GroupId: refSgId,
              IpPermissions: [
                {
                  IpProtocol: "-1",
                  UserIdGroupPairs: [{ GroupId: resource.id }],
                },
              ],
            })
          );
        } catch {
          // Best-effort rule cleanup
        }
      }
      await ec2.send(new DeleteSecurityGroupCommand({ GroupId: resource.id }));
      return { detail: `Deleted Security Group ${resource.id}` };
    }

    case "EBS_VOLUME": {
      let snapshotId: string | undefined;
      if (step.createSnapshotFirst) {
        const snap = await ec2.send(
          new CreateSnapshotCommand({
            VolumeId: resource.id,
            Description: `ReaperGraph pre-delete backup for ${resource.name}`,
          })
        );
        snapshotId = snap.SnapshotId;
      }
      await ec2.send(new DeleteVolumeCommand({ VolumeId: resource.id }));
      return {
        snapshotId,
        detail: snapshotId
          ? `Created snapshot ${snapshotId} and deleted EBS volume ${resource.id}`
          : `Deleted EBS volume ${resource.id}`,
      };
    }

    case "LOG_GROUP": {
      await logs.send(new DeleteLogGroupCommand({ logGroupName: resource.id }));
      return { detail: `Deleted CloudWatch Log Group ${resource.id}` };
    }
  }
}
