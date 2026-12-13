# Database schema

This document describes the PostgreSQL data model managed by Prisma. The source of truth is [`server/prisma/schema.prisma`](server/prisma/schema.prisma); update this document whenever a schema or migration change affects tables, columns, relationships, or enums.

## Relationships

```mermaid
erDiagram
    TREASURY_PRODUCTS o|--o{ INVESTMENTS : "catalog product"
    INVESTMENTS ||--o{ ORDERS : has
    INVESTMENTS ||--o{ COMMENTS : has
    ADMIN_USERS ||--o{ ADMIN_SESSIONS : has
    ADMIN_USERS ||--o{ BUDGETS : owns
    BUDGETS ||--o{ BUDGET_ITEMS : contains
    CONCURSO_SEARCH_RUNS ||--o{ CONCURSO_SEARCH_SOURCE_LOGS : records
    PROMOTION_WATCHES ||--o{ PROMOTION_PRICE_CHECKS : records

    TREASURY_PRODUCTS {
        uuid id PK
        string name UK
        string slug UK
        datetime createdAt
    }
    INVESTMENTS {
        uuid id PK
        string ticker UK
        AssetType type
        string sector "nullable"
        datetime archivedAt "nullable"
        decimal targetSellPrice "nullable"
        decimal targetBuyPrice "nullable"
        decimal targetBuyQuantity "nullable"
        decimal targetSellQuantity "nullable"
        int recommendation "nullable"
        decimal currentValue "nullable"
        varchar displayName "nullable"
        FixedIncomeType fixedIncomeType "nullable"
        uuid treasuryProductId FK "nullable"
        datetime createdAt
        datetime updatedAt
    }
    ORDERS {
        uuid id PK
        uuid investmentId FK
        OrderType type
        decimal quantity
        decimal price
        date orderDate
        decimal contractedRate "nullable"
        varchar code "nullable"
        date maturityDate "nullable"
        decimal averagePriceAtSell "nullable"
        datetime createdAt
        datetime updatedAt
    }
    COMMENTS {
        uuid id PK
        uuid investmentId FK
        string content
        datetime createdAt
        datetime updatedAt
    }
    PORTFOLIO_COMMENTS {
        uuid id PK
        string content
        datetime createdAt
        datetime updatedAt
    }
    BILLS {
        uuid id PK
        decimal amount
        BillType type
        varchar detail "nullable"
        date billDate
        BillPayer paidBy "nullable"
        BillPayer responsibleBy "nullable"
        boolean isPaid
        datetime createdAt
    }
    BILL_MONTH_SETTLEMENTS {
        varchar month PK
        boolean settlementPaid
        datetime updatedAt
    }
    ADMIN_USERS {
        uuid id PK
        string username UK
        string passwordHash
        AppPermission permissions "array"
        datetime createdAt
        datetime updatedAt
    }
    ADMIN_SESSIONS {
        uuid id PK
        string token UK
        uuid adminId FK
        datetime expiresAt
        datetime createdAt
    }
    BUDGETS {
        uuid id PK
        string name
        uuid ownerId FK
        datetime createdAt
    }
    BUDGET_ITEMS {
        uuid id PK
        uuid budgetId FK
        decimal value
        date itemDate
        varchar description "nullable"
        varchar additionalInfo "nullable"
        boolean isPaid
        datetime createdAt
        datetime updatedAt
    }
    CONCURSOS {
        uuid id PK
        varchar fingerprint UK
        varchar title
        varchar organization
        varchar banca "nullable"
        ConcursoStatus status
        ConcursoLocationScope locationScope
        varchar city "nullable"
        varchar state "nullable"
        ConcursoWorkMode workMode
        string roles "array"
        varchar educationRequirement "nullable"
        boolean acceptsSistemasInformacao
        varchar salaryText "nullable"
        varchar vacanciesText "nullable"
        date registrationStart "nullable"
        date registrationEnd "nullable"
        varchar sourceName
        varchar sourceUrl
        varchar editalUrl "nullable"
        varchar aiSummary "nullable"
        varchar aiConfidence "nullable"
        datetime firstSeenAt
        datetime lastSeenAt
        int missedFullRunsCount
        datetime closedAt "nullable"
        datetime notifiedOpenAt "nullable"
        datetime notifiedUpcomingAt "nullable"
        boolean isFavorite
        boolean isDismissed
        varchar notes "nullable"
        datetime createdAt
        datetime updatedAt
    }
    CONCURSO_SEARCH_RUNS {
        uuid id PK
        ConcursoRunTrigger trigger
        ConcursoRunStatus status
        datetime startedAt
        datetime finishedAt "nullable"
        int sourcesCheckedCount
        int sourcesSucceededCount
        int itemsScrapedCount
        int candidatesEvaluatedCount
        int newFoundCount
        int reopenedOrOpenedCount
        int closedCount
        varchar aiProvider "nullable"
        varchar aiModel "nullable"
        ConcursoAiStatus aiStatus
        varchar aiErrorMessage "nullable"
        string limitations "array"
        varchar errorMessage "nullable"
        boolean telegramNotified
        varchar telegramError "nullable"
        datetime createdAt
        datetime updatedAt
    }
    CONCURSO_SEARCH_SOURCE_LOGS {
        uuid id PK
        uuid runId FK
        varchar sourceKey
        varchar sourceName
        varchar sourceUrl
        ConcursoSourceStatus status
        int httpStatus "nullable"
        int itemsScraped
        int candidatesMatched
        int detailPagesFetched
        int detailPagesFailed
        int durationMs
        varchar warningMessage "nullable"
        varchar errorMessage "nullable"
        datetime createdAt
    }
    PROMOTION_WATCHES {
        uuid id PK
        varchar name
        varchar url
        PromotionStore store
        varchar externalId "nullable"
        decimal targetPrice
        decimal currentPrice "nullable"
        decimal lowestPrice "nullable"
        datetime lowestPriceAt "nullable"
        datetime lastCheckedAt "nullable"
        PromotionFetchStatus lastFetchStatus
        varchar lastFetchProvider "nullable"
        varchar lastFetchError "nullable"
        decimal lastAlertedPrice "nullable"
        datetime lastAlertedAt "nullable"
        varchar notes "nullable"
        PromotionStatus status
        datetime boughtAt "nullable"
        decimal boughtPrice "nullable"
        datetime archivedAt "nullable"
        datetime createdAt
        datetime updatedAt
    }
    PROMOTION_PRICE_CHECKS {
        uuid id PK
        uuid watchId FK
        decimal price "nullable"
        PromotionFetchStatus status
        varchar provider
        varchar errorMessage "nullable"
        datetime checkedAt
    }
```

