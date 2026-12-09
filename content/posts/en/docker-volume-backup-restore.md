---
title: 'Back Up and Restore Docker Volumes'
publishedDate: '2026-10-21'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Archive a Docker named volume, restore it into a fresh volume, and verify the data while accounting for application consistency and backup security.'
thumbnail: '/images/docker-volume-backup-restore-thumbnail.webp'
topics:
  - id: 'docker'
    name: 'Docker'
    color: 'blue'
  - id: 'containerization'
    name: 'Containerization'
    color: 'orange'
---

A Docker volume can outlive the container that writes to it, but persistence on one host is not a backup. An accidental deletion, disk failure, or broken migration can still take the data with it. Let's archive a named volume, restore it to a separate volume, and check the result before relying on the archive.

## 🌟 What You Will Build

The example uses a short-lived Alpine container to write sample files, a second container to create a compressed tar archive, and a fresh named volume for the restore. It follows the same helper-container approach described in Docker's [volume backup and restore guide](https://docs.docker.com/engine/storage/volumes/#back-up-restore-or-migrate-data-volumes), but mounts each named volume explicitly.

The sample contains ordinary files, not a running database. A successful archive of live database files does not prove transactional consistency: stop all writers cleanly or use the database's documented backup or snapshot procedure before capturing its data. Coordinate related volumes as one application recovery point.

## 📋 Prerequisites

- Docker Desktop or Docker Engine with a running daemon and permission to create containers and volumes. The commands use a POSIX-compatible shell on macOS or Linux.
- Network access to pull `alpine:3.22`, unless it is already available locally. Its BusyBox shell, `tar`, and `gzip` provide the example tools; no application code or extra packages are needed. The tag can change over time, so pin a trusted image digest for reproducible operations.
- A local daemon, or Docker Desktop with the working directory shared with its daemon. Bind mount paths refer to the daemon host, not necessarily the CLI machine. Use a directory whose absolute path contains no comma because `--mount` uses commas as separators.
- Enough free space for the archive and restored data. The fixed names below must not belong to existing volumes you care about. Use an isolated test environment, not production data.

## 🛠️ Step 1: Create Sample Data

Check the names first. The first command lists any matching volumes; if either exact name already exists, stop and choose different names consistently throughout the tutorial. `docker volume create` can return an existing volume rather than clearing it.

```bash
docker volume ls --filter name=volume-backup-demo
```

The listing must not contain `volume-backup-demo-source` or `volume-backup-demo-restored`. Next create and enter a new directory. If `mkdir` fails because it already exists, stop and select an empty location instead.

```bash
mkdir volume-backup-demo && cd volume-backup-demo && chmod 700 .
```

Once inside the new directory, create the source volume and sample files:

```bash
docker volume create volume-backup-demo-source
docker run --rm \
  --mount type=volume,src=volume-backup-demo-source,dst=/data,volume-nocopy \
  alpine:3.22 sh -c 'mkdir -p /data/reports; printf "hello volume\n" > /data/reports/message.txt; printf "private setting\n" > /data/.settings'
```

The sample includes a nested file and a hidden file to make omissions visible. `volume-nocopy` prevents image content at the mount point from being copied into an empty volume.

Inspect the source, and check which containers use it before backing up real data:

```bash
docker volume inspect volume-backup-demo-source
docker ps -a --filter volume=volume-backup-demo-source
```

The helper container has already been removed, so the second command should show no containers for this demo. For an existing application, inspect its mounts and stop or quiesce every writer using that volume according to the application's instructions. Do not assume stopping one container stops all writers.

## 🛠️ Step 2: Create and Inspect the Archive

From the new working directory, archive the volume contents while mounting the source read-only. The bind mount exposes the current host directory as `/backup` in the helper container. The output is `volume.tar.gz` in that directory.

```bash
docker run --rm \
  --mount type=volume,src=volume-backup-demo-source,dst=/data,readonly,volume-nocopy \
  --mount type=bind,src="$(pwd)",dst=/backup \
  alpine:3.22 tar -czf /backup/volume.tar.gz -C /data .

docker run --rm \
  --mount type=bind,src="$(pwd)",dst=/backup,readonly \
  alpine:3.22 tar -tzf /backup/volume.tar.gz
```

The listing should include `./reports/message.txt` and `./.settings`. Using `-C /data .` includes hidden files and stores paths relative to the volume root. The listing reads the archive; it does not prove that an application can use the restored data. If the archive command fails, discard the incomplete file and investigate before continuing.

The archive may contain credentials and personal data. Restrict access to the directory and file, encrypt backups in transit and at rest using your organization's approved tools, and keep an independent, access-controlled copy away from the source host. A checksum stored separately can detect accidental corruption; it does not authenticate an archive if an attacker can replace both the archive and checksum.

## 🛠️ Step 3: Restore to a Fresh Volume

:::warning
Only extract archives from a trusted source. A malicious tar file can contain unsafe paths, links, or metadata; listing it alone is not a security review. Never restore over an active volume or assume extraction deletes files absent from the archive. For this exercise, the destination must be the unused name checked in Step 1:
:::

```bash
docker volume create volume-backup-demo-restored
docker run --rm \
  --mount type=volume,src=volume-backup-demo-restored,dst=/data,volume-nocopy \
  --mount type=bind,src="$(pwd)",dst=/backup,readonly \
  alpine:3.22 tar -xzf /backup/volume.tar.gz -C /data
```

The helper writes to the new volume, not the original. Do not connect an application to it until you have checked its data, ownership, permissions, and application-specific recovery steps. This simple BusyBox tar example is not a universal preservation recipe for ACLs, extended attributes, special files, volume-driver snapshots, or all ownership mappings; select and test tools appropriate to your filesystem and environment.

## 🧪 Step 4: Verify the Restore

Compare both file trees while neither has a writer, then assert the expected sample content:

```bash
docker run --rm \
  --mount type=volume,src=volume-backup-demo-source,dst=/original,readonly,volume-nocopy \
  --mount type=volume,src=volume-backup-demo-restored,dst=/restored,readonly,volume-nocopy \
  alpine:3.22 sh -c 'diff -r /original /restored && test "$(cat /restored/reports/message.txt)" = "hello volume" && test "$(cat /restored/.settings)" = "private setting" && echo "Restore verified"'
```

The command should print `Restore verified` and exit with status zero. A nonzero exit or a `diff` listing means the check failed; do not treat that archive as a successful recovery. This check compares the demo's file contents, not all filesystem metadata or database correctness. For a real service, start an isolated instance against the restored data and run its own integrity and functional checks before any cutover.

## 🛠️ Step 5: Clean Up and Plan Recovery

After verification, and only if these are the disposable demo volumes, remove both volumes and the archive. This permanently deletes the demo data. Run the commands from the `volume-backup-demo` directory; Docker refuses to remove a volume still used by a container.

```bash
docker volume rm volume-backup-demo-source volume-backup-demo-restored
rm volume.tar.gz
cd ..
rmdir volume-backup-demo
```

For an actual recovery plan, document the volume names, application versions, configuration, secrets recovery, backup schedule, retention, and destination. Test restores regularly on a separate host and measure recovery time. A volume archive alone does not capture container images, Compose files, environment variables, or external services.

---

## 🏁 Conclusion

You created an archive from a read-only volume mount, restored it into a separate volume, and compared the restored files. Use this pattern for compatible file data, then add application-aware consistency and recurring restore tests before depending on it for recovery.
