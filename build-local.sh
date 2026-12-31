#!/usr/bin/env bash
# =============================================================================
# Local build helper for Widora / MangoPi M28C V1.61 + RM500Q-GL
# Base: ImmortalWrt openwrt-25.12 + FUjr/QModem
#
# Requirements: Ubuntu 22.04/24.04 or WSL2 Ubuntu (ext4 filesystem, NOT NTFS):
#   sudo apt update && sudo apt install -y build-essential clang flex bison \
#     g++ gawk gcc-multilib g++-multilib gettext git libncurses-dev \
#     libssl-dev python3 python3-setuptools rsync unzip zlib1g-dev file wget jq
#
# Usage (run from this directory):
#   ./build-local.sh prepare   # clone source, add feeds, copy .config + files/, make defconfig, make download
#   ./build-local.sh build     # compile firmware (only run after your explicit go-ahead)
# =============================================================================
set -euo pipefail

# GNU configure refuses to run as root (WSL/Docker); required for root builds
export FORCE_UNSAFE_CONFIGURE=1

# WSL inherits Windows PATH entries containing parentheses (e.g. "Program Files (x86)"),
# which break OpenWrt/u-boot unquoted PATH=... command lines. Keep a clean Linux PATH.
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="${M28C_SRC:-$HERE/immortalwrt}"
BRANCH="${M28C_BRANCH:-openwrt-25.12}"
QMODEM_REPO="${QMODEM_REPO:-https://github.com/FUjr/QModem.git;main}"

# Standard 4-wire PWM fans expect ~25 kHz (40000 ns). Upstream M28C DTS uses
# 1 kHz (1000000 ns), which some fan controller ICs ignore (full speed always).
# Patch both the target files and any already-extracted kernel tree.
patch_dts() {
  for dts in \
    target/linux/rockchip/files/arch/arm64/boot/dts/rockchip/rk3528-mangopi-m28c.dts \
    build_dir/target-aarch64_generic_musl/linux-rockchip_armv8/linux-*/arch/arm64/boot/dts/rockchip/rk3528-mangopi-m28c.dts; do
    [ -f "$dts" ] || continue
    sed -i '/pwms = <&pwm3 0 1000000 0>;/s/1000000/40000/' "$dts"
  done
}

prepare() {
  echo "==> Preparing ImmortalWrt ($BRANCH) in $SRC"
  if [ ! -d "$SRC/.git" ]; then
    git clone --depth=1 --single-branch --branch "$BRANCH" \
      https://github.com/immortalwrt/immortalwrt.git "$SRC"
  fi

  cd "$SRC"
  cp feeds.conf.default feeds.conf
  grep -q '^src-git qmodem ' feeds.conf || printf '\nsrc-git qmodem %s\n' "$QMODEM_REPO" >> feeds.conf

  ./scripts/feeds update -a
  rm -rf "$SRC/feeds/luci/applications/luci-app-m28c-fan"
  cp -a "$HERE/luci-app-m28c-fan" "$SRC/feeds/luci/applications/"
  ./scripts/feeds update -i
  ./scripts/feeds install -a
  ./scripts/feeds install -a -f -p qmodem

  # Enable user_space thermal governor so the fan daemon can take over pwm1
  # from the kernel step_wise governor (which otherwise overwrites pwm1 every tick).
  for cfg in target/linux/rockchip/armv8/config-*; do
    grep -q '^CONFIG_THERMAL_GOV_USER_SPACE=y$' "$cfg" || echo 'CONFIG_THERMAL_GOV_USER_SPACE=y' >> "$cfg"
  done

  patch_dts

  # Local package: m28c-expand (grows rootfs partition to fill the SD card)
  rm -rf "$SRC/package/m28c-expand"
  cp -a "$HERE/package/m28c-expand" "$SRC/package/"

  cp "$HERE/.config" .config
  rm -rf files
  cp -a "$HERE/files" files
  chmod 644 files/etc/config/m28c-fan
  chmod 755 files/etc/board.d/99-m28c \
            files/etc/uci-defaults/99-m28c-defaults \
            files/etc/init.d/m28c-fancontrol \
            files/etc/hotplug.d/usb/20-m28c-usb-wakeup \
            files/etc/hotplug.d/iface/99-m28c-ipv6 \
            files/usr/bin/m28c-apn \
            files/usr/bin/m28c-fancontrol \
            files/usr/bin/m28c-fanctl \
            files/usr/bin/m28c-netinfo \
            files/lib/preinit/79_expand_storage

  make defconfig
  make download -j8
  echo "==> Preparation done. Review with: make menuconfig"
}

build() {
  [ -f "$SRC/.config" ] || { echo "Run '$0 prepare' first." >&2; exit 1; }
  cd "$SRC"
  patch_dts
  echo "==> Building firmware..."
  if ! make -j"$(nproc)"; then
    echo "==> Parallel build failed; retrying with -j1 V=s for a readable error." >&2
    make -j1 V=s
  fi
  echo "==> Image:"
  ls -lh bin/targets/rockchip/armv8/immortalwrt-rockchip-armv8-widora_mangopi-m28c-squashfs-sysupgrade.img.gz
}

case "${1:-}" in
  prepare) prepare ;;
  build)   build ;;
  *)       echo "Usage: $0 {prepare|build}" >&2; exit 1 ;;
esac
