import { describe, expect, it } from "vitest";
import { formatBytes, ROOM_PER_VIDEO_BYTES, ROOM_RESERVE_BYTES, roomShortfall } from "./disk-room";

const MB = 1024 * 1024;
const GB = 1024 * MB;

describe("roomShortfall", () => {
  const needed = ROOM_RESERVE_BYTES + 3 * ROOM_PER_VIDEO_BYTES;

  it("lets the videos start when exactly enough room is free", () => {
    expect(roomShortfall(needed, 3)).toBeNull();
  });

  it("says how much is free and how much is needed when one byte short", () => {
    expect(roomShortfall(needed - 1, 3)).toBe(
      "Máy chỉ còn 1,4 GB trống, cần khoảng 1,4 GB để tạo 3 video.",
    );
  });
});

describe("formatBytes", () => {
  it("shows whole megabytes under a gigabyte", () => {
    expect(formatBytes(320 * MB)).toBe("320 MB");
    expect(formatBytes(1)).toBe("1 MB");
    expect(formatBytes(0)).toBe("0 MB");
  });

  it("shows one decimal with a comma from a gigabyte", () => {
    expect(formatBytes(GB)).toBe("1,0 GB");
    expect(formatBytes(12.4 * GB)).toBe("12,4 GB");
  });
});
