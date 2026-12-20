---
date: 2026-11-11T00:00:00.000Z
category: vulnerability
title: Wednesday, November 11, 2026 Security Releases
slug: november-2026-security-releases
layout: blog-post
author: The Node.js Project
---

# Security releases available

Updates are now available for the 26.x, 24.x, 22.x Node.js release lines for the
following issues.

## Patched vulnerabilities

This security release includes the following dependency updates to address public vulnerabilities:

- llhttp on 22.x, 24.x, 26.x
- undici on 24.x, 26.x
- sqlite on 22.x, 24.x

### HTTP/2: remote abort, `CHECK_EQ(current_nghttp2_memory_, 0)` in `~Http2Session()` (CVE-2026-123863) - (high)

A reachable assertion in Node.js HTTP/2 session teardown lets any unauthenticated
client abort the server, over both TLS and cleartext. A client can arrange for an
Http2Stream that still holds nghttp2-allocated header buffers to outlive its
session: the stream is removed from the session's stream set but never detached,
so when `~Http2Session()` runs the memory accounting is nonzero and the
`CHECK_EQ(current_nghttp2_memory_, 0)` assertion fails, terminating the process.
The trigger needs only a default http2 server whose handler responds before the
request body has ended, which is typical. It is a variant of CVE-2024-27983 that
the earlier fix did not cover, because that fix only detached streams still
tracked in the session.

Impact:

- This vulnerability affects all users in active release lines: 24.x, 26.x

Thank you, to Chris Rohlf in collaboration with Claude and Anthropic Research
for reporting this vulnerability and thank you mcollina for fixing it.

### TLS 1.2 renegotiation allows clients to change servername unilaterally to bypass client certificate authentication (CVE-2026-123872) - (high)

A client certificate authentication bypass in Node.js TLS lets a client change
the servername during TLS 1.2 renegotiation to reach endpoints it was not
authorized for. On a server that applies different client-certificate policies
per hostname, for example stricter admin-only client-cert auth on one host and
ordinary client-cert auth on another, a client that authenticates for a permitted
host can renegotiate the TLS 1.2 connection under a different servername and carry
its existing authentication to the protected host, bypassing the stricter policy.

Impact:

- This vulnerability affects all users in active release lines: 22.x, 24.x, 26.x

Thank you, to pimterry for reporting this vulnerability and for fixing it.

## Downloads and release details

- [Node.js v22.23.5](/blog/release/v22.23.5/)
- [Node.js v24.22.3](/blog/release/v24.22.3/)
- [Node.js v26.13.1](/blog/release/v26.13.1/)

---

The Node.js project will release new versions of the 26.x, 24.x, 22.x
releases lines on or shortly after, Wednesday, November 11, 2026 in order to address:

The highest severity issue fixed in this release is HIGH.

## Impact

The highest severity issue fixed in the 26.x release line is HIGH.
The highest severity issue fixed in the 24.x release line is HIGH.
The highest severity issue fixed in the 22.x release line is HIGH.

It's important to note that End-of-Life versions are always affected when a security release occurs.
To ensure your system's security, please use an up-to-date version as outlined in our
[Release Schedule](https://github.com/nodejs/release#release-schedule).

## Release timing

Releases will be available on, or shortly after, Wednesday, November 11, 2026.

## Contact and future updates

The current Node.js security policy can be found at <https://nodejs.org/en/security/>.
Please follow the process outlined in <https://github.com/nodejs/node/blob/master/SECURITY.md> if you wish to report a vulnerability in Node.js.

Subscribe to the low-volume announcement-only nodejs-sec mailing list at <https://groups.google.com/forum/#!forum/nodejs-sec> to stay up to date on security vulnerabilities and security-related releases of Node.js and the projects maintained in the nodejs GitHub organization.
