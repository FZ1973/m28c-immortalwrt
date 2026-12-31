/*
 * m28c-expand - grow the M28C rootfs partition to use the whole SD card.
 *
 * The M28C firmware image is a small (640 MB) disk image with a fixed
 * layout: p1 = 64 MB boot partition, p2 = 512 MB rootfs (squashfs followed
 * by the f2fs overlay).  Flash the same image on a 16 GB or 64 GB card and
 * the tail of the card is simply unused.
 *
 * This helper runs from /lib/preinit/79_expand_storage, i.e. before fstools
 * (mount_root) creates the loop-backed f2fs overlay.  It rewrites the MBR
 * size field of the rootfs partition so that it ends at the end of the card
 * and resizes the in-kernel partition with BLKPG_RESIZE_PARTITION.  fstools
 * then formats the f2fs overlay at full capacity on first boot (an existing
 * overlay is left untouched).  Failures are non-fatal: boot continues with
 * the original 512 MB partition.
 *
 * Build: OpenWrt toolchain (musl), see package Makefile.
 */
#define _GNU_SOURCE
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <unistd.h>

#include <linux/blkpg.h>
#include <linux/fs.h>

#define MBR_SECTOR_SIZE   512
#define MBR_PART_OFFSET   446
#define MBR_PART_ENTRIES  4
#define MBR_PART_SIZE     16
#define MBR_SIG_OFFSET    510

/* Keep the last 1 MiB of the card unused (alignment + safety margin). */
#define TAIL_RESERVE_SECTORS  2048ULL
#define ALIGN_SECTORS         2048ULL
/* Only bother expanding when at least 64 MiB is gained. */
#define MIN_GROW_SECTORS      (64ULL * 2048ULL)

static int kmsg_fd = -1;

static void log_msg(const char *fmt, ...)
{
	char buf[512];
	va_list ap;
	int n;

	va_start(ap, fmt);
	n = vsnprintf(buf, sizeof(buf), fmt, ap);
	va_end(ap);
	if (n < 0)
		return;
	if (n >= (int)sizeof(buf))
		n = sizeof(buf) - 1;

	fprintf(stderr, "m28c-expand: %s\n", buf);

	if (kmsg_fd < 0)
		kmsg_fd = open("/dev/kmsg", O_WRONLY | O_CLOEXEC);
	if (kmsg_fd >= 0) {
		char kb[600];
		int kn = snprintf(kb, sizeof(kb), "<6>m28c-expand: %.*s\n", n, buf);
		if (kn > 0)
			(void)!write(kmsg_fd, kb, (size_t)kn);
	}
}

static int read_u64_file(const char *path, uint64_t *out)
{
	FILE *f = fopen(path, "r");
	unsigned long long v;

	if (!f)
		return -1;
	if (fscanf(f, "%llu", &v) != 1) {
		fclose(f);
		return -1;
	}
	fclose(f);
	*out = (uint64_t)v;
	return 0;
}

