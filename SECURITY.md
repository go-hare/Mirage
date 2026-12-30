# Security Policy

## Security Architecture & Trust Boundaries

Mirage is designed as a **local-first** desktop application:

- **Zero Cloud Sync**: Mirage stores profiles, subscriptions, and proxy settings strictly on the device. Browsing contacts only the selected sites and proxy. Connected AI clients handle page data according to their own configuration.
- **Credential Protection**: Proxy configurations, subscription URLs, and automation tokens are encrypted with OS-backed Electron `safeStorage`. Plaintext fallback is rejected when OS secure storage is unavailable.
- **Fail-Closed Proxy Isolation**: Managed and manual proxy profiles disable QUIC (`--disable-quic`), lock WebRTC non-proxied UDP policies (via CLI flags and Chromium `Preferences`), preserve `--proxy-bypass-list=<-loopback>`, force remote DNS resolution, and reject `direct` proxy fallbacks.
- **Log Redaction**: Application logs and proxy logs redact credentials, tokens, URLs with embedded secrets, and query parameters before entering in-memory buffers or daily audit files.

## Supply-Chain Verification for Third-Party Components

- **Bundled `sing-box` Core**: Mirage does **not** commit binary executables to source control. During packaging, `scripts/prepare-singbox.js` downloads `SagerNet/sing-box` 1.14.4 over HTTPS, verifies its official SHA-256 digest, and bundles it under `resources/sing-box`.
- **On-Demand Browser Kernels**: `fingerprint-chromium` 148 and optional `Camoufox` 159 are downloaded on demand inside **Settings → Components**:
  1. **Official GitHub Allowlist**: Automated downloads strictly enforce HTTPS and allow only official GitHub hosts (`github.com`, `api.github.com`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com`) across redirects.
  2. **Mandatory SHA-256 Integrity Check**: Every download is verified against its official GitHub Release `sha256` digest before extraction; any mismatch aborts installation and removes temporary files.
  3. **Local Import Option**: Users who prefer independent build provenance can compile components from source and import them locally.

## Dual Native Anti-Fingerprint Engines

- **`fingerprint-chromium` 148 (Primary)**: Intended for multi-account anti-correlation workflows with deterministic C++ hardware noise, zero JS prototype hooks, and zero extensions. Prefer releases marked **Source Auditable** and monitor outbound hostnames via the built-in proxy log dock.
- **`Camoufox` 159 (Firefox · Optional)**: Official Camoucat release for cross-engine isolation outside Chromium. Installed only when explicitly requested by the user (~1.29 GB).

## Local Automation & MCP Control-Plane Boundary

- The local Guarded CDP endpoint, REST API, and MCP server are **disabled by default**.
- When enabled, the server binds strictly to loopback (`127.0.0.1`, default port `18922`), requires `mr_live_` token authentication, validates `Host` against an explicit loopback allowlist, rejects all requests carrying a browser `Origin` header (`403`) to prevent cross-site requests and DNS rebinding, hides internal browser debug ports, blocks incognito context creation, enforces atomic single-owner locking (`409 PROFILE_BUSY`), and drops active CDP connections immediately if a bound proxy stops.

## Reporting a Vulnerability

If you discover a security issue (such as an IP/DNS/WebRTC leak, credential exposure, or download verification bypass):

- Avoid posting exploitable details publicly before a fix is available.
- Open a private security advisory via GitHub Security Advisories on this repository, or report reproducible non-sensitive findings via [GitHub Issues](https://github.com/go-hare/Mirage/issues).
