# Documentation

## Current

| Document | Covers |
| --- | --- |
| [redesign.md](./redesign.md) | Visual style, Home Layout canvas, schema 16, nameplate scanning, browser checks |
| [tablet-application-architecture.md](./tablet-application-architecture.md) | Required layout, navigation, field entry and measurement display rules |
| [home-layout-3d.md](./home-layout-3d.md) | 3D views, framing and insulation, drawing tools |
| [phase-11-hvac-zones.md](./phase-11-hvac-zones.md) | HVAC zones shared with Home Layout, load allocation |
| [phase-5c-measurement-bridge.md](./phase-5c-measurement-bridge.md) | Measurements derived from Home Layout, overrides |
| [review-completion.md](./review-completion.md) | Completion policy, findings, local completion |
| [phase-10-audit-reports.md](./phase-10-audit-reports.md) | PDF assessment report |
| [phase-1a-foundation.md](./phase-1a-foundation.md) | Audit domain and storage contract (schema numbers there are historical) |
| [company-administration-architecture.md](./company-administration-architecture.md) | Field ownership today, and future multi-company design |

The current audit schema is defined in `src/domain/audit/model.ts`.

## History

The other `phase-*.md` files record what was built and verified at the time. Their
visual descriptions, version numbers and status lines are out of date. Where they
disagree with the documents above or the code, the code and current documents apply.
