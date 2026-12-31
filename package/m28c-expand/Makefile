include $(TOPDIR)/rules.mk

PKG_NAME:=m28c-expand
PKG_VERSION:=1.0
PKG_RELEASE:=1

PKG_LICENSE:=GPL-2.0-only

include $(INCLUDE_DIR)/package.mk

define Package/m28c-expand
  SECTION:=utils
  CATEGORY:=Utilities
  TITLE:=M28C auto-expand rootfs partition to fill the SD card
endef

define Package/m28c-expand/description
  Preinit helper for Widora MangoPi M28C.  Grows the rootfs partition of
  the SD card image to the end of the card (e.g. 16 GB or 64 GB) before
  fstools creates the f2fs overlay, so a single 640 MB image uses the
  whole card.
endef

define Build/Prepare
	mkdir -p $(PKG_BUILD_DIR)
	$(CP) ./src/* $(PKG_BUILD_DIR)/
endef

define Build/Compile
	$(TARGET_CC) $(TARGET_CFLAGS) $(TARGET_LDFLAGS) -Wall -Wextra -O2 \
		-o $(PKG_BUILD_DIR)/m28c-expand $(PKG_BUILD_DIR)/m28c-expand.c
endef

define Package/m28c-expand/install
	$(INSTALL_DIR) $(1)/usr/sbin
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/m28c-expand $(1)/usr/sbin/m28c-expand
endef

$(eval $(call BuildPackage,m28c-expand))