`UK` marks a unique column, `PK` a primary key, and `FK` a foreign key. `nullable` marks optional columns. Prisma model names are mapped to the lowercase table names shown in the diagram.

## Columns

`String @id @default(uuid())` fields are UUIDs in PostgreSQL. `DateTime` fields use PostgreSQL timestamps unless noted as `@db.Date`. Decimal columns below use `NUMERIC(precision, scale)`.

### `treasury_products` (`TreasuryProduct`)

| Column | PostgreSQL type | Constraints and behavior |
|---|---|---|
| `id` | UUID | Primary key; generated UUID |
| `name` | TEXT | Required; unique |
| `slug` | TEXT | Required; unique |
| `createdAt` | TIMESTAMP | Required; defaults to current time |

### `investments` (`Investment`)

| Column | PostgreSQL type | Constraints and behavior |
|---|---|---|
| `id` | UUID | Primary key; generated UUID |
| `ticker` | TEXT | Required; unique |
| `type` | `AssetType` | Required; defaults to `STOCK` |
| `sector` | TEXT | Nullable |
| `archivedAt` | TIMESTAMP | Nullable |
| `targetSellPrice` | NUMERIC(18, 8) | Nullable |
| `targetBuyPrice` | NUMERIC(18, 8) | Nullable |
| `targetBuyQuantity` | NUMERIC(18, 8) | Nullable |
| `targetSellQuantity` | NUMERIC(18, 8) | Nullable |
| `recommendation` | INTEGER | Nullable |
| `currentValue` | NUMERIC(18, 8) | Nullable; unit price for `TREASURY`/`DEBENTURE`, total current value for `CDB`/`LCI`/`LCA` |
| `displayName` | VARCHAR(120) | Nullable; human-readable name for `FIXED_INCOME` investments |
| `fixedIncomeType` | `FixedIncomeType` | Nullable; subtype for `FIXED_INCOME` investments |
| `treasuryProductId` | UUID | Nullable foreign key to `treasury_products.id` |
| `createdAt` | TIMESTAMP | Required; defaults to current time |
| `updatedAt` | TIMESTAMP | Required; maintained by Prisma on update |

