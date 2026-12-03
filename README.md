# ReaperGraph — AWS Orphaned Resource Lineage & Safe Garbage Collector

ReaperGraph discovers silent, billable AWS "zombie" resources left behind when parent services (EKS, SageMaker, CloudFormation, EC2) are deleted, reconstructs parent-to-child lineage via AWS tags and CloudTrail creation windows, scores blast-radius safety, and executes dependency-ordered cleanup with Dry-Run and Snapshot-first guardrails.

## Quick Start

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser. Out-of-the-box, ReaperGraph boots into **Chaos Sandbox (Demo Mode)** with 16 interconnected resources across `us-east-1` and `ap-south-1`.

## Live AWS Account Mode

Either click **Connect Live AWS** in the header (credentials stay strictly in server RAM for the active session and are never logged or written to disk) or copy `.env.example` to `.env.local` and supply standard AWS credentials.
