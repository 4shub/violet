# Contributing to Violet

## Run locally

Use the current Node.js 24 release from `.nvmrc` and npm. Fork and clone the repository, then run:

```sh
npm ci
npm start
```

Violet starts a bundled Letta Code App Server and uses the same local agent store as the Letta Code CLI. For a fresh setup, connect a model provider in **Settings → Models**, then create an agent with **+** in the agent rail.

## Verify changes

- Run `npm run check` for formatting, lint, type checking, and unit tests.
- Run `npm run storybook` to preview UI changes with sample data. Use the theme playground to check light and dark appearances and share a theme hash.
- Run `npm run package` followed by `npm run test:e2e` to test the packaged desktop app against an isolated local Letta store.

Open a pull request with a short summary and the checks you ran. Include a screenshot for visible UI changes. For a bug report, include your macOS version, steps to reproduce, and what you expected to happen. Remove API keys and private conversation data from screenshots and logs.
