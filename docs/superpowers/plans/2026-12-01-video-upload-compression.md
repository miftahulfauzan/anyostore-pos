# Product Video Upload Compression Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Accept product videos up to 512 MiB, compress them on the backend while preserving good quality, and remove temporary source files.

**Architecture:** Upload video as multipart to a private temporary directory, validate and transcode with FFmpeg/ffprobe, then persist only the verified MP4 using the existing media-storage path. Keep image uploads unchanged.

**Tech Stack:** Next.js, Express, Multer, FFmpeg, ffprobe.

**Spec:** docs/superpowers/specs/2026-12-01-video-upload-compression-design.md

## Global Constraints

- Keep the product limit at one video and allow only MP4/WebM inputs.
- The 20 MiB target is soft; use CRF 22 quality-first encoding and allow larger results.
- Delete the temporary original only after the compressed output is persisted; clean temporary files on failures too.
- Do not use user filenames in filesystem paths or pass shell strings to FFmpeg.
- Preserve the existing media storage mode and product authorization rules.

## Review Focus

- Reject oversized files and spoofed MIME types before storing them as product media.
- A failed/invalid transcode leaves no temporary files and no new media row.
- Successful transcode saves a valid MP4 and removes its source temporary file.
- Both product creation and edit screens route video through the new upload flow while images keep the current flow.
- Upload progress does not imply compression is complete; the UI reports processing until the response returns.

---

### Task 1: Add a disk-backed video transcode endpoint

**Files:**
- Modify: backend/src/routes/products.js
- Modify: backend/src/media-storage.js
- Modify: backend/Dockerfile.production

**Interfaces:**
- Add a video-specific authenticated route accepting one multipart field named video.
- Accept a branch_id query parameter through the existing writableBranchId() policy.
- Return the saved media id/path only after output validation and persistence.

- [ ] Add private temporary upload handling with a 512 MiB input limit and cleanup on every exit.
- [ ] Validate the input signature and use ffprobe/FFmpeg with argument arrays, a bounded processing time, H.264/AAC output, CRF 22, and a 1920-pixel maximum dimension.
- [ ] Persist the compressed file through the existing media storage helper; recheck the product video limit before inserting the media row.
- [ ] Install FFmpeg in the production backend image.

### Task 2: Route product video UI through the transcode endpoint

**Files:**
- Modify: frontend/app/lib/media-upload.js
- Modify: frontend/app/products/new/page.js
- Modify: frontend/app/products/[id]/edit/page.js

**Interfaces:**
- Add a multipart video uploader that reports upload progress and sends credentials.
- Keep uploadMediaData() for images and other small media.

- [ ] Raise the UI video selection limit to 512 MiB and show the accepted type/size and soft 20 MiB target.
- [ ] Use the new uploader for videos in both create and edit flows, with a separate processing status after upload reaches 100%.
- [ ] Review the final diff for branch selection, authentication, cleanup, and UI state behavior; do not run tests unless requested.
