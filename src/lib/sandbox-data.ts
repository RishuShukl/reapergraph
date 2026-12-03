import type { RawResourceInput } from "@/lib/engine/detector";

function daysAgoIso(days: number, offsetMinutes = 0): string {
  const ms = Date.now() - days * 86_400_000 + offsetMinutes * 60_000;
  return new Date(ms).toISOString();
}

/**
 * Generates a fresh Chaos Sandbox dataset with 16 realistic, interconnected
 * AWS resources across us-east-1 and ap-south-1.
 */
export function createChaosSandboxResources(): RawResourceInput[] {
  const eksClusterTime = 22; // days ago
  const mlPipelineTime = 36; // days ago

  return [
    // =========================================================================
    // CLUSTER 1: Deleted EKS Cluster `prod-eks-alpha` (us-east-1)
    // Left behind: 2 unattached gp3 EBS volumes, 1 idle NAT GW,
    // 2 unassociated EIPs, 1 orphaned ENI, 3 stale CloudWatch Log Groups
    // =========================================================================
    {
      id: "eipalloc-0123456789abc001",
      name: "eks-alpha-egress-eip-1",
      type: "EIP",
      region: "us-east-1",
      state: "unassociated",
      createdAt: daysAgoIso(eksClusterTime, 1),
      daysSinceCreation: eksClusterTime,
      daysIdle: 21,
      publicIp: "198.51.100.14",
      allocationId: "eipalloc-0123456789abc001",
      tags: {
        "aws:eks:cluster-name": "prod-eks-alpha",
        Project: "alpha-platform",
        Environment: "staging",
      },
      cloudTrail: {
        eventName: "AllocateAddress",
        eventTime: daysAgoIso(eksClusterTime, 1),
        username: "eks-provisioner-role",
        iamRoleArn: "arn:aws:iam::482910384712:role/eks-provisioner-role",
      },
    },
    {
      id: "eipalloc-0123456789abc002",
      name: "eks-alpha-ingress-eip-2",
      type: "EIP",
      region: "us-east-1",
      state: "unassociated",
      createdAt: daysAgoIso(eksClusterTime, 2),
      daysSinceCreation: eksClusterTime,
      daysIdle: 21,
      publicIp: "203.0.113.77",
      allocationId: "eipalloc-0123456789abc002",
      tags: {
        "kubernetes.io/cluster/prod-eks-alpha": "owned",
        Project: "alpha-platform",
      },
      cloudTrail: {
        eventName: "AllocateAddress",
        eventTime: daysAgoIso(eksClusterTime, 2),
        username: "eks-provisioner-role",
        iamRoleArn: "arn:aws:iam::482910384712:role/eks-provisioner-role",
      },
    },
    {
      id: "nat-09f8e7d6c5b4a001",
      name: "eks-alpha-private-nat",
      type: "NAT_GATEWAY",
      region: "us-east-1",
      state: "available",
      createdAt: daysAgoIso(eksClusterTime, 3),
      daysSinceCreation: eksClusterTime,
      daysIdle: 20,
      vpcId: "vpc-0alpha991122",
      subnetId: "subnet-0alpha-pub-1a",
      bytesLast7Days: 0,
      hasActiveRouteTargets: false,
      tags: {
        "aws:eks:cluster-name": "prod-eks-alpha",
        Name: "eks-alpha-private-nat",
      },
      cloudTrail: {
        eventName: "CreateNatGateway",
        eventTime: daysAgoIso(eksClusterTime, 3),
        username: "eks-provisioner-role",
        iamRoleArn: "arn:aws:iam::482910384712:role/eks-provisioner-role",
      },
    },
    {
      id: "eni-0445566778899001",
      name: "eks-alpha-cni-orphaned-eni",
      type: "ENI",
      region: "us-east-1",
      state: "available",
      createdAt: daysAgoIso(eksClusterTime, 4),
      daysSinceCreation: eksClusterTime,
      daysIdle: 19,
      vpcId: "vpc-0alpha991122",
      subnetId: "subnet-0alpha-priv-1a",
      tags: {
        "kubernetes.io/cluster/prod-eks-alpha": "owned",
      },
      cloudTrail: {
        eventName: "CreateNetworkInterface",
        eventTime: daysAgoIso(eksClusterTime, 4),
        username: "eks-provisioner-role",
        iamRoleArn: "arn:aws:iam::482910384712:role/eks-provisioner-role",
      },
    },
    {
      id: "vol-0a1b2c3d4e5f0001",
      name: "eks-alpha-prometheus-pvc",
      type: "EBS_VOLUME",
      region: "us-east-1",
      state: "available",
      createdAt: daysAgoIso(eksClusterTime, 5),
      daysSinceCreation: eksClusterTime,
      daysIdle: 19,
      sizeGiB: 250,
      volumeType: "gp3",
      encrypted: true,
      hasData: true,
      tags: {
        "aws:eks:cluster-name": "prod-eks-alpha",
        "kubernetes.io/created-for/pvc/name": "prometheus-server-data",
      },
      cloudTrail: {
        eventName: "CreateVolume",
        eventTime: daysAgoIso(eksClusterTime, 5),
        username: "eks-provisioner-role",
        iamRoleArn: "arn:aws:iam::482910384712:role/eks-provisioner-role",
      },
    },
    {
      id: "vol-0a1b2c3d4e5f0002",
      name: "eks-alpha-scratch-cache-pvc",
      type: "EBS_VOLUME",
      region: "us-east-1",
      state: "available",
      createdAt: daysAgoIso(eksClusterTime, 6),
      daysSinceCreation: eksClusterTime,
      daysIdle: 19,
      sizeGiB: 100,
      volumeType: "gp3",
      encrypted: true,
      hasData: false,
      tags: {
        "aws:eks:cluster-name": "prod-eks-alpha",
        "kubernetes.io/created-for/pvc/name": "ephemeral-build-cache",
      },
      cloudTrail: {
        eventName: "CreateVolume",
        eventTime: daysAgoIso(eksClusterTime, 6),
        username: "eks-provisioner-role",
        iamRoleArn: "arn:aws:iam::482910384712:role/eks-provisioner-role",
      },
    },
    {
      id: "/aws/eks/prod-eks-alpha/cluster",
      name: "/aws/eks/prod-eks-alpha/cluster",
      type: "LOG_GROUP",
      region: "us-east-1",
      state: "active",
      createdAt: daysAgoIso(eksClusterTime, 0),
      daysSinceCreation: eksClusterTime,
      daysIdle: 45,
      storedBytes: 42 * 1024 ** 3, // 42 GiB -> $1.26/mo
      lastEventTimestamp: daysAgoIso(45),
      retentionInDays: null,
      tags: {
        "aws:eks:cluster-name": "prod-eks-alpha",
      },
      cloudTrail: {
        eventName: "CreateLogGroup",
        eventTime: daysAgoIso(eksClusterTime, 0),
        username: "eks-provisioner-role",
        iamRoleArn: "arn:aws:iam::482910384712:role/eks-provisioner-role",
      },
    },
    {
      id: "/aws/eks/prod-eks-alpha/nodes",
      name: "/aws/eks/prod-eks-alpha/nodes",
      type: "LOG_GROUP",
      region: "us-east-1",
      state: "active",
      createdAt: daysAgoIso(eksClusterTime, 7),
      daysSinceCreation: eksClusterTime,
      daysIdle: 45,
      storedBytes: 118 * 1024 ** 3, // 118 GiB -> $3.54/mo
      lastEventTimestamp: daysAgoIso(45),
      retentionInDays: null,
      tags: {
        "aws:eks:cluster-name": "prod-eks-alpha",
      },
      cloudTrail: {
        eventName: "CreateLogGroup",
        eventTime: daysAgoIso(eksClusterTime, 7),
        username: "eks-provisioner-role",
        iamRoleArn: "arn:aws:iam::482910384712:role/eks-provisioner-role",
      },
    },
    {
      // Intentionally UNTAGGED — correlated automatically via CloudTrail 15-min window!
      id: "/aws/lambda/eks-alpha-cleanup-hook",
      name: "/aws/lambda/eks-alpha-cleanup-hook",
      type: "LOG_GROUP",
      region: "us-east-1",
      state: "active",
      createdAt: daysAgoIso(eksClusterTime, 9),
      daysSinceCreation: eksClusterTime,
      daysIdle: 41,
      storedBytes: 15 * 1024 ** 3, // 15 GiB -> $0.45/mo
      lastEventTimestamp: daysAgoIso(41),
      retentionInDays: null,
      tags: {},
      cloudTrail: {
        eventName: "CreateLogGroup",
        eventTime: daysAgoIso(eksClusterTime, 9),
        username: "eks-provisioner-role",
        iamRoleArn: "arn:aws:iam::482910384712:role/eks-provisioner-role",
      },
    },

    // =========================================================================
    // CLUSTER 2: Deleted SageMaker / CFN Stack `ml-training-pipeline-v2` (ap-south-1)
    // Demonstrates ENI -> SG dependency and SG-to-SG cross-reference revocation + gp2 EBS
    // =========================================================================
    {
      id: "eni-0a9b8c7d6e5f0003",
      name: "ml-worker-detached-eni",
      type: "ENI",
      region: "ap-south-1",
      state: "available",
      createdAt: daysAgoIso(mlPipelineTime, 2),
      daysSinceCreation: mlPipelineTime,
      daysIdle: 31,
      vpcId: "vpc-0ml998877",
      subnetId: "subnet-0ml-priv-1a",
      securityGroupIds: ["sg-0a9b8c7d6e5f0001"],
      tags: {
        "aws:cloudformation:stack-name": "ml-training-pipeline-v2",
        Project: "ml-inference",
      },
      cloudTrail: {
        eventName: "CreateNetworkInterface",
        eventTime: daysAgoIso(mlPipelineTime, 2),
        username: "terraform-ci-bot",
        iamRoleArn: "arn:aws:iam::482910384712:role/terraform-ci-bot",
      },
    },
    {
      id: "sg-0a9b8c7d6e5f0002",
      name: "ml-jupyter-ingress-sg",
      type: "SECURITY_GROUP",
      region: "ap-south-1",
      state: "unattached",
      createdAt: daysAgoIso(mlPipelineTime, 1),
      daysSinceCreation: mlPipelineTime,
      daysIdle: 31,
      vpcId: "vpc-0ml998877",
      isDefaultSg: false,
      referencesSecurityGroupIds: ["sg-0a9b8c7d6e5f0001"],
      tags: {
        "aws:cloudformation:stack-name": "ml-training-pipeline-v2",
        Project: "ml-inference",
      },
      cloudTrail: {
        eventName: "CreateSecurityGroup",
        eventTime: daysAgoIso(mlPipelineTime, 1),
        username: "terraform-ci-bot",
        iamRoleArn: "arn:aws:iam::482910384712:role/terraform-ci-bot",
      },
    },
    {
      id: "sg-0a9b8c7d6e5f0001",
      name: "ml-worker-nodes-sg",
      type: "SECURITY_GROUP",
      region: "ap-south-1",
      state: "unattached",
      createdAt: daysAgoIso(mlPipelineTime, 1),
      daysSinceCreation: mlPipelineTime,
      daysIdle: 31,
      vpcId: "vpc-0ml998877",
      isDefaultSg: false,
      referencedBySecurityGroupIds: ["sg-0a9b8c7d6e5f0002"],
      tags: {
        "aws:cloudformation:stack-name": "ml-training-pipeline-v2",
        Project: "ml-inference",
      },
      cloudTrail: {
        eventName: "CreateSecurityGroup",
        eventTime: daysAgoIso(mlPipelineTime, 1),
        username: "terraform-ci-bot",
        iamRoleArn: "arn:aws:iam::482910384712:role/terraform-ci-bot",
      },
    },
    {
      id: "vol-0f1e2d3c4b5a0003",
      name: "ml-checkpoint-dataset-vol",
      type: "EBS_VOLUME",
      region: "ap-south-1",
      state: "available",
      createdAt: daysAgoIso(mlPipelineTime, 4),
      daysSinceCreation: mlPipelineTime,
      daysIdle: 31,
      sizeGiB: 500,
      volumeType: "gp2",
      encrypted: false,
      hasData: true,
      tags: {
        "aws:cloudformation:stack-name": "ml-training-pipeline-v2",
        Project: "ml-inference",
      },
      cloudTrail: {
        eventName: "CreateVolume",
        eventTime: daysAgoIso(mlPipelineTime, 4),
        username: "terraform-ci-bot",
        iamRoleArn: "arn:aws:iam::482910384712:role/terraform-ci-bot",
      },
    },

    // =========================================================================
    // HEALTHY ACTIVE PRODUCTION RESOURCES (MUST NOT BE FLAGGED SAFE TO DELETE)
    // =========================================================================
    {
      id: "vol-0prod998877665501",
      name: "prod-ledger-postgres-data",
      type: "EBS_VOLUME",
      region: "us-east-1",
      state: "in-use",
      createdAt: daysAgoIso(180),
      daysSinceCreation: 180,
      daysIdle: 0,
      sizeGiB: 1000,
      volumeType: "gp3",
      encrypted: true,
      hasData: true,
      attachedResourceId: "i-0prodweb01",
      tags: {
        env: "prod",
        DoNotDelete: "true",
        Project: "core-payments",
      },
      cloudTrail: {
        eventName: "CreateVolume",
        eventTime: daysAgoIso(180),
        username: "prod-infra-admin",
      },
    },
    {
      id: "nat-0prod998877665502",
      name: "prod-core-egress-nat",
      type: "NAT_GATEWAY",
      region: "us-east-1",
      state: "available",
      createdAt: daysAgoIso(180),
      daysSinceCreation: 180,
      daysIdle: 0,
      vpcId: "vpc-0prod112233",
      subnetId: "subnet-0prod-pub-1a",
      bytesLast7Days: 142 * 1024 ** 3, // 142 GiB active traffic
      hasActiveRouteTargets: true,
      tags: {
        env: "prod",
        DoNotDelete: "true",
        Project: "core-payments",
      },
      cloudTrail: {
        eventName: "CreateNatGateway",
        eventTime: daysAgoIso(180),
        username: "prod-infra-admin",
      },
    },
    {
      id: "sg-0prod998877665503",
      name: "prod-rds-postgres-sg",
      type: "SECURITY_GROUP",
      region: "ap-south-1",
      state: "attached",
      createdAt: daysAgoIso(180),
      daysSinceCreation: 180,
      daysIdle: 0,
      vpcId: "vpc-0prod-ap1",
      isDefaultSg: false,
      attachedResourceId: "rds-prod-ledger-01",
      tags: {
        env: "prod",
        DoNotDelete: "true",
        Project: "core-payments",
      },
      cloudTrail: {
        eventName: "CreateSecurityGroup",
        eventTime: daysAgoIso(180),
        username: "prod-infra-admin",
      },
    },
  ];
}
