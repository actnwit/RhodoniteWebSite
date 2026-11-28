# Vendored npm packages

## `rhodonite-0.26.0.tgz`

- Source: https://github.com/actnwit/RhodoniteTS
- Commit: `0df3359c470cd351f98c4ea6911e05671e1e7969` (version 0.26.0)
- Reason: 0.26.0 is not published to npm yet (the registry's latest is 0.25.0). Using a
  `git+https://...` dependency makes npm run its git-dependency preparation step, which
  currently fails for this repository with `Cannot read properties of null (reading 'edgesOut')`.
  The packed tarball installs deterministically with `npm ci` in CI.

Regenerate from a checkout of RhodoniteTS:

```sh
tmp=$(mktemp -d)
git -C /path/to/RhodoniteTS archive 0df3359c470cd351f98c4ea6911e05671e1e7969 | tar -x -C "$tmp"
npm pack --pack-destination /path/to/RhodoniteWebSite/vendor "$tmp"
```

Once 0.26.0 (or newer) is published to npm, replace the `file:` dependency in
`package.json` with the registry semver range and remove this tarball.
