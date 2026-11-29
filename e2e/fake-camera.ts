// The door test's pretend camera (U22). Chromium can play a video file in place of a real camera;
// before the tests start, this writes one that shows a member card's QR code. Made from code each
// run rather than committed, so the code it shows is readable here and no picture file is needed.
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { encode } from "uqr";

// A made-up member code in the server's shape: 32 upper-case hex characters (server members/codes.ts)
export const MEMBER_CODE = "0123456789ABCDEF0123456789ABCDEF";

// Where the video goes; playwright.config.ts hands this path to Chromium
export const FAKE_CAMERA_VIDEO = join(tmpdir(), "jeyos-member-qr.y4m");

const WIDTH = 640;
const HEIGHT = 480;
// Pixels per QR square: big and sharp, like a card held close to the lens
const SCALE = 10;

/** Playwright's global setup: writes the video before any browser opens. */
export default function writeFakeCameraVideo(): void {
  // The same error correction as the printed card (server members.routes.ts); border 4 is the white
  // margin a QR reader needs around the code
  const { data, size } = encode(MEMBER_CODE, { ecc: "M", border: 4 });
  const left = Math.floor((WIDTH - size * SCALE) / 2);
  const top = Math.floor((HEIGHT - size * SCALE) / 2);

  // Y4M is the plain video format Chromium's fake camera reads: a text header, then each frame as
  // raw brightness values (one byte a pixel) followed by two colour planes at quarter size, which
  // stay at 128, no colour, so the picture is black and white
  const brightness = Buffer.alloc(WIDTH * HEIGHT, 255);
  for (let y = 0; y < size * SCALE; y++) {
    for (let x = 0; x < size * SCALE; x++) {
      if (data[Math.floor(y / SCALE)]?.[Math.floor(x / SCALE)] === true) {
        brightness[(top + y) * WIDTH + left + x] = 0;
      }
    }
  }
  const colour = Buffer.alloc((WIDTH / 2) * (HEIGHT / 2) * 2, 128);
  // One frame, which Chromium plays over and over
  writeFileSync(
    FAKE_CAMERA_VIDEO,
    Buffer.concat([
      Buffer.from(`YUV4MPEG2 W${WIDTH} H${HEIGHT} F10:1 Ip A1:1 C420jpeg\nFRAME\n`),
      brightness,
      colour,
    ]),
  );
}
