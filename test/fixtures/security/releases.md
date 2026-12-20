---
date: 2026-12-09T00:00:00.000Z
category: vulnerability
title: Wednesday, December 9, 2026 Security Releases
slug: december-2026-security-releases
layout: blog-post
author: The Node.js Project
---

## Security releases available

Updates are now available for the Node.js 26.x, 24.x, and 22.x release lines to
address the following issues.

### HTTP/2: use-after-free of an in-flight file read when a `respondWithFD()` stream is reset (remote crash) (CVE-2026-143941) - (high)

A use-after-free in Node.js HTTP/2 file responses lets a remote, unauthenticated
client crash a server that uses `stream.respondWithFD()`.
`FileHandle::ReadStart()` hands the in-flight read to the libuv thread pool, but
the read only refers to its `FileHandle` through a raw pointer, and the
`FileHandle` is a weak object kept alive by its JavaScript wrapper. When the
client resets the stream with `RST_STREAM` while that read is still pending, the
JavaScript object becomes unreachable and the `FileHandle` is garbage collected,
freeing the `uv_fs_t` request that libuv still holds. When the read completes,
libuv dereferences the freed request and the process terminates with a
segmentation fault. The attack works over TLS and cleartext HTTP/2 with default
settings. This vulnerability affects Node.js 26.x, 24.x, and 22.x.

Impact:

- This vulnerability affects all users of the 26.x, 24.x, and 22.x release
  lines.

Thanks to bitmanip for reporting this vulnerability and to ShogunPanda for
fixing it.

### Http2Session OnStreamAfterWrite, Pull-Mode & ReadStart maxSessionMemory Bypasses (CVE-2026-143936) - (medium)

An incomplete fix for CVE-2026-123868 in Node.js HTTP/2 session memory
accounting lets a remote peer make a single session retain far more inbound data
than `maxSessionMemory` allows. `Http2Session::OnStreamAfterWrite` restarts
reading from the socket after any completed write, such as the acknowledgement
of a `PING` frame, without checking the inbound data already queued against the
`maxSessionMemory` budget, which undoes the backpressure added by the original
fix. In addition, `DATA` chunks handed to a stream, or to the compatibility
request, that is in reading mode but whose application does not consume them
were not charged to the budget at all. A remote, unauthenticated client can send
many small `DATA` frames on streams the application does not drain and force
`http2.createServer()` and `http2.createSecureServer()` servers to buffer one
Buffer view per frame until the process exhausts its memory. This vulnerability
affects Node.js 26.x and 24.x.

Impact:

- This vulnerability affects all users of the 26.x and 24.x release lines.

Thanks to maaly for reporting this vulnerability and to ShogunPanda for fixing
it.

### Node.js Permission Model: fs.readFile/writeFile check a second copy of a Buffer path, so a race reads/writes outside grants (CVE-2026-143946) - (medium)

A time-of-check to time-of-use race in the Node.js Permission Model lets code
read and write files outside the paths granted by `--allow-fs-read` and
`--allow-fs-write`. The one-round-trip fast paths of `fs.readFile()`,
`fs.writeFile()` and their `fs.promises` variants, implemented by the native
`ReadFileJob` and `WriteFileJob`, copy the path twice from the same JavaScript
value: the copy stored at construction is the one later opened on the thread
pool, while only a second copy taken in `run()` is checked against the
permission grants. When the path is a `Buffer` or `Uint8Array`, its bytes can
change between the two copies, for example through a pending `fs.read()` into
the same buffer, so the check covers an allowed path while the file actually
opened is outside the grant. Code running under the Permission Model can
therefore read the contents of, or create, truncate and write, files it was not
granted access to, without any additional permission. This vulnerability affects
Node.js 26.x.

Impact:

- This vulnerability affects all users of the 26.x release line.

Thanks to antaloaalonso for reporting this vulnerability and to 3zrv for fixing
it.

### Permission Model Bypass: `v8.setHeapSnapshotNearHeapLimit()` Writes Heap Snapshots Outside `--allow-fs-write` (CVE-2026-123873) - (low)

A Permission Model bypass in Node.js lets code write a heap snapshot outside the
directories granted by `--allow-fs-write`. `v8.setHeapSnapshotNearHeapLimit()`
registers a callback that writes a `.heapsnapshot` file into `--diagnostic-dir`,
or the current working directory by default, when the V8 heap approaches its
limit. The destination is resolved only when the callback fires, and
`Environment::HeapSnapshotNearHeapLimitCallback()` wrote the file without
checking it against the filesystem write grants, so a permission check done when
the callback was registered no longer applied if the destination changed
afterwards, for example after `process.chdir()`. Code running under the
Permission Model can therefore make Node.js write a snapshot of the complete
JavaScript heap, including any secrets held in memory, to a location it was not
granted write access to. This vulnerability affects Node.js 26.x, 24.x, and
22.x.

Impact:

- This vulnerability affects all users of the 26.x, 24.x, and 22.x release
  lines.

Thanks to 0xoroot for reporting this vulnerability and to RafaelGSS for fixing
it.

## Dependency updates

This security release includes the following dependency updates to address
public vulnerabilities:

- llhttp on 26.x, 24.x, and 22.x
- openssl on 26.x, 24.x, and 22.x
- undici on 26.x, 24.x, and 22.x
- zstd on 26.x, 24.x, and 22.x

## Downloads and release details

- [Node.js v22.24.0](/blog/release/v22.24.0/)
- [Node.js v24.24.0](/blog/release/v24.24.0/)
- [Node.js v26.15.0](/blog/release/v26.15.0/)

---

The Node.js project will release new versions of the
26.x, 24.x, and 22.x release lines on or shortly after Wednesday, December 9th, 2026
to address security vulnerabilities.

The highest severity issue fixed in these releases is HIGH.

## Impact

The highest severity issue fixed in the 26.x release line is HIGH.
The highest severity issue fixed in the 24.x release line is HIGH.
The highest severity issue fixed in the 22.x release line is HIGH.

It's important to note that End-of-Life versions are always affected when a
security release occurs. To ensure your system's security, please use an
up-to-date version as outlined in our
[Release Schedule](https://github.com/nodejs/release#release-schedule).

## Release timing

Releases will be available on, or shortly after, Wednesday, December 9th, 2026.

## Contact and future updates

The current Node.js security policy can be found at
<https://nodejs.org/en/security/>. Please follow the process outlined in
<https://github.com/nodejs/node/blob/master/SECURITY.md> if you wish to report
a vulnerability in Node.js.

Subscribe to the low-volume announcement-only nodejs-sec mailing list at
<https://groups.google.com/forum/#!forum/nodejs-sec> to stay up to date on
security vulnerabilities and security-related releases of Node.js and the
projects maintained in the nodejs GitHub organization.
