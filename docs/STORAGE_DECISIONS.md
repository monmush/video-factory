# Disk space

Owns what the app keeps on the Mac, what it deletes by itself and when, and how copies inside the data folder are made.

**Status.** Updated 10 December 2026. Built 4 December 2026 and driven in the built app in fixture mode on a copy of real data; reviewed once and the findings fixed. Part 1 changes nothing the operator can do. Part 2 (archiving a batch) was agreed with the owner the same day. Not yet run on the data folder in use.

Code: `src/shared/video-storage.ts` (which files a finished video no longer needs and which a packed video keeps; pure, tested), `src/main/video/trim.ts`, `src/main/storage.ts` (the pass, the sizes), `src/main/storage-rules.ts` (pure rules, tested), `src/main/share-file.ts`, `src/shared/disk-room.ts` and `src/main/disk-space.ts` (room before paid work), `src/shared/archive.ts` (the 14 days), `src/main/ipc-activity.ts` (what counts as work on a batch), the archive pass in `src/main/video/runner/` (`packArchivedVideos`).

## What was measured

On this project's real data folders, 16 finished videos, 4 December 2026:

- A finished video's folder is 120–260 MB for the recent pipeline; its finished file is about 18 MB. At 30–40 videos a day that is about 5 GB a day.
- No code deleted media from a video folder, whatever happened to the video.
- Raw speaking clips (`speech-line-*.mp4`) are about half of a folder. Each is cut once into its scene clips (`shot-NN.mp4`) and joined into `dialogue.mp3`; after the video is finished nothing reads it: a fix that remakes one speaking line takes the other lines from the dialogue file named in the record, not from their raw clips (`src/shared/video-fix.ts`).
- Clips set aside by the checks (`*-rejected-K*`, `*-cut-K*`), the files of versions older than "Bản trước", the other subtitle variant of the finished file and old-way `audio-NN.mp3` are named by nothing.
- 26% of a data folder was the same bytes stored twice: series material and look pictures beside the video's own files, and a product's cut-out copied into every video that shows it (cut-outs are no longer made since 7 December; old ones stay while a video names them).
- The browser cache folders (300–600 MB in development folders) hold only the Vite development server's files. A packaged build loads from disk and has none, so nothing was built for them.

## Copies inside the data folder share disk space

`copyFile(..., COPYFILE_FICLONE)` does **not** make a copy-on-write clone on macOS under Electron 45 (Node 24, libuv 1.52) or Node 22: the copy gets its own blocks. `/bin/cp -c` does clone, and falls back to a plain copy on a file system that cannot. Checked by comparing the physical block address of source and copy (`fcntl` `F_LOG2PHYS_EXT`), which is the only reliable test: `du` and Finder count a clone at full size either way.

So every copy whose two ends are inside the data folder goes through `shareFile` (`src/main/share-file.ts`): remove the destination, `/bin/cp -c` on macOS, otherwise or on failure a plain copy. A clone takes no room until one side changes, and neither side can overwrite the other, which is why hard links stay rejected (see [series material](SERIES_MATERIAL_DECISIONS.md), "Storage"). A clone keeps the source's modification time.

Not through `shareFile`: files brought in from the user's own folders, and saved videos, which go to a folder the user chose.

**Sizes shown are file sizes.** The app cannot ask the system how much of a file is shared, so "Dung lượng" adds up file sizes, as Finder does. Real use is lower by whatever is shared.

## A finished video gives up what nothing reads