### `orders` (`Order`)

| Column | PostgreSQL type | Constraints and behavior |
|---|---|---|
| `id` | UUID | Primary key; generated UUID |
| `investmentId` | UUID | Required foreign key to `investments.id`; delete restricted |
| `type` | `OrderType` | Required |
| `quantity` | NUMERIC(18, 8) | Required |
| `price` | NUMERIC(18, 8) | Required |
| `orderDate` | DATE | Required |
| `contractedRate` | NUMERIC(5, 2) | Nullable |
| `code` | VARCHAR(50) | Nullable; optional contract / B3 code (e.g. `CDB52675207`, `PETR17`) |
| `maturityDate` | DATE | Nullable; optional maturity date per order tranche |
| `averagePriceAtSell` | NUMERIC(18, 8) | Nullable |
| `createdAt` | TIMESTAMP | Required; defaults to current time |
| `updatedAt` | TIMESTAMP | Required; maintained by Prisma on update |

### `comments` (`Comment`)

| Column | PostgreSQL type | Constraints and behavior |
|---|---|---|
| `id` | UUID | Primary key; generated UUID |
| `investmentId` | UUID | Required foreign key to `investments.id`; delete restricted |
| `content` | TEXT | Required |
| `createdAt` | TIMESTAMP | Required; defaults to current time |
| `updatedAt` | TIMESTAMP | Required; maintained by Prisma on update |

### `portfolio_comments` (`PortfolioComment`)

| Column | PostgreSQL type | Constraints and behavior |
|---|---|---|
| `id` | UUID | Primary key; generated UUID |
| `content` | TEXT | Required; 1–10000 characters |
| `createdAt` | TIMESTAMP | Required; defaults to current time |
| `updatedAt` | TIMESTAMP | Required; maintained by Prisma on update |

### `bills` (`Bill`)

| Column | PostgreSQL type | Constraints and behavior |
|---|---|---|
| `id` | UUID | Primary key; generated UUID |
| `amount` | NUMERIC(18, 2) | Required |
| `type` | `BillType` | Required; defaults to `OTHER` |
| `detail` | VARCHAR(500) | Nullable |
| `billDate` | DATE | Required; index with `createdAt` |
| `paidBy` | `BillPayer` | Nullable |
| `responsibleBy` | `BillPayer` | Nullable |
| `isPaid` | BOOLEAN | Required; defaults to `false` |
| `createdAt` | TIMESTAMP | Required; defaults to current time; index with `billDate` |
| `updatedAt` | TIMESTAMP | Required; maintained by Prisma on update; initialized from `createdAt` for existing bills |

### `bill_month_settlements` (`BillMonthSettlement`)

| Column | PostgreSQL type | Constraints and behavior |
|---|---|---|
| `month` | VARCHAR(7) | Primary key; month in `YYYY-MM` format |
| `settlementPaid` | BOOLEAN | Required; defaults to `false` |
| `updatedAt` | TIMESTAMP | Required; maintained by Prisma on update |

### `admin_users` (`AdminUser`)

| Column | PostgreSQL type | Constraints and behavior |
|---|---|---|
| `id` | UUID | Primary key; generated UUID |
| `username` | TEXT | Required; unique |
| `passwordHash` | TEXT | Required; stores password hash |
| `permissions` | `AppPermission[]` | Required enum array; defaults to `[INVESTMENTS]` |
| `createdAt` | TIMESTAMP | Required; defaults to current time |
| `updatedAt` | TIMESTAMP | Required; maintained by Prisma on update |

