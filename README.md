# Degen Pool

<!-- bright-builds-rules-readme-badges:begin -->

<!-- Managed upstream by bright-builds-rules. If this badge block needs a fix, open an upstream PR or issue instead of editing the downstream managed block. Keep repo-local README content outside this managed badge block. -->

[![GitHub Stars](https://img.shields.io/github/stars/bright-builds-llc/degen-pool-web)](https://github.com/bright-builds-llc/degen-pool-web)
[![License](https://img.shields.io/github/license/bright-builds-llc/degen-pool-web?style=flat-square)](./LICENSE)
[![TypeScript 5.9](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![SolidJS 1.9.21](https://img.shields.io/badge/SolidJS-1.9.21-2C4F7C?logo=solid&logoColor=white)](https://www.solidjs.com/)
[![Vite 8](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![Bright Builds: Rules](https://raw.githubusercontent.com/bright-builds-llc/bright-builds-rules/main/public/badges/bright-builds-rules-flat.svg)](https://github.com/bright-builds-llc/bright-builds-rules)

<!-- bright-builds-rules-readme-badges:end -->

[Open Degen Pool](https://degenpool.us/) · [Ambient display](https://degenpool.us/?view=ambient) · [Deployment history](https://github.com/bright-builds-llc/degen-pool-web/actions/workflows/site.yml)

**The dashboard uses synthetic data.** The browser simulates shares locally every 15 seconds. Mining is closed. The site collects no wallet information and has no access to a pool or miner.

Overview shows the estimated pool hashrate, a one-hour trend, workers, shares and the best difficulty since restart. Select **Ambient** for a large display, or **Activity** to filter and export the 36 most recent simulated shares. Tap a chart point or use the arrow keys to inspect it. Pause for a minute to see how the dashboard reports delayed data.

## The name

The second reading of **DE Gen** comes from **D**igital **E**nergy **Gen**erator. Michael Saylor's analogy of Bitcoin as digital energy inspired the wordplay. The name and interpretation are ours.

## Development

For variable-difficulty statistics, see the [ordinary pool dashboard](ORDINARY.md).

To observe real local work, follow the [isolated Hydrapool regtest guide](REGTEST.md). Use `bun run regtest:history` to browse the last seven days of saved local statistics without starting a miner. Both commands are separate from the synthetic build and release workflow.

Use Bun 1.4.2 and Google Chrome for the browser checks. Run `bun install --frozen-lockfile` and `bun run dev`, then visit [the local site](http://127.0.0.1:5187/). Run `bun run preview:offline` to create a standalone copy in `output/Degen-Pool.html`.

The SolidJS UI uses native controls, SVG and canvas. This keeps the interactive chart and illustration self-contained. The application is [MIT licensed](LICENSE). The build embeds notices for dependencies and the Inter and Space Grotesk fonts.

The orange background follows the current five-minute estimate in every view. Its speed and glow ease toward each reading, with the response capped outside 115–160 TH/s for the synthetic feed. Pausing freezes the artwork. With reduced motion enabled, only the brightness updates.

The five-minute estimate and one-hour trend use the sum of the assigned difficulty of accepted shares multiplied by 2³² and divided by elapsed seconds. The simulation uses difficulty 131,072. The long views sample those windows at wider intervals. Worker counts and the best share since restart are illustrative.

## Publishing

The [Dashboard workflow](.github/workflows/site.yml) verifies formatting, lint, types, unit tests, Bright Builds checks, production build and browser behavior on pull requests and main pushes. Run `bun run build` before `bun run smoke`. A passing push to `main` publishes the tested artifact automatically. Superseded builds skip publication. A manual run against main can retry the current release.

The publish job uses short-lived GitHub OIDC credentials. It uploads content-addressed assets to private, versioned S3 storage, verifies them through CloudFront, replaces the HTML last and compares the public response against the artifact. HTML must revalidate. Prior assets remain available to old pages. To roll back, revert the faulty change on main and verify the next run and the commit shown in the footer.

The [CloudFormation stack](infra/site.yml) owns only this website. It uses the existing GitHub identity provider in the AWS account. The stack is called `degen-pool-web` in `us-east-2`. Provisioning is separate from web releases. For an infrastructure change, review the CloudFormation change set before applying it. The parameter `GitHubSubject` is the immutable `sub_claim_prefix` returned by GitHub's repository OIDC customization endpoint. The trust policy appends the main branch ref. Keep the stack outputs `DeployRole` and `SiteBucket` in the GitHub Actions secrets `AWS_DEPLOY_ROLE_ARN` and `SITE_BUCKET`. Set the repository variable `SITE_URL` to the `SiteUrl` output without a trailing slash.

### Domain and HTTPS

Use [degenpool.us](https://degenpool.us/) as the primary address. The same CloudFront distribution also accepts `www.degenpool.us`. Both names have IPv4 and IPv6 aliases and redirect HTTP to HTTPS. The `DistributionUrl` output preserves the original CloudFront address for diagnostics.

Keep the registrar-owned Route 53 zone separate from web releases. Pass its ID as `PublicZone` to both stacks. Deploy the [certificate stack](infra/certificate.yml) as `degen-pool-web-certificate` in `us-east-1` first. Wait for issuance and keep the DNS validation records for renewal. Pass the `CertificateArn` output to the website stack in `us-east-2`. Check both hostnames and the Ambient link before changing the deployment URL. A site deployment never changes registration or DNS.
