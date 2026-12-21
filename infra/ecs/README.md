# FinCore — AWS ECS (Fargate) Deployment Checklist

Replace `<AWS_ACCOUNT_ID>`, `<AWS_REGION>`, and `<PUBLIC_DOMAIN>` in the task definition JSON templates before registering them.

## 1. AWS Infrastructure Prerequisites

- **VPC**: Public subnets (ALB, NAT Gateway) and Private subnets (ECS tasks, RDS, ElastiCache).
- **RDS PostgreSQL 16**: Private subnet only (`Publicly accessible = No`), automated backups, encryption at rest, and run `CREATE EXTENSION IF NOT EXISTS vector;`.
- **ElastiCache Redis** (optional until multi-task scaling): Private subnet only with TLS (`rediss://`).
- **ECR Repositories** (enable scan-on-push):
  - `fincore-api`
  - `fincore-web`
  - `fincore-analytics`
- **CloudWatch Log Groups**:
  - `/ecs/fincore-api`, `/ecs/fincore-web`, `/ecs/fincore-analytics`, `/ecs/fincore-migrate`
- **Secrets Manager** (64-hex random values for signing secrets):
  - `fincore/prod/database_url`
  - `fincore/prod/redis_url`
  - `fincore/prod/jwt_access_secret`
  - `fincore/prod/jwt_refresh_secret`
  - `fincore/prod/payment_webhook_secret`
  - `fincore/prod/metrics_token`
- **IAM Roles**:
  - `fincore-ecs-execution-role`: `AmazonECSTaskExecutionRolePolicy` + `secretsmanager:GetSecretValue` for `fincore/prod/*`.
  - GitHub Actions OIDC deploy role (`AWS_DEPLOY_ROLE_ARN`): ECR push + ECS task/service update permissions.

## 2. ALB & Routing Rules (HTTPS via ACM)

- HTTP `:80` → redirect `301` to HTTPS `:443`.
- HTTPS `:443`:
  - Priority 10: `/metrics` → fixed `403` (never expose publicly).
  - Priority 20: `/api/v1/*`, `/health`, `/ready` → target group `fincore-api:4000` (health check path `/ready`, expects `200`).
  - Default: `/*` → target group `fincore-web:3000` (health check path `/`, expects `200`).
- Keep `fincore-analytics:8000` internal only via ECS Service Connect / Cloud Map (`analytics.fincore.local`).

## 3. GitHub Repository Variables & Secrets

Configure these in **Settings → Environments → staging / production** for `.github/workflows/cd-staging.yml`:

| Name | Type | Example |
|---|---|---|
| `AWS_DEPLOY_ROLE_ARN` | Secret | `arn:aws:iam::123456789012:role/fincore-github-deploy` |
| `AWS_REGION` | Variable | `us-east-1` |
| `ECS_CLUSTER` | Variable | `fincore-cluster` |
| `ECS_SUBNETS` | Variable | `subnet-aaa,subnet-bbb` |
| `ECS_SECURITY_GROUP` | Variable | `sg-123456` |
| `PUBLIC_DOMAIN` | Variable | `fincore.example.com` |
| `NEXT_PUBLIC_API_BASE_URL` | Variable | `https://fincore.example.com` |

## 4. Rollback

ECS keeps previous task definition revisions. To roll back immediately:

```bash
aws ecs update-service \
  --cluster fincore-cluster \
  --service fincore-api \
  --task-definition fincore-api:<PREVIOUS_REVISION>
```