static uint32_t le32(const unsigned char *p)
{
	return (uint32_t)p[0] | ((uint32_t)p[1] << 8) |
	       ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

static void put_le32(unsigned char *p, uint32_t v)
{
	p[0] = v & 0xff;
	p[1] = (v >> 8) & 0xff;
	p[2] = (v >> 16) & 0xff;
	p[3] = (v >> 24) & 0xff;
}

struct root_part {
	char disk[64];       /* e.g. mmcblk1 */
	char part[64];       /* e.g. mmcblk1p2 */
	char disk_dev[96];   /* /dev/mmcblk1 */
	char part_dev[96];   /* /dev/mmcblk1p2 */
	int partno;
};

/* Read the first 4 bytes of a block device, return 1 if squashfs ("hsqs"). */
static int is_squashfs(const char *dev)
{
	unsigned char magic[4];
	int fd = open(dev, O_RDONLY | O_CLOEXEC);
	ssize_t n;

	if (fd < 0)
		return 0;
	n = read(fd, magic, sizeof(magic));
	close(fd);
	return n == 4 && memcmp(magic, "hsqs", 4) == 0;
}

/*
 * Find the partition that carries the squashfs rootfs.  Only partitioned
 * MMC/SD block devices are considered.
 */
static int find_root_part(struct root_part *rp)
{
	DIR *bd = opendir("/sys/block");
	struct dirent *de;

	if (!bd)
		return -1;

	while ((de = readdir(bd)) != NULL) {
		char disk_sys[256], part_dir[320];
		DIR *pd;
		struct dirent *pe;

		if (de->d_name[0] == '.')
			continue;
		if (strncmp(de->d_name, "mmcblk", 6) != 0)
			continue;

		snprintf(part_dir, sizeof(part_dir), "/sys/block/%s", de->d_name);
		pd = opendir(part_dir);
		if (!pd)
			continue;

		while ((pe = readdir(pd)) != NULL) {
			const char *p = pe->d_name;
			const char *num;
			char *end;
			long n;
			char dev[128];

			if (strncmp(p, de->d_name, strlen(de->d_name)) != 0)
				continue;
			if (p[strlen(de->d_name)] != 'p')
				continue;
			num = p + strlen(de->d_name) + 1;
			if (*num < '0' || *num > '9')
				continue;
			n = strtol(num, &end, 10);
			if (*end != '\0' || n < 1 || n > 4)
				continue;

			snprintf(dev, sizeof(dev), "/dev/%s", p);
			if (!is_squashfs(dev))
				continue;

			memset(rp, 0, sizeof(*rp));
			snprintf(rp->disk, sizeof(rp->disk), "%s", de->d_name);
			snprintf(rp->part, sizeof(rp->part), "%s", p);
			snprintf(rp->disk_dev, sizeof(rp->disk_dev), "/dev/%s", de->d_name);
			snprintf(rp->part_dev, sizeof(rp->part_dev), "%s", dev);
			rp->partno = (int)n;
			closedir(pd);
			closedir(bd);
			return 0;
		}
		closedir(pd);
		(void)disk_sys;
	}

	closedir(bd);
	return -1;
}

int main(int argc, char **argv)
{
	struct root_part rp;
	char path[320];
	uint64_t disk_sectors, part_start, part_size;
	unsigned char mbr[MBR_SECTOR_SIZE];
	unsigned char new_mbr[MBR_SECTOR_SIZE];
	int dry_run = 0, fd = -1, i, idx;
	uint32_t cur_size32, new_size32;
	uint64_t new_size;
	int rc = 1;

	for (i = 1; i < argc; i++) {
		if (!strcmp(argv[i], "--dry-run") || !strcmp(argv[i], "-n"))
			dry_run = 1;
		else if (!strcmp(argv[i], "--help") || !strcmp(argv[i], "-h")) {
			printf("Usage: %s [--dry-run]\n", argv[0]);
			return 0;
		} else {
			fprintf(stderr, "Unknown option: %s\n", argv[i]);
			return 2;
		}
	}

	if (find_root_part(&rp) != 0) {
		log_msg("rootfs partition (squashfs) not found, skip");
		return 1;
	}

	snprintf(path, sizeof(path), "/sys/block/%s/size", rp.disk);
	if (read_u64_file(path, &disk_sectors) != 0) {
		log_msg("cannot read disk size (%s)", path);
		return 1;
	}
	snprintf(path, sizeof(path), "/sys/block/%s/%s/start", rp.disk, rp.part);
	if (read_u64_file(path, &part_start) != 0) {
		log_msg("cannot read partition start (%s)", path);
		return 1;
	}
	snprintf(path, sizeof(path), "/sys/block/%s/%s/size", rp.disk, rp.part);
	if (read_u64_file(path, &part_size) != 0 || part_size > 0xFFFFFFFFULL) {
		log_msg("cannot read partition size (%s)", path);
		return 1;
	}

	fd = open(rp.disk_dev, dry_run ? O_RDONLY : O_RDWR | O_CLOEXEC);
	if (fd < 0) {
		log_msg("cannot open %s: %s", rp.disk_dev, strerror(errno));
		return 1;
	}
	if (pread(fd, mbr, sizeof(mbr), 0) != (ssize_t)sizeof(mbr)) {
		log_msg("cannot read MBR from %s", rp.disk_dev);
		goto out;
	}
	if (mbr[MBR_SIG_OFFSET] != 0x55 || mbr[MBR_SIG_OFFSET + 1] != 0xaa) {
		log_msg("no MBR signature on %s, skip", rp.disk_dev);
		goto out;
	}

	idx = rp.partno - 1;
	if (idx < 0 || idx >= MBR_PART_ENTRIES) {
		log_msg("invalid partition number %d", rp.partno);
		goto out;
	}

	for (i = 0; i < MBR_PART_ENTRIES; i++) {
		const unsigned char *e = mbr + MBR_PART_OFFSET + i * MBR_PART_SIZE;
		uint8_t type = e[4];
		uint32_t start = le32(e + 8);
		uint32_t size = le32(e + 12);

		if (type == 0x05 || type == 0x0f || type == 0x85) {
			log_msg("extended partition found in MBR, skip");
			goto out;
		}
		if (i == idx)
			continue;
		if (type != 0 && (start > part_start || (uint64_t)start + size > part_start)) {
			log_msg("partition %d is not the last partition on disk, skip", rp.partno);
			goto out;
		}
	}

	{
		const unsigned char *e = mbr + MBR_PART_OFFSET + idx * MBR_PART_SIZE;
		uint32_t start = le32(e + 8);

		if (start != (uint32_t)part_start || le32(e + 12) != (uint32_t)part_size) {
			log_msg("MBR entry %d (start %u, size %u) does not match kernel (%llu, %llu), skip",
				rp.partno, start, le32(e + 12),
				(unsigned long long)part_start,
				(unsigned long long)part_size);
			goto out;
		}
	}
	cur_size32 = (uint32_t)part_size;

	if (disk_sectors <= part_start) {
		log_msg("disk size smaller than partition start, skip");
		goto out;
	}

	{
		uint64_t avail = disk_sectors - part_start;
		uint64_t reserve = TAIL_RESERVE_SECTORS;

		if (avail <= reserve) {
			log_msg("no free space after %s", rp.part);
			goto out;
		}
		new_size = (avail - reserve) / ALIGN_SECTORS * ALIGN_SECTORS;
	}
	if (new_size > 0xFFFFFFFFULL)
		new_size = 0xFFFFFFFFULL & ~(ALIGN_SECTORS - 1);

	if (new_size <= (uint64_t)cur_size32 ||
	    new_size - (uint64_t)cur_size32 < MIN_GROW_SECTORS) {
		/* Already expanded (or card barely larger than the image). */
		rc = 0;
		goto out;
	}

	if (dry_run) {
		printf("root part : %s (disk %s, p%d)\n", rp.part_dev, rp.disk_dev, rp.partno);
		printf("disk      : %llu sectors (%llu MiB)\n",
		       (unsigned long long)disk_sectors,
		       (unsigned long long)(disk_sectors / 2048));
		printf("part start: %llu sectors (%llu MiB)\n",
		       (unsigned long long)part_start,
		       (unsigned long long)(part_start / 2048));
		printf("part size : %llu sectors (%llu MiB)\n",
		       (unsigned long long)part_size,
		       (unsigned long long)(part_size / 2048));
		printf("new size  : %llu sectors (%llu MiB, +%llu MiB)\n",
		       (unsigned long long)new_size,
		       (unsigned long long)(new_size / 2048),
		       (unsigned long long)((new_size - cur_size32) / 2048));
		rc = 0;
		goto out;
	}

	memcpy(new_mbr, mbr, sizeof(mbr));
	new_size32 = (uint32_t)new_size;
	put_le32(new_mbr + MBR_PART_OFFSET + idx * MBR_PART_SIZE + 12, new_size32);

	if (pwrite(fd, new_mbr + MBR_PART_OFFSET, MBR_PART_ENTRIES * MBR_PART_SIZE,
		   MBR_PART_OFFSET) != MBR_PART_ENTRIES * MBR_PART_SIZE) {
		log_msg("failed to write MBR on %s: %s", rp.disk_dev, strerror(errno));
		goto out;
	}
	if (fsync(fd) != 0) {
		log_msg("fsync(%s) failed: %s", rp.disk_dev, strerror(errno));
		goto out;
	}

	/* Verify what is on disk before touching the running kernel. */
	{
		unsigned char chk[MBR_SECTOR_SIZE];

		if (pread(fd, chk, sizeof(chk), 0) != (ssize_t)sizeof(chk) ||
		    memcmp(chk, new_mbr, sizeof(chk)) != 0) {
			log_msg("MBR verify failed on %s", rp.disk_dev);
			goto out;
		}
	}

	{
		struct blkpg_partition bp;
		struct blkpg_ioctl_arg arg;

		memset(&bp, 0, sizeof(bp));
		bp.start = (long long)part_start * MBR_SECTOR_SIZE;
		bp.length = (long long)new_size * MBR_SECTOR_SIZE;
		bp.pno = rp.partno;
		memset(&arg, 0, sizeof(arg));
		arg.op = BLKPG_RESIZE_PARTITION;
		arg.datalen = sizeof(bp);
		arg.data = &bp;

		if (ioctl(fd, BLKPG, &arg) != 0) {
			log_msg("BLKPG_RESIZE_PARTITION(%s) failed: %s "
				"(MBR updated; expansion will apply on next boot)",
				rp.part_dev, strerror(errno));
			rc = 2;
			goto out;
		}
	}

	{
		uint64_t now_size = 0;

		snprintf(path, sizeof(path), "/sys/block/%s/%s/size", rp.disk, rp.part);
		(void)read_u64_file(path, &now_size);
		log_msg("%s expanded: %llu -> %llu MiB (disk %llu MiB)",
			rp.part,
			(unsigned long long)(cur_size32 / 2048),
			(unsigned long long)(new_size / 2048),
			(unsigned long long)(disk_sectors / 2048));
		if (now_size != new_size)
			log_msg("warning: kernel reports %llu sectors, expected %llu",
				(unsigned long long)now_size,
				(unsigned long long)new_size);
	}
	rc = 0;

out:
	if (fd >= 0)
		close(fd);
	if (kmsg_fd >= 0)
		close(kmsg_fd);
	return rc;
}