### `admin_sessions` (`AdminSession`)

| Column | PostgreSQL type | Constraints and behavior |
|---|---|---|
| `id` | UUID | Primary key; generated UUID |
| `token` | TEXT | Required; unique |
| `adminId` | UUID | Required foreign key to `admin_users.id`; cascades on user deletion |
| `expiresAt` | TIMESTAMP | Required; indexed |
| `createdAt` | TIMESTAMP | Required; defaults to current time |

`admin_sessions.token` also has an explicit index in addition to its unique constraint. `bills` has a composite index on (`billDate`, `createdAt`).

### `budgets` (`Budget`)

| Column | PostgreSQL type | Constraints and behavior |
|---|---|---|
| `id` | UUID | Primary key; generated UUID |
| `name` | VARCHAR(200) | Required |
| `ownerId` | UUID | Required foreign key to `admin_users.id`; cascades on owner deletion |
| `createdAt` | TIMESTAMP | Required; defaults to current time |

The table has an index on (`ownerId`, `createdAt`) for owner-scoped budget listing.

### `budget_items` (`BudgetItem`)

| Column | PostgreSQL type | Constraints and behavior |
|---|---|---|
| `id` | UUID | Primary key; generated UUID |
| `budgetId` | UUID | Required foreign key to `budgets.id`; cascades on budget deletion |
| `value` | NUMERIC(18, 2) | Required; signed amount |
| `itemDate` | DATE | Required |
| `description` | VARCHAR(500) | Nullable |
| `additionalInfo` | VARCHAR(2000) | Nullable |
| `isPaid` | BOOLEAN | Required; defaults to `false` |
| `createdAt` | TIMESTAMP | Required; defaults to current time |
| `updatedAt` | TIMESTAMP | Required; maintained by Prisma on update |

The table has an index on (`budgetId`, `itemDate`, `createdAt`) for listing a budget's items.

### `concursos` (`Concurso`)

| Column | PostgreSQL type | Constraints and behavior |
|---|---|---|
| `id` | UUID | Primary key; generated UUID |
| `fingerprint` | VARCHAR(255) | Required; unique deduplication key across portals |
| `title` | VARCHAR(300) | Required |
| `organization` | VARCHAR(200) | Required |
| `banca` | VARCHAR(120) | Nullable |
| `status` | `ConcursoStatus` | Required; defaults to `OPEN` |
| `locationScope` | `ConcursoLocationScope` | Required (`SANTA_CATARINA`, `REMOTE`, or `NACIONAL`) |
| `city` | VARCHAR(120) | Nullable |
| `state` | VARCHAR(10) | Nullable |
| `workMode` | `ConcursoWorkMode` | Required; defaults to `UNSPECIFIED` |
| `roles` | TEXT[] | Required; defaults to empty array |
| `educationRequirement` | VARCHAR(300) | Nullable |
| `acceptsSistemasInformacao` | BOOLEAN | Required; defaults to `true` |
| `salaryText` | VARCHAR(120) | Nullable |
| `vacanciesText` | VARCHAR(120) | Nullable |
| `registrationStart` | DATE | Nullable |
| `registrationEnd` | DATE | Nullable |
| `sourceName` | VARCHAR(100) | Required |
| `sourceUrl` | VARCHAR(1000) | Required |
| `editalUrl` | VARCHAR(1000) | Nullable |
| `aiSummary` | VARCHAR(2000) | Nullable |
| `aiConfidence` | VARCHAR(20) | Nullable (`HIGH`, `MEDIUM`, `LOW`, or `KEYWORD_ONLY`) |
| `firstSeenAt` | TIMESTAMP | Required; defaults to current time; indexed |
| `lastSeenAt` | TIMESTAMP | Required; defaults to current time |
| `missedFullRunsCount` | INTEGER | Required; defaults to `0` |
| `closedAt` | TIMESTAMP | Nullable |
| `notifiedOpenAt` | TIMESTAMP | Nullable |
| `notifiedUpcomingAt` | TIMESTAMP | Nullable |
| `isFavorite` | BOOLEAN | Required; defaults to `false` |
| `isDismissed` | BOOLEAN | Required; defaults to `false` |
| `notes` | VARCHAR(2000) | Nullable |
| `createdAt` | TIMESTAMP | Required; defaults to current time |
| `updatedAt` | TIMESTAMP | Required; maintained by Prisma on update |

