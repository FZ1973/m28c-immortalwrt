# Widora MangoPi M28C 固件与风扇控制（ImmortalWrt 25.12）

面向 Widora / MangoPi M28C V1.61（RK3528，1GB RAM）+ Quectel RM500Q-GL 的自定义 ImmortalWrt 固件构建存档，包含网页风扇调速控制与常用运维组件。

## 主要特性

- **ImmortalWrt `openwrt-25.12`**（rockchip/armv8），集成 `FUjr/QModem` 与 QModem Next / SMSD 实现 5G 模块拨号与短信管理
- **M28C 统一仪表盘**（`状态 → M28C 仪表盘`，访问 `/` 自动进入）：卡片式实时监控 RM500Q 5G 信号（制式/频段/PCI/ARFCN/RSRP/RSRQ/SINR）、SIM 与模组、主机温度/内存/负载、接口流量趋势；新增**公网与局域网信息**卡片（公网 IP/运营商/归属地、蜂窝 WAN、网关 DNS、局域网地址/主机名/DHCP 地址池与租约数/SSID/信道），**刷新间隔可切换 2/5/10/30/60 秒**并记忆到浏览器，**风扇五段曲线可在折线图上拖拽圆点或直接输入温度/转速并保存**；支持浅色/深色自动跟随系统，保留全部原 LuCI 配置入口
- **LuCI 主题**：Argon 3.1.4（`mode=normal`，自动跟随系统浅色/深色），并修正 Argon 全局标签栏样式导致的仪表盘标签错位
- **LuCI 网页风扇控制**（`luci-app-m28c-fan`）：服务 → M28C Fan Control，支持实时温度、当前段位与占空比显示、手动 PWM 设定、五段温控曲线
- **五段温控曲线**：`/etc/config/m28c-fan` 的 `option curve '45:0 50:90 58:140 68:200 78:255'`（温度℃:PWM，5 个点），温度升高线性提速、降温 2℃ 回差防抖；低于 45℃ 停转，78℃ 起全速
- **温控守护进程**：`m28c-fancontrol` + `m28c-fanctl`，启用内核 `CONFIG_THERMAL_GOV_USER_SPACE` 接管 `pwm1`，带迟滞状态机与 `/tmp/m28c-fan-manual` 手动覆盖
- **4 线 PWM 支持**：构建脚本自动将 M28C DTS 中 `pwm3` 周期由 `1000000 ns`（1 kHz）改为 `40000 ns`（25 kHz）
- **Docker 容器运行时**：预装 `dockerd` 29.6 + `docker` CLI + `docker-compose` + `containerd`/`runc` + LuCI `luci-app-dockerman` 管理页面（菜单：Docker），默认数据目录 `/opt/docker/`；内核已补齐 `veth`、`br_netfilter`、`iptables-nft`、cgroup（device/freezer/net_cls/net_prio）与 overlayfs 支持
- **SD 卡自动扩容（16G / 32G / 64G 通用）**：单一 640 MB 镜像即可适配任意容量 TF 卡。启动最早期的 preinit 钩子（`/lib/preinit/79_expand_storage` → `/usr/sbin/m28c-expand`）会在挂载 f2fs overlay 之前把 rootfs 分区（p2）扩到卡尾（保留 1 MiB），首次启动即按整卡容量格式化 overlay：64G 卡约 **59.3 GB** 可用，16G 卡约 **14.x GB** 可用
- 其它预装组件：Tailscale、ttyd 网页终端、watchcat、collectd 统计与 LuCI 统计视图、IPv6 热插拔、USB 唤醒

## 目录结构

```text
build-local.sh            # 一键 prepare / build 构建脚本
.config                   # ImmortalWrt 内核与软件包配置
feeds.conf.append         # QModem feed 追加行
files/                    # 覆盖到固件根文件系统 etc/、usr/、www/ 的自定义文件（含仪表盘视图、首页、preinit 扩容钩子）
luci-app-m28c-fan/        # 自建 LuCI 风扇控制应用（含 Makefile、JS 视图、ACL、菜单）
package/m28c-expand/      # 本地软件包：SD 卡自动扩容工具 m28c-expand（C 源码 + Makefile）
docs/                     # 《M28C 固件与风扇控制使用维护手册》
```

