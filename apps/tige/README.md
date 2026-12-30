# Tige on Grok Build

Publish `apps/tige`, not the repository root. The root is the existing photography portfolio application.

Run `npm ci && npm run build:tige-host` at the repository root to regenerate `public/` here from the shared Tige source. Commit the generated snapshot with its source changes before submitting a publish. In this directory, `npm run build` checks the self-contained snapshot and serves it from `public/` via the hosting configuration.

This shareable storefront is explicitly a browser-only demo. It uses fictional account and delivery data, prices the catalog locally, and keeps demo history and reminder choices in the browser tab. It does not collect real addresses, phone numbers, passwords or payment details on a server. It does not expose the CRM, private photos or integration endpoints. The full Node demo and the portfolio continue to run separately. No secrets or database are needed for this storefront snapshot.
