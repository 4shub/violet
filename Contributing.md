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

Open a pull request with a short summary and the checks you ran. Include a short video demo for any new or changed user interaction, showing the action and the resulting behavior. For visual-only changes, include screenshots instead.

For a bug report, include your operating system version, steps to reproduce, and what you expected to happen. Remove API keys and private conversation data from screenshots, recordings, and logs.

For transcript bugs, right-click the affected conversation (or Main Chat) in the sidebar and choose **Save conversation debug dump…**. The JSON compares the latest saved history page (up to 100 messages), SDK transcript rows, and the messages Violet passes to the renderer. It includes reasons for hidden rows. Embedded image payloads are omitted, but messages and tool output can contain private information. Review the file before sharing it.

## Desktop releases

Run the [Desktop Release workflow](https://github.com/4shub/violet/actions/workflows/release.yml) manually to preview ZIPs for Apple Silicon, Intel Mac, and Windows x64. The workflow verifies each archive and runs the desktop tests against the extracted app.

The Windows ZIP is unsigned. Extract it and launch `Violet.exe`. To build it locally from Windows x64, run `npm ci` followed by `npm run make -- --platform win32 --arch x64`.

Select **Sign and notarize the preview ZIPs** to exercise the macOS signing process. Signed macOS builds also verify the Developer ID signature, stapled notarization ticket, and macOS distribution policy.

### Set up Apple credentials

1. Create a [Developer ID Application certificate](https://developer.apple.com/help/account/certificates/create-developer-id-certificates). In Keychain Access, export the certificate and its matching private key together as a password-protected `.p12`.
2. In [App Store Connect → Users and Access → Integrations](https://appstoreconnect.apple.com/access/integrations/api), create a Team API key for notarization under the same Apple developer team. Save the `.p8` file, Key ID, and Issuer ID. The account holder can request API access from this page if needed.
3. Add the following values under [Violet → Settings → Secrets and variables → Actions](https://github.com/4shub/violet/settings/secrets/actions) as repository secrets.

| Secret                       | Value                                     |
| ---------------------------- | ----------------------------------------- |
| `MACOS_CERTIFICATE_BASE64`   | Base64-encoded `.p12` export              |
| `MACOS_CERTIFICATE_PASSWORD` | Password chosen when exporting the `.p12` |
| `APPLE_NOTARY_KEY_BASE64`    | Base64-encoded `.p8` file                 |
| `APPLE_NOTARY_KEY_ID`        | Key ID from App Store Connect             |
| `APPLE_NOTARY_ISSUER_ID`     | Issuer ID from App Store Connect          |

On macOS, `base64 -i /path/to/file | tr -d '\n' | pbcopy` copies an encoded credential file for pasting directly into GitHub Secrets. Keep both private key files and the export password outside the repository.

### Publish

Push a tag such as `v0.1.0` that matches the version in `package.json`. GitHub publishes all three ZIPs together after they pass verification and both macOS builds pass signing and notarization. Tags with a prerelease version, such as `v0.2.0-beta.1`, publish as prereleases.