## 编译方法

环境要求：Ubuntu 22.04/24.04 或 WSL2 Ubuntu（源码必须放在 ext4 文件系统，不要放 NTFS/Windows 挂载目录）。

```bash
sudo apt update && sudo apt install -y build-essential clang flex bison \
  g++ gawk gcc-multilib g++-multilib gettext git libncurses-dev \
  libssl-dev python3 python3-setuptools python3-pyelftools swig \
  rsync unzip zlib1g-dev file wget jq

cp -r . /path/to/m28c-build && cd /path/to/m28c-build
./build-local.sh prepare   # 拉取源码与 feeds、应用配置与 DTS 补丁、下载依赖
./build-local.sh build     # 编译固件
```

产物：`immortalwrt-rockchip-armv8-widora_mangopi-m28c-squashfs-sysupgrade.img.gz`

## 安全与脱敏说明

本仓库为公开存档，**不含任何真实凭据**：

- `files/etc/board.d/99-m28c` 中的 Wi-Fi 密码已替换为占位符 `CHANGE-ME-WIFI-PASSWORD`，实际编译前请改为自己的密码（至少 8 位）。
- 设备 root 密码、APN、SIM 卡信息等请按需在编译后或首次启动时自行设置，不要提交到仓库。
- 完整使用与维护说明见 `docs/M28C固件与风扇控制使用维护手册.docx`。

## 固件镜像

编译好的 squashfs-sysupgrade 镜像放在本仓库 **Releases** 中，可直接通过 LuCI「系统 → 备份/升级」在线升级，或按手册整卡烧录 TF 卡。

## Docker 说明

- 首次启动会自动启用 `dockerd`（`/etc/init.d/dockerd`），并在网络/防火墙中创建 `docker0` 与 `docker` 区域；可在 LuCI 的 **Docker** 菜单管理容器、镜像、网络与 compose。
- 默认数据目录为 `/opt/docker/`（UCI `dockerd.globals.data_root`），位于已自动扩容的 overlay 上（64G 卡约 59 GB 可用），可直接拉取大型镜像。
- 若 `docker pull` 拉取缓慢，可在 `/etc/config/dockerd` 的 `globals` 段配置 `list registry_mirrors`，或使用 `docker pull <镜像源>/<镜像>`。
- 本固件使用 `firewall4`（nftables）与 `iptables-nft`，Docker 基本网络可用；如遇复杂规则兼容问题，可按 `/etc/config/dockerd` 内注释切换 fw3/iptables-legacy。

## SD 卡自动扩容说明

- 镜像本身仍是固定的 640 MB 布局（p1 64 MB boot + p2 512 MB rootfs），因此 **16G、32G、64G 等任意 ≥1GB 的 TF 卡都能直接烧录同一镜像**。
- 每次启动的 preinit 阶段会检查 rootfs 分区 p2 之后是否还有未用空间：若有，则改写 MBR 中 p2 的大小字段并通过 `BLKPG_RESIZE_PARTITION` 通知内核，随后 fstools 创建 loop 设备时即按整卡剩余容量工作。
  - 首次启动（新烧录 / sysupgrade 全量写盘后）：f2fs overlay 直接按扩容后的分区格式化，`df -h /` 显示整卡可用空间（实测 64G 卡为 59.3G，可用 58.6G）。
  - 已扩容的卡再次启动：检测到没有新增空间，直接跳过（`dmesg | grep m28c-expand` 可看到扩容日志）。
- 扩容失败不会阻塞启动：镜像布局与 squashfs 根文件系统保持不变，最多退回到原 512 MB 分区。
- 查看状态：`dmesg | grep m28c-expand`；预演计算（不写盘）：`/usr/sbin/m28c-expand --dry-run`。
- sysupgrade 升级时由于分区表已变化，会提示 `Partition layout has changed. Full image will be written.` 并整盘写入镜像（配置仍通过 p1 备份自动保留），重启后再次自动扩容。

## 许可与来源

基于 [ImmortalWrt](https://github.com/immortalwrt/immortalwrt) 与 [QModem](https://github.com/FUjr/QModem) 构建；自定义脚本与 LuCI 应用按 MIT 许可使用。
