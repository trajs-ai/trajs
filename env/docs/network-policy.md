# Network policy

## Boat

Configurable items:

- `network.mode`: `open` (default), `deny` (no outbound at all, including raw TCP over IPv4 and IPv6), `allow` (only the entries in `network.allow`). Set at create (`boat new --network ...`) or with `boat network set` / `PUT /sandboxes/{id}/network`.
- `network.allow`: up to 100 entries, each a domain, a wildcard (`*.github.com`) or a public IP / CIDR range. A domain entry allows TCP 443 and 80 to that name; a wildcard matches the domain and every subdomain; an IP or CIDR allows all protocols and ports except TCP 25. Domain entries do not allow SSH or a database port unless its IP or CIDR is added.
- `inbound`: `boat-only` (optionally with `inboundAllow` addresses) stops code inside from making a port public.
- `httpsAllow` / `httpsAllowAdd`: limits managed port URLs to your reverse proxy's addresses or CIDRs.
- No outbound proxy setting.

Constraints:

- Outbound TCP port 25 is refused in every mode. Snapshots, restores, the boat API, the AI credentials proxy, `boat exec`, file transfers and public URLs keep working in every mode.
- A change on a running sandbox also closes open connections the new mode does not allow. The policy stays across stop, resume, host move, fork (a fork copies its source's policy) and saved snapshots (a sandbox from one starts with the policy the saved sandbox had).
- Changing a policy needs network controls ($500/month plan or a grandfathered account, else `403 plan_required`) and an API key with the `network.write` action (only `admin` and `evals` presets). Widening, keeping or removing a limit works on any plan.
- Rules added inside the sandbox with `ufw` / `iptables` are not kept by snapshots and can be removed by root; the network policy is enforced outside the sandbox.

## E2B

Configurable items:

- `allowInternetAccess` / `allow_internet_access`: boolean, default true; false is equivalent to `network.denyOut: ['0.0.0.0/0']`.
- `network.allowOut`: IP addresses, CIDR blocks and domain names.
- `network.denyOut`: IP addresses, CIDR blocks and domain names; all traffic is expressed as `0.0.0.0/0` (the SDK selector callback `({ allTraffic }) => [allTraffic]` is the recommended form).
- `network.allowPublicTraffic`, `network.exposeLocalhostPorts`: inbound exposure of the sandbox.
- `network.dnsServers`, `network.httpsPorts`, `network.maskRequestHost`.
- `network.egressProxy`: bring-your-own SOCKS5 proxy (`address`, `username`, `password`, optional `tls` with `caCert`).
- `PUT /sandboxes/{sandboxID}/network` replaces the policy on a running sandbox.

Constraints:

- Outbound internet is on by default; the BYOP proxy tunnels TCP only, filtering runs before the proxy, and egress fails closed if the proxy is unreachable.

## Daytona

Configurable items:

- v2 `network_policy.block_all`: boolean, deny all egress not explicitly allowed.
- v2 `network_policy.allow_domains`: up to 10 domains, with `*.daytona.io` wildcard form.
- v2 `network_policy.allow_cidrs`: allowed CIDR ranges.
- v2 `network_policy.outbound_proxy`: `url` (http or https) plus optional credentials secret (project secret holding `username:password`, needs an https URL); create time only.
- v0 `networkAllowList` (IPv4 CIDRs), `domainAllowList` (domains and wildcards), `networkBlockAll` (boolean).
- Ports API for inbound exposure.

Constraints:

- The v0 fields are mutually exclusive: at most one non-empty value, empty-string lists count as unset, a conflicting combination returns `400`.
- A domain allow list implies blocking all other egress, and a non-null domain list cannot be combined with `block_all: false`.
- Network limits are enforced outside the sandbox, per sandbox.
- Organization tier applies first: Tier 1 and 2 restrict network at the organization level and sandbox settings cannot override them; Tier 3 and 4 give full internet by default and a sandbox-level allow list or block-all is strict (essential services such as GitHub, npm and PyPI no longer bypass it).
- Updates apply asynchronously; the API reports `desired` and `applied` revisions with an ETag for conditional updates or reset. A sandbox installs dependencies with open egress and switches to block-all before untrusted code runs, staying in place.

## Modal

Configurable items:

- `block_network`: boolean, default false; blocks all outbound traffic for the sandbox's lifetime and is irrevocable.
- `outbound_policy`: an ordered list of `OutboundPolicy` routes, the last of which must be `OutboundRoute.any()` (allow) or `OutboundRoute.any().block()` (deny everything not matched). Route kinds: `OutboundRoute.tls(domains=[...])` allows TLS by SNI, `OutboundRoute.https(domains=[...], header_replacements=[...])` also verifies the `Host` header and can inject secrets without exposing them, `OutboundRoute.ip(cidrs=[...])` allows by address.
- `allow_tls_decryption`: boolean on `OutboundPolicy`, creation time only; required for `https()` routes and secret injection.
- `inbound_cidr_allowlist` and exposed ports (`encrypted_ports`, `h2_ports`, `unencrypted_ports`).
- `set_outbound_policy()` changes a running sandbox's policy, including one created without a policy. `outbound_cidr_allowlist`, `outbound_domain_allowlist` and `_experimental_outbound_policy` are deprecated in favor of `outbound_policy`.

Constraints:

- Default: outbound connections to any public IP, while private, link-local and other reserved ranges are dropped; no incoming connections.
- The first matching route handles the traffic and no later route has any effect. A policy ending in `.block()` filters DNS: names get NXDOMAIN unless a `tls` or `https` route matches.
- `*.example.com` does not match `example.com`; list both.

## Archil

Configurable items:

- `network.egress.default`: `allow` or `deny`; `deny` blocks all egress not explicitly allowed.
- `network.egress.allow` and `network.egress.deny`: lists of CIDRs or domains.
- `network.egress.drain_on_pause`: hostname selectors (e.g. `bedrock-runtime.*.amazonaws.com`).
- Per-host request rules: a `transform` that adds headers (credential brokering) and a `forward_url` (egress forwarding).
- Port exposure for inbound; ports and services are private until exposed.
- `PUT /api/sandboxes/{sid}/network` replaces the policy on a running sandbox; `GET` reads the committed policy.
- No separate outbound proxy field.

Constraints:

- An update applies to new connections only, leaves the previous policy unchanged on rejection, is retained across later stops and resumes, and returns `409` on a stopped sandbox or a concurrent policy change. Existing network sessions are not terminated.
- Domain rules match hostnames read from HTTP and TLS traffic on any port: SNI for HTTPS (traffic stays encrypted), `Host` header and URI authority for plain HTTP. Once a policy has a domain rule, connections without a hostname (SSH, databases) are blocked unless their IP or CIDR is allowed, even with `default: "allow"`. HTTP/3 is blocked when domain filters or `drain_on_pause` selectors are present.
- TLS is decrypted only for hosts that need request-level work (`transform`, `forward_url`, `drain_on_pause`); Archil then installs an egress CA into the sandbox and sets `SSL_CERT_FILE`, `REQUESTS_CA_BUNDLE`, `CURL_CA_BUNDLE` and AWS bundle variables.
- Plans: Developer, Team and Enterprise can set policies; a sandbox without a policy on those plans has unrestricted egress. On Free every sandbox uses a managed allow list (package registries, Git hosts, container registries, OS mirrors, model APIs) and custom policies return `403 sandbox_network_plan_required`.

## AgentENV

Configurable items:

- Node level: `[network.egress].always_denied_cidrs` in the server config, applied before any sandbox policy and not overridable by `allowOut`.
- Sandbox `allow_internet_access` (`allowInternetAccess` on cold start): boolean, default true; false rejects destinations not explicitly allowed.
- Sandbox `network.allowOut`: IPv4 CIDRs, IPs and domain patterns (exact and `*.example.com`).
- Sandbox `network.denyOut`: IPv4 CIDRs and IPs only; domains are not supported.
- Sandbox `network.allowPublicTraffic`: boolean, default true; false requires the traffic access token (`e2b-traffic-access-token`).
- No outbound proxy setting.

Constraints:

- Evaluation order: node deny, then `allowOut`, then `denyOut`, then `allow_internet_access`. `allowOut` overrides an overlapping user `denyOut` but not node-level internal/reserved denies.
- Domain names work only in `allowOut` and only for HTTP/HTTPS, through a per-sandbox-namespace transparent egress proxy that redirects ports 80 and 443 and reads the Host header and SNI. When `allowOut` contains a domain, also set `denyOut: ["0.0.0.0/0"]` to block everything else.
- Both warm starts (template or snapshot) and cold starts (OCI image) accept the network policy; it can be replaced later with an update request.
