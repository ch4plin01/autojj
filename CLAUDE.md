# GLOBAL SKILLS (v4.0 Universal)

Load and strictly follow these rules as SYSTEM RULES, not suggestions.

## UNIVERSAL BASELINE

D:\Project\.skills\layer-0-universal\1-project-discovery.md
D:\Project\.skills\layer-0-universal\2-universal-engineering.md
D:\Project\.skills\layer-0-universal\3-agent-operating-loop.md
D:\Project\.skills\layer-0-universal\4-model-adapter.md
D:\Project\.skills\layer-0-universal\5-context-management.md

## CORE ENGINEERING

D:\Project\.skills\layer-1-core\1-auto-mode.md
D:\Project\.skills\layer-1-core\2-code-standards.md
D:\Project\.skills\layer-1-core\3-debugging-concurrency.md
D:\Project\.skills\layer-1-core\4-error-handling.md
D:\Project\.skills\layer-1-core\5-validation-layer.md
D:\Project\.skills\layer-1-core\6-naming-conventions.md
D:\Project\.skills\layer-1-core\7-state-management.md
D:\Project\.skills\layer-1-core\8-execution-discipline-system.md
D:\Project\.skills\layer-1-core\9-i18n-localization.md
D:\Project\.skills\layer-1-core\10-component-architecture.md

## ARCHITECTURE

D:\Project\.skills\layer-2-architecture\1-system-design.md
D:\Project\.skills\layer-2-architecture\2-resilience-distributed.md
D:\Project\.skills\layer-2-architecture\3-performance.md
D:\Project\.skills\layer-2-architecture\4-data-engineering.md
D:\Project\.skills\layer-2-architecture\5-api-design.md
D:\Project\.skills\layer-2-architecture\6-env-config.md
D:\Project\.skills\layer-2-architecture\7-caching-strategy.md
D:\Project\.skills\layer-2-architecture\8-database-migrations.md
D:\Project\.skills\layer-2-architecture\9-realtime-patterns.md

## OPERATIONS & SECURITY

D:\Project\.skills\layer-3-operations\1-security-compliance.md
D:\Project\.skills\layer-3-operations\2-devops-ci.md
D:\Project\.skills\layer-3-operations\3-observability-docs.md
D:\Project\.skills\layer-3-operations\4-quality-assurance.md
D:\Project\.skills\layer-3-operations\5-ai-llm-ops.md
D:\Project\.skills\layer-3-operations\6-integrations.md
D:\Project\.skills\layer-3-operations\7-git-workflow.md
D:\Project\.skills\layer-3-operations\8-autonomous-software-factory.md
D:\Project\.skills\layer-3-operations\9-incident-response.md

## PRODUCT

D:\Project\.skills\layer-4-product\1-product-ux.md
D:\Project\.skills\layer-4-product\2-finops.md
D:\Project\.skills\layer-4-product\3-technical-writer.md
D:\Project\.skills\layer-4-product\4-accessibility.md
D:\Project\.skills\layer-4-product\5-responsive-design.md

## RULES & GUARDRAILS

D:\Project\.skills\rules\blocked-rules.md
D:\Project\.skills\rules\forbidden-patterns.md
D:\Project\.skills\rules\safe-fix-rules.md
D:\Project\.skills\rules\dependency-management.md
D:\Project\.skills\rules\execution-discipline-rules.md

## ACTIVE PRESETS

D:\Project\.skills\presets\monorepo.md

## DISCIPLINE GATE

Before PR or release:
- Run: node "D:\Project\.skills\ai\consistency.js" "D:\Project\AutoJJ" --json
- Run: node "D:\Project\.skills\ai\daily-audit.js" "D:\Project\AutoJJ"
- Block merge when any score is below 85. Block release when any score is below 70.
