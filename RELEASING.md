# Release process

The public artifact is a coordinated three-package release. A release is valid only when all package versions match and the Host, Client, and Bundle are published from the same Git commit.

## Preconditions

- Use Node.js `^22.19.0` or `>=24` and pnpm `11.7.0`.
- Start from a clean Git worktree on the intended release commit.
- Point `DSH_REPO` at the compatible DeepSeek Harness checkout documented in the root README.
- Authenticate npm outside this repository. No npm token or model credential belongs in project files.
- Confirm the three package names and the desired npm dist-tag before the first irreversible publish.

## Required gate

```bash
pnpm install --frozen-lockfile
DSH_REPO=../deepseek-harness pnpm run release:check
git diff --check
git status --short
```

`release:check` performs strict type checking, all unit tests, all builds, `publint`, clean installation from the generated tarballs, `npm publish --dry-run` for every tarball, profile composition, real Harness startup, Client bundle delivery, and sourcemap delivery. It does not call an LLM or read an API key.

The final model-route smoke is intentionally manual because it uses deployment-owned Harness settings and credentials. Check both routes with a unique image:

1. A text-only parent displays the image, calls `analyze_visual_asset`, and receives the configured visual-child result.
2. An image-capable parent receives one standard image part, answers directly, and creates no new `analyze_visual_asset` call.

## Publish order

Publish the exact version in this order so the Bundle's semver dependencies are resolvable:

1. `dsh-adaptive-vision-host`
2. `dsh-adaptive-vision-client`
3. `dsh-adaptive-vision`

Choose the dist-tag explicitly. Use a prerelease version and `next` while validating against a pre-release Harness; reserve `latest` for a version intended as stable.

```bash
pnpm --filter dsh-adaptive-vision-host publish --access public --tag <tag>
pnpm --filter dsh-adaptive-vision-client publish --access public --tag <tag>
pnpm --filter dsh-adaptive-vision publish --access public --tag <tag>
```

Publishing is irreversible for a given name/version. Stop if a package name, version, npm identity, access level, or dist-tag differs from the reviewed release plan.

## Post-publication checks

```bash
npm view dsh-adaptive-vision-host version dist-tags --json
npm view dsh-adaptive-vision-client version dist-tags --json
npm view dsh-adaptive-vision version dependencies dist-tags --json
dsh plugin --profile web add dsh-adaptive-vision@<version>
```

Create and push the matching Git tag only for the commit that produced the published artifacts. Record the three npm integrity values in the release notes.
