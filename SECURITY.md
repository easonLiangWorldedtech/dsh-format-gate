# Security policy

## Supported versions

The latest published release (`npm view dsh-format-gate version`) receives fixes.

## Reporting a vulnerability

Do not open a public issue. Use GitHub's private vulnerability reporting:

1. Open the repository's **Security** tab.
2. Choose **Report a vulnerability**.
3. Describe the impact and the smallest reproduction.

This plugin runs inside the DSH process with `node:fs`, Prettier, and the `yaml` package; it starts no subprocess and reads only the paths the tool or listeners pass. Reports that involve the harness itself belong to `deepseek-ai/deepseek-harness`.
