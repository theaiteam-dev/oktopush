# Releasing

A tag publishes. `.github/workflows/release.yml` runs the typecheck and the
tests, compares the tag with the version in `package.json`, and publishes to npm.
There is no npm token in the repository: npm trusts that one file
([trusted publishing](https://docs.npmjs.com/trusted-publishers)).

## Each release

1. Raise `version` in `package.json` and merge that to main.
2. Tag that commit:

   ```bash
   git tag v0.2.0 && git push origin v0.2.0
   ```

A version that is on npm cannot be published again. If the workflow fails before
the last step, fix it, delete the tag and set it again.

## Once, before the first release

npm can only trust a workflow for a package that
[already exists](https://docs.npmjs.com/cli/v11/commands/npm-trust). So a person
publishes a first version by hand, 0.0.1, and 0.1.0 then comes from the workflow.
The repository has to be public by then, or npm adds no
[provenance](https://docs.npmjs.com/trusted-publishers).

You need an npm account with two-factor authentication that may publish under
`@theaiteam`. In a fresh clone of main:

```bash
npm login
npm version 0.0.1 --no-git-tag-version && npm publish
npx npm@11.21.3 trust github @theaiteam/oktopush --repo theaiteam-dev/oktopush --file release.yml --allow-publish
```

Throw the clone away afterwards, its `package.json` says 0.0.1. Then tag v0.1.0
as above, **within two days**: npm drops a new trust that has not published
anything by then.

The third command can also be done on npmjs.com: the package, Settings, Trusted
publishing, GitHub Actions. Organization `theaiteam-dev`, repository `oktopush`,
workflow `release.yml`, no environment, and allow `npm publish`. Without that
last one npm only takes staged versions, which a person has to approve.