The table has indexes on (`status`, `isDismissed`, `registrationEnd`) and (`firstSeenAt`).

### `concurso_search_runs` (`ConcursoSearchRun`)

| Column | PostgreSQL type | Constraints and behavior |
|---|---|---|
| `id` | UUID | Primary key; generated UUID |
| `trigger` | `ConcursoRunTrigger` | Required |
| `status` | `ConcursoRunStatus` | Required; defaults to `RUNNING` |
| `startedAt` | TIMESTAMP | Required; defaults to current time; indexed |
| `finishedAt` | TIMESTAMP | Nullable |
| `sourcesCheckedCount` | INTEGER | Required; defaults to `0` |
| `sourcesSucceededCount` | INTEGER | Required; defaults to `0` |
| `itemsScrapedCount` | INTEGER | Required; defaults to `0` |
| `candidatesEvaluatedCount` | INTEGER | Required; defaults to `0` |
| `newFoundCount` | INTEGER | Required; defaults to `0` |
| `reopenedOrOpenedCount` | INTEGER | Required; defaults to `0` |
| `closedCount` | INTEGER | Required; defaults to `0` |
| `aiProvider` | VARCHAR(50) | Nullable |
| `aiModel` | VARCHAR(150) | Nullable |
| `aiStatus` | `ConcursoAiStatus` | Required; defaults to `SKIPPED` |
| `aiErrorMessage` | VARCHAR(1000) | Nullable |
| `limitations` | TEXT[] | Required; defaults to empty array |
| `errorMessage` | VARCHAR(1000) | Nullable |
| `telegramNotified` | BOOLEAN | Required; defaults to `false` |
| `telegramError` | VARCHAR(500) | Nullable |
| `createdAt` | TIMESTAMP | Required; defaults to current time |
| `updatedAt` | TIMESTAMP | Required; maintained by Prisma on update |

### `concurso_search_source_logs` (`ConcursoSearchSourceLog`)

| Column | PostgreSQL type | Constraints and behavior |
|---|---|---|
| `id` | UUID | Primary key; generated UUID |
| `runId` | UUID | Required foreign key to `concurso_search_runs.id`; cascades on run deletion |
| `sourceKey` | VARCHAR(80) | Required |
| `sourceName` | VARCHAR(150) | Required |
| `sourceUrl` | VARCHAR(500) | Required |
| `status` | `ConcursoSourceStatus` | Required |
| `httpStatus` | INTEGER | Nullable |
| `itemsScraped` | INTEGER | Required; defaults to `0` |
| `candidatesMatched` | INTEGER | Required; defaults to `0` |
| `detailPagesFetched` | INTEGER | Required; defaults to `0` |
| `detailPagesFailed` | INTEGER | Required; defaults to `0` |
| `durationMs` | INTEGER | Required; defaults to `0` |
| `warningMessage` | VARCHAR(500) | Nullable |
| `errorMessage` | VARCHAR(500) | Nullable |
| `createdAt` | TIMESTAMP | Required; defaults to current time |

The table has a composite index on (`runId`, `sourceKey`).

### `promotion_watches` (`PromotionWatch`)

