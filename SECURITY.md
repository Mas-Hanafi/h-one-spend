# Security Policy

## Supported Versions

Security fixes are applied to the `main` branch.

## Reporting a Vulnerability

If you discover a security issue (RLS bypass, Segregation of Duties bypass, authentication flaw, or attachment upload vulnerability), please do **not** open a public issue with exploit details.

Instead, report it privately via GitHub Security Advisories or contact the maintainer through https://infowisata.id/contact/. Include reproduction steps and affected endpoints or SQL policies.

## Built-In Security Controls

- PostgreSQL 18 fail-closed Row-Level Security (`FORCE ROW LEVEL SECURITY`) across 91 tenant tables.
- Server-side Segregation of Duties (SoD) enforcement (`403` on PR self-approval, auditor mutations, cross-vendor access, and unverified vendor payments).
- AES-256-GCM encryption at rest for vendor bank accounts with masked UI output (`****XXXX`).
- Strict upload allowlist (`PDF`, `PNG`, `JPEG`, `WEBP`, max 3 MB) rejecting SVG XSS and path traversal.
- Immutable posted GL journals enforced via PostgreSQL trigger.
