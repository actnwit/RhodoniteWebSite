# Vendored npm packages

## `rhodonite-0.26.0.tgz`

- Source: https://github.com/actnwit/RhodoniteTS
- Commit: `f1645a6b5a78b798bf098b5aca5a47de527d3f78` (version 0.26.0, build `v0.26.0-21-gf1645a6b5-dirty`)
- Reason: 0.26.0 is not published to npm yet (the registry's latest is 0.25.0). Using a
  `git+https://...` dependency makes npm run its git-dependency preparation step, which
  currently fails for this repository with `Cannot read properties of null (reading 'edgesOut')`.
  The packed tarball installs deterministically with `npm ci` in CI.

Regenerate from a checkout of RhodoniteTS. The repository commits `dist/` only at
release time, so build the ESM outputs in a detached worktree of the target commit
first (sharing the checkout's `node_modules` avoids a second install):

```sh
wt=$(mktemp -d)
git -C /path/to/RhodoniteTS worktree add --detach "$wt" f1645a6b5a78b798bf098b5aca5a47de527d3f78
ln -s /path/to/RhodoniteTS/node_modules "$wt/node_modules"
(cd "$wt" && npm run build-esm-dev && npm run build-esm-prod)
npm pack --pack-destination /path/to/RhodoniteWebSite/vendor "$wt"
git -C /path/to/RhodoniteTS worktree remove --force "$wt"
```

The tarball's `VERSION-FILE` reports the source commit it was built from. After
replacing the tarball, update the `integrity` of `node_modules/rhodonite` in
`package-lock.json` to the value npm prints while packing.

Once 0.26.0 (or newer) is published to npm, replace the `file:` dependency in
`package.json` with the registry semver range and remove this tarball.
