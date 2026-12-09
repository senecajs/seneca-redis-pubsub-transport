# Create a release

For maintainers. A release is published from the head of `main` with
`npm run repo-publish-quick`.

1. Review the GitHub issues and pull requests; merge what belongs in the
   release.
2. Add the release to `CHANGES.md` (`## X.Y.Z YYYY-MM-DD` and the notes)
   and set `"version"` in `package.json` by hand. Do not use
   `npm version`, which commits and tags by itself.
3. In a clean, up-to-date checkout of `main` with the dependencies
   installed, start the test services with `npm run services:up`, then
   run `npm run repo-publish-quick`. It runs the tests, then commits
   everything as `vX.Y.Z` (an empty commit when nothing changed), pushes
   `main`, tags `vX.Y.Z`, pushes the tag and publishes with
   `npm publish`. `npm run repo-publish` does the same after a fresh
   install. Stop the services with `npm run services:down`.
4. On the [GitHub releases page][Releases], draft a release for the tag,
   paste the `CHANGES.md` entry and publish it.
5. Notify the core maintainers.

[Releases]: https://github.com/senecajs/seneca-redis-pubsub-transport/releases
