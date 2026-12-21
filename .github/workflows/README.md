# CI pins and how they are updated

Every third-party action, tool and image the workflows run is pinned to a fixed content
(a commit SHA, a SHA-256 or an image digest). Most pins are updated by Dependabot
(`.github/dependabot.yml`); the rest have to be bumped by hand.

## Updated by Dependabot

| What                                                                                   | Ecosystem        |
| -------------------------------------------------------------------------------------- | ---------------- |
| `uses:` pins in the workflow files                                                     | `github-actions` |
| `uses:` pins in the local composite actions (`.github/workflows/<name>/action.y(a)ml`) | `github-actions` |
| `setup-s3cmd/requirements.txt`, `publish-test-results/requirements.txt`                | `pip`            |

A new composite action directory has to be added to the `github-actions` entry of
`.github/dependabot.yml`, and a new hash-checked `requirements.txt` to the `pip` entry.

## Bumped by hand

Check these when touching CI, and at least once per release cycle.

| Pin                                                                 | Where                                                                                               | How to bump                                                                                                                                                                                                  |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Test result reporter (`EnricoMi/publish-unit-test-result-action`)   | `publish-test-results/action.yml`, `REPORTER_COMMIT`                                                | Set the full commit id of the new release tag, then regenerate `publish-test-results/requirements.txt` from that commit with the command in its header.                                                       |
| allurectl                                                           | `install-allurectl/action.yml`, `version` and `sha256` defaults                                     | Set the new release tag and the SHA-256 of its `allurectl_linux_amd64` asset (`sha256sum` of the downloaded file, or the checksum published with the release).                                               |
| binfmt image (`tonistiigi/binfmt`)                                  | `build-and-push-docker/action.yml`, `image:` of the QEMU step                                       | Set the new tag and its digest: `docker buildx imagetools inspect docker.io/tonistiigi/binfmt:<tag>`, `Digest:` line.                                                                                         |
| BuildKit image (`moby/buildkit`)                                    | `build-and-push-docker/action.yml`, `driver-opts` of the Buildx step                                | Set the new tag and its digest: `docker buildx imagetools inspect docker.io/moby/buildkit:<tag>`, `Digest:` line.                                                                                            |
