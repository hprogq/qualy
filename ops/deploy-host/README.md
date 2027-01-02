# The deployment host's launcher

`qualy-deploy` is what the deploy workflow reaches on the server, and the one
piece of a deployment that does not come with a release. Everything else it
runs - `upgrade.sh`, `rollback.sh`, `lib.sh`, the compose files - is taken out
of the release's own image, pulled by digest from the registry named
below. The workflow can choose a published release and nothing else: not a
registry, not an image name, not a script.

## What it leaves on the host

```text
/usr/local/sbin/qualy-deploy     this file, root:root 0755
/etc/qualy/deploy.conf           QUALY_DEPLOY_REGISTRY, QUALY_DEPLOY_ROOT; root:root 0644
/etc/qualy/docker/               the registry's read-only credential; root 0700
/opt/qualy/.env                  the deployment's settings (deploy/.env.example); root 0600
/opt/qualy/collector.env         the telemetry uplink's credentials; root 0600
/opt/qualy/releases/<release>/   each release's deploy/, as its image carries it; root-owned
/opt/qualy/releases/<release>/prefetched   a pin left by an explicit fetch, until deployed
/opt/qualy/current               -> releases/<the release .env records as serving>
```

`.env`, `collector.env` and the Caddy snippet never come from an image; a
release's scripts find the first two beside each other through
`QUALY_ENV_FILE`, which the launcher sets.

## Installing it

As root, from a reviewed checkout of this repository:

```sh
install -o root -g root -m 0755 ops/deploy-host/qualy-deploy /usr/local/sbin/qualy-deploy
install -d -o root -g root -m 0755 /etc/qualy /opt/qualy
printf 'QUALY_DEPLOY_REGISTRY=%s\nQUALY_DEPLOY_ROOT=/opt/qualy\n' docker.cnb.cool/<org>/<repo> > /etc/qualy/deploy.conf

# the registry, read-only: the token can pull and nothing else. Kept in a
# docker config of its own beside deploy.conf, not in root's: one registry
# host holds one credential per config, and other deployments on this host
# may pull from the same registry with root's.
install -d -o root -g root -m 0700 /etc/qualy/docker
docker --config /etc/qualy/docker login docker.cnb.cool -u cnb   # paste the read-only token

# the account the workflow signs in as: no shell use, no docker group
adduser --system --group --disabled-password --shell /bin/sh --home /var/lib/qualy-deploy qualy-deploy
echo 'qualy-deploy ALL=(root) NOPASSWD: /usr/local/sbin/qualy-deploy' > /etc/sudoers.d/qualy-deploy
chmod 0440 /etc/sudoers.d/qualy-deploy && visudo -cf /etc/sudoers.d/qualy-deploy
install -d -o qualy-deploy -g qualy-deploy -m 0700 /var/lib/qualy-deploy/.ssh
# one line, the workflow's public key behind every restriction there is
echo 'restrict,no-pty,no-port-forwarding,no-agent-forwarding,no-X11-forwarding,command="/usr/local/sbin/qualy-deploy" ssh-ed25519 AAAA... github-actions' \
  > /var/lib/qualy-deploy/.ssh/authorized_keys
chown qualy-deploy: /var/lib/qualy-deploy/.ssh/authorized_keys && chmod 0600 /var/lib/qualy-deploy/.ssh/authorized_keys
```

`restrict` turns off port, agent and X11 forwarding, the PTY and `~/.ssh/rc`
(the four `no-*` after it say the same, for whoever reads the line); the
forced command means whatever the client asks to run arrives as
`SSH_ORIGINAL_COMMAND`, which the launcher splits into words and checks as
root. If sshd limits who may sign in (`AllowUsers`, `AllowGroups`), add
`qualy-deploy` there.

The launcher is updated the same way it was installed: by root, from a
reviewed checkout, never by a release or by the workflow.

## Using it

The deploy workflow (`.github/workflows/deploy.yml`) runs
`deploy <release> <digest>` or `fetch <release> <digest>` from the release's
`release.json`, or `rollback`, and after a deploy or a rollback
`doctor`, printing only each fact's verdict and name to the public log. By hand, as root:

```sh
qualy-deploy check
qualy-deploy doctor                                          # every fact the deployment should hold; reads only
qualy-deploy image-gc-preview                                 # show exactly which local image references would go
qualy-deploy fetch v0.1.0 sha256:...                         # pull, verify, extract; runs nothing
QUALY_ENV_FILE=/opt/qualy/.env /opt/qualy/current/deploy/backup.sh /var/backups/qualy
```

`doctor` runs the serving release's own `deploy/doctor.sh`: the release `.env`
records against the color the edge actually sends traffic to, that color's
containers and images, `/health/live` and `/health/ready`, the web release
the color and the public address serve, the certificate's days left,
PostgreSQL, the collector, containers that restarted, the last whole backup's
age and its cron entry, free disk and memory - PASS, WARN or FAIL per line,
exit 1 when anything fails. It changes nothing and takes no lock.

### 本机镜像保留

`deploy` 成功且旧色停下后，launcher 在同一把部署锁内清理镜像。无论是否刚回滚，两个颜色记录的版本始终保留；
按镜像构建时间从新到旧补足三个。单独执行 `fetch` 会保护预拉版本，直到该版本成功部署，不计入补足名额。
root 可在 `/etc/qualy/deploy.conf` 用 `QUALY_DEPLOY_IMAGE_KEEP` 调整目标数量（1–99），设为 `0` 停用自动删除。
这是保留目标，不是硬上限；受保护的版本可能使实际保留数更多。

只清理由 launcher 拉取且能核对来源的镜像：镜像标签、仓库来源和已保存的 digest 必须一致。
任何容器（包括已停止的）引用它，或它有额外标签，就不删。只删除通过核对的本机引用，
包括 Docker containerd 镜像存储保留的独立 digest 引用；不做全局清理，不动远端镜像仓库、容器、数据卷、
备份或 Web release store。清理失败记录告警，不改变已成功的部署结果。

`image-gc-preview` 列出当前候选，沿用同一把锁，不删除镜像。

一个版本曾经是三个镜像，那时的 launcher 要三个 digest。部署第一个单镜像版本之前，先按上面的步骤换上这个文件；
旧版本留下的 `qualy-sandbox-*` 镜像不归它清理，确认不再回滚到旧版本后手工删除。

`current` always names the release `.env` records as serving, and only the
launcher moves it, after it has run one of a release's scripts; a fetch
never touches it. A first deployment is the one step taken by hand: fetch
the release, import its data with the release's own scripts
(`/opt/qualy/releases/<release>/deploy/demo/restore.sh`, which starts the
first color, or migrate and seed as `deploy/README.md` says and then the
first `deploy`). When the first color was started by hand, point `current`
at it once it serves - after that every step keeps it:

```sh
ln -sfn releases/<release> /opt/qualy/current
```

## Keeping github.com reachable

Only for a host whose network does not reach all of GitHub, where signing in
with it times out: `github-hosts` looks every five minutes whether the address
in use still answers and finds others when it does not
([why](../../docs/notes/github-oauth-connectivity.md)). It writes its own
lines of `/etc/hosts` and nothing else. As root, from a reviewed checkout:

```sh
install -o root -g root -m 0755 ops/deploy-host/github-hosts /usr/local/sbin/
install -o root -g root -m 0644 ops/deploy-host/github-hosts.{service,timer} /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now github-hosts.timer
github-hosts --show            # which addresses are in use and how they answer
journalctl -u github-hosts     # when it changed them
```

To be rid of it: `systemctl disable --now github-hosts.timer`, and take the
lines between its two marks out of `/etc/hosts`.