| Column | PostgreSQL type | Constraints and behavior |
|---|---|---|
| `id` | UUID | Primary key; generated UUID |
| `name` | VARCHAR(200) | Required; user-provided product title |
| `url` | VARCHAR(2048) | Required; direct public HTTP/HTTPS product URL |
| `store` | `PromotionStore` | Required; auto-detected (`AMAZON_BR`, `MAGALU`, or `OTHER`) |
| `externalId` | VARCHAR(100) | Nullable; extracted Amazon ASIN or Magalu product code |
| `targetPrice` | NUMERIC(18, 2) | Required; positive target price in BRL |
| `currentPrice` | NUMERIC(18, 2) | Nullable; latest successfully fetched price |
| `lowestPrice` | NUMERIC(18, 2) | Nullable; lowest price observed across checks |
| `lowestPriceAt` | TIMESTAMP | Nullable; timestamp of `lowestPrice` |
| `lastCheckedAt` | TIMESTAMP | Nullable; timestamp of most recent check attempt |
| `lastFetchStatus` | `PromotionFetchStatus` | Required; defaults to `NEVER_CHECKED` |
| `lastFetchProvider` | VARCHAR(50) | Nullable; e.g. `direct`, `serpapi`, `scraperapi` |
| `lastFetchError` | VARCHAR(500) | Nullable; sanitized human-readable status/error note |
| `lastAlertedPrice` | NUMERIC(18, 2) | Nullable; smart cooldown price from last delivered alert |
| `lastAlertedAt` | TIMESTAMP | Nullable; timestamp of last delivered alert |
| `notes` | VARCHAR(1000) | Nullable |
| `status` | `PromotionStatus` | Required; defaults to `ACTIVE` |
| `boughtAt` | TIMESTAMP | Nullable |
| `boughtPrice` | NUMERIC(18, 2) | Nullable |
| `archivedAt` | TIMESTAMP | Nullable |
| `createdAt` | TIMESTAMP | Required; defaults to current time |
| `updatedAt` | TIMESTAMP | Required; maintained by Prisma on update |

The table has a composite index on (`status`, `createdAt`).

### `promotion_price_checks` (`PromotionPriceCheck`)

| Column | PostgreSQL type | Constraints and behavior |
|---|---|---|
| `id` | UUID | Primary key; generated UUID |
| `watchId` | UUID | Required foreign key to `promotion_watches.id`; cascades on watch deletion |
| `price` | NUMERIC(18, 2) | Nullable; fetched price when `status` is `OK` |
| `status` | `PromotionFetchStatus` | Required |
| `provider` | VARCHAR(50) | Required; source used (`direct`, `serpapi`, `scraperapi`) |
| `errorMessage` | VARCHAR(500) | Nullable |
| `checkedAt` | TIMESTAMP | Required; defaults to current time |

The table has a composite index on (`watchId`, `checkedAt`).

## Enums

| Enum | Values |
|---|---|
| `AssetType` | `STOCK`, `TREASURY`, `FIXED_INCOME` |
| `FixedIncomeType` | `CDB`, `LCI`, `LCA`, `DEBENTURE` |
| `OrderType` | `BUY`, `SELL`, `BONUS`, `SPLIT` |
| `BillPayer` | `HENRIQUE`, `AMANDA` |
| `BillType` | `INTERNET`, `CLEANING`, `CONDOMINIO`, `ENERGY`, `CARD`, `OTHER`, `RECEIVED` |
| `AppPermission` | `INVESTMENTS`, `BILLS_CONTROL`, `BUDGET`, `ADMIN`, `CONCURSOS`, `PROMOTIONS` |
| `ConcursoStatus` | `OPEN`, `UPCOMING`, `CLOSED` |
| `ConcursoLocationScope` | `SANTA_CATARINA`, `REMOTE`, `NACIONAL` |
| `ConcursoWorkMode` | `IN_PERSON`, `HYBRID`, `REMOTE`, `UNSPECIFIED` |
| `ConcursoRunTrigger` | `SCHEDULED`, `MANUAL_UI`, `TELEGRAM` |
| `ConcursoRunStatus` | `RUNNING`, `SUCCESS`, `PARTIAL`, `FAILED` |
| `ConcursoAiStatus` | `OK`, `PARTIAL`, `FAILED`, `SKIPPED` |
| `ConcursoSourceStatus` | `OK`, `WARNING`, `ERROR` |
| `PromotionStore` | `AMAZON_BR`, `MAGALU`, `OTHER` |
| `PromotionStatus` | `ACTIVE`, `BOUGHT`, `ARCHIVED` |
| `PromotionFetchStatus` | `NEVER_CHECKED`, `OK`, `OUT_OF_STOCK`, `BLOCKED`, `ERROR` |

## Updating this reference

When a Prisma model, field, relation, index, or enum changes, update this file in the same change. Check the migration as well as `schema.prisma` so the reference reflects the database change that will be applied.