Rule (`spentEntries`): for a video that is finished (status done with a finished file) and not being re-cut, an entry of its folder is removed when no text anywhere in `job.json` names it (the cut in use and "Bản trước" both count; the raw clip of a speaking segment does not count as being named, and neither does the recording of a line read by a voice model, `speech-<id>.mp3`, since 7 December 2026: both are needed only until the dialogue file is made; a clip whose voice was replaced is the segment's clip too, while the clip the model made with its own voice stays named under `swap.own` and is kept, because "Giọng" replaces the voice again from it) and it is either a media file or one of the work folders `assembly`, `recut`, `speech-work`, `*.check`. Records (`.json`, `.md`, anything unknown) always stay.

Reading every text in the record, instead of a list of known fields, means a file field added later is kept without touching this rule.

When: after the record of a video that became finished, or whose re-cut ended, is written to disk, and for every finished video in the pass. The list is worked out first; the files are removed in one step only if the video's record has not changed meanwhile, so a fix started in between loses nothing. Removing only after the write means a quit can never leave a record on disk that names a removed file.

Never touched: a video that is not finished (failed, stopped, waiting and running videos keep everything, because resuming needs it), and a folder that still holds the files of the old way of making videos (`oldFiles`), because the old record kept beside it (`job-cach-cu.json`) names files the current record does not.

`HYAN_KEEP_WORK_FILES=1` switches this off, for looking at raw clips during development.

Measured on the copy: 6 of 9 finished videos gave up 489 MB (1.8 GB of media became 1.4 GB); recent videos go from 120–260 MB to 64–116 MB. After it, on a video that had lost its raw clips: one scene made again, "Bản trước", a second fix and the subtitle switch all finished, and the files of the version that dropped out were removed.

## The pass

Fifteen seconds after the runner has loaded and then every six hours while the app stays open (`tidyStorage`), each step on its own so one failure does not stop the next, with one line in the log:

1. Finished videos give up what nothing reads (above).
2. Videos of batches archived 14 days ago are packed (below).
3. Temp files of an earlier run next to the JSON records, everywhere in the data folder; unfinished downloads older than a day (`assets/*/*.part`, `voices/*.tmp.mp3`, `voices/*.download`).
4. Look pictures in `_look` that `look.json` no longer names, once they are ten minutes old. Each save of a video used to leave the replaced pictures behind. A series with a video at work is skipped, because that video may already hold the path of a picture that was replaced a moment ago.
5. Existing duplicates, until one pass has handled every file: media files of 64 KB or more under `media/` and `assets/` with the same size and the same SHA-256 are replaced by clones of one of them. The clone is made under a temp name; the check that neither file changed since it was read (same inode, size and modification time) and the rename happen in one synchronous step, so nothing in the app can write in between. `storage.json` records `duplicatesSharedAt` only when no file was skipped (written within the last minute, unreadable, or changed meanwhile); the step is skipped from then on, since new copies are clones from the start.

"At work" means running, waiting, being staged, being planned or being re-cut.

Nothing in `voices/` is removed except the two temp patterns: a voice file can be in use by several characters and videos, the folder is small, and a wrongly removed voice would be paid for again and sound different.

## Room before paid work

A video that runs out of disk in the middle loses results that were paid for. Before a video starts or resumes spending, before "Giữ để tạo hết N video" and before the Kịch bản hold "Giữ để tạo N video" (`src/main/make-order.ts`), the app needs 1 GB free plus 150 MB for each video it is about to start; otherwise it refuses with "Máy chỉ còn … trống, cần khoảng … để tạo N video." The numbers are in `src/shared/disk-room.ts`. Trying one failed scene again is checked too. Not checked: the automatic resume at launch, fixes, staging. If the free space cannot be read the video starts.

## "Dung lượng" in Cài đặt

Cài đặt → Hệ thống → "Dung lượng": Video (everything in the batches' folders), Tư liệu (what series keep: material, look, intro and outro), Thư viện (library pictures and voices), and "Còn trống trên máy". Figures only; there is nothing to press because part 1 needs no decision from the operator.

## Paid requests in flight (9 December 2026)

`attempts/` holds one small file per paid submit whose answer is not known yet: what was about to be sent, written before the POST and removed once the request id is in `requests.jsonl` or the app knows fal never got it. On start a file is removed only when no step mark and no order refers to it and it is older than a day by its own modification time. `orders.json` holds the paid orders of blocking calls (library pictures, voice samples made in the dialog, cleaned place photos, paid text calls): the request id, then the result, until it is delivered; an order older than seven days is dropped. An `orders.json` that cannot be understood is kept beside it as `orders.unreadable-<time>.json` and the app starts an empty one. Orders that were open at that moment can then be bought again. A file the app cannot read at all (permissions, a disk error) is never overwritten. See [video generation](VIDEO_GENERATION_DECISIONS.md), "Never pay twice".

## A full copy of the data

Cài đặt → Chung → "Xuất toàn bộ dữ liệu sử dụng" → "Xuất" → "Toàn bộ dữ liệu" writes everything a user has into one file, so the owner can open that user's data on his own Mac and look at it. Refused while a video is being made.

**What travels.** The records at the top of the data folder (`*.json`, `*.jsonl`) and everything under `activity/`, `assets/`, `logs/`, `media/` and `voices/`. **What never travels:** `secrets.json` (the product key), `storage.json` (so the receiver shares duplicates again), `orders.json` and `attempts/` (paid requests of the other account still to be fetched or found), the browser's own folders (caches, cookies, local storage) and `claude-chat/`, `claude-code/`, temp and unfinished files, and Finder's dotfiles. The rule is one pure function (`copyDecision`, `src/shared/data-copy.ts`) used both to pack and to unpack, so a made-up file cannot write anything else. A file whose name the app could not open safely is left out and counted in the manifest as `skipped`.

**The file.** `toan-bo-du-lieu-<date>.vfdata` in Tải về: a standard zip of stored entries, zip64 where a size, an offset or the count needs it, readable by `unzip` and Archive Utility. `data.json` comes first: format, version, time, app version, install id, platform, file count and bytes. It is written under `<name>.part` and renamed when complete. A file removed by the pass while the copy is written is left out; sizes in the file are the bytes actually written. A copy stores shared files in full, so it can be larger than the folder's real use on disk; the receiver's first pass shares them again. The app checks free room first (the copy plus 256 MB).

**Opening a copy.** "Nhập" accepts the file only when the developer features and test profiles are on. It never merges into the receiver's data: it becomes a new test profile "Dữ liệu <day-month hour:minute>" and the app restarts into it. Before that, every video that would resume by itself is stopped as if "Dừng" had been pressed, and every request it had sent from the other Mac is forgotten (`stoppedWithNothingInFlight`, `src/shared/paid-work.ts`), so nothing is asked of the provider about another account's requests. A result that had already arrived but was not yet downloaded is still fetched from its link. `saveFolder` in `settings.json` is cleared, because it names a folder on the other Mac. Without test profiles the app says the file cannot be imported there.

## Archiving a batch

Agreed with the owner on 4 December 2026, after he rejected deleting by age alone: the app deletes what the operator can see only after the operator said the batch is done, and then only after 14 days.

After part 1 a video still keeps about 70 MB, over 2 GB a day at 30–40 videos. The finished file is about 18 MB.

**Archiving.** "Lưu trữ" in the batch's menu in the sidebar, behind a confirm that says what will be deleted after 14 days. Refused while a video of the batch is at work. An archived batch is unpinned and moves in the sidebar behind "Đã xong N", with the batches marked done. On the series page it sits in a closed group "Đã lưu trữ" under "Gần đây", with the days left.

**Coming back.** An archived batch opens like any other. Any work on it brings it back by itself: every IPC call that names the batch counts as work, except the ones listed in `src/main/ipc-activity.ts` (watching, choosing videos to download, the delivery speed, downloading, stopping, deleting). "Khôi phục" in the menu does the same. Coming back resets the 14 days; nothing is deleted before the batch is archived again for 14 days.

**After 14 days** (`ARCHIVE_DAYS`, fixed, not a setting), in the pass, for each finished video of the batch:

1. The finished file must be on disk and not empty. Otherwise the video is left alone, because its pictures and clips are what could rebuild it.
2. A small JPEG copy of each scene picture is written to `small/<picture>.jpg` (about 80 KB each).
3. The record gets `packedAt` and loses "Bản trước". This is written only if the batch still carries the same archive time and the video's record has not changed since step 1; it waits in line behind any change to the workspace that is already on its way, so a batch brought back a moment ago is seen as brought back.
4. Every media file and work folder is removed except the finished file, `dialogue.mp3` and `small/`.

A video with `packedAt` whose files are still there (the app quit between 3 and 4) loses them in the next pass. Videos that are not finished, and folders with old-way files, are never packed.

**What a packed video can still do.** Watch, download, change the delivery speed, copy the script, "Tạo bản khác". The scene tiles show the small pictures (`hyan-media://video/…` falls back to them). It cannot be fixed scene by scene (the app says "Video này đã lưu trữ quá 14 ngày, không sửa từng cảnh được nữa"), switched between subtitles on and off, or taken back to "Bản trước". Packing is not undone by bringing the batch back.

**Series material ("Tư liệu").** After the videos of a due batch are packed, the series loses the pictures and silent clips that came from packed videos of that batch, except: items from a video that was downloaded (`kept`, or the video has `savedAt`), items another video has used, and a picture whose clip stays. This runs in every pass for every due batch, so an interrupted pass is completed later; a series with a video at work is skipped until a later pass. Measured on the copy: the batch went from 1.0 GB to 236 MB and its material from 336 MB to 91 MB.

Choices made while building, for the owner to judge:

- Unfinished videos of an archived batch keep everything.
- 14 days is one fixed number.
- A refused action (a fix on a packed video) still brings the batch back, because the operator was working on it.
- A rename counts as work.

Left open:

- A deleted script card with a made video keeps its folder for good today.
- Archiving a whole series, and a reminder to archive old batches. Without archiving nothing beyond part 1 is ever removed.
- Finished files are never removed by the app; deleting a batch or a series moves its folder to the Trash, so the room returns when the Trash is emptied.

Considered and left: storing silent clips re-encoded (about 18 MB less a video, one more encoding step before the finished file, so a quality question to judge on real videos); stills as lossless WebP (about 5 MB less a video, every reader and every provider upload would have to accept it).
