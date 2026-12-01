import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";
import sharp from "sharp";
import { parseBuffer } from "music-metadata";
import { sanitizeReceiptPdf } from "./pdf-validation";
import { ApiError } from "./api";

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
export const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
const PIXEL_LIMIT = 64_000_000;
const MAX_AUDIO_DURATION_SECONDS = 15 * 60;
const AUDIO_PROCESS_TIMEOUT_MS = 45_000;
function invalid(message = "Fayl buzilgan yoki turi qo‘llanmaydi."): never {
  throw new ApiError(400, "INVALID_FILE", message);
}

/** Decode the whole first image, orient it, and discard metadata/other frames. */
export async function normalizeImage(bytes: Buffer, mime?: string) {
  try {
    const image = sharp(bytes, {
      limitInputPixels: PIXEL_LIMIT,
      failOn: "error",
      pages: 1,
    }).timeout({ seconds: 10 });
    const meta = await image.metadata();
    const types: Record<string, string> = {
      jpeg: "image/jpeg",
      png: "image/png",
      webp: "image/webp",
      gif: "image/gif",
      heif: "image/avif",
      tiff: "image/tiff",
    };
    if (
      !meta.format ||
      !types[meta.format] ||
      !meta.width ||
      !meta.height ||
      meta.width * meta.height > PIXEL_LIMIT ||
      (mime && types[meta.format] !== mime)
    )
      invalid();
    const pipeline = image.rotate();
    const output =
      mime === "image/png"
        ? pipeline.png()
        : mime === "image/jpeg"
          ? pipeline.jpeg({ quality: 95 })
          : pipeline.webp({ quality: 95 });
    const content = await output.toBuffer();
    if (content.length > (mime ? MAX_UPLOAD_BYTES : MAX_RECEIPT_BYTES))
      invalid("Rasm hajmi juda katta. Kichikroq rasm tanlang.");
    return {
      content,
      mime: mime ?? "image/webp",
      extension:
        mime === "image/png" ? "png" : mime === "image/jpeg" ? "jpg" : "webp",
    };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    invalid(
      "Rasmni ochib bo‘lmadi. JPG, PNG, WebP, GIF, AVIF yoki TIFF rasm tanlang.",
    );
  }
}

export async function validateCreatorMedia(bytes: Buffer, mime: string) {
  if (bytes.length < 16 || bytes.length > MAX_UPLOAD_BYTES) invalid();
  if (mime.startsWith("image/")) return normalizeImage(bytes, mime);
  if (!mime.startsWith("audio/")) invalid();

  if (!ffmpegPath)
    throw new ApiError(
      503,
      "MEDIA_PROCESSOR_UNAVAILABLE",
      "Audio faylni qayta ishlash vaqtincha mavjud emas.",
    );

  const directory = await mkdtemp(path.join(tmpdir(), "fotiha-audio-"));
  const inputPath = path.join(directory, "source.audio");
  const outputPath = path.join(directory, "normalized.mp3");
  try {
    await writeFile(inputPath, bytes, { flag: "wx", mode: 0o600 });
    const probe = await runAudioProcessor([
      "-nostdin",
      "-hide_banner",
      "-loglevel",
      "info",
      "-xerror",
      "-protocol_whitelist",
      "file,pipe",
      "-i",
      inputPath,
      "-map",
      "0:a:0",
      "-vn",
      "-sn",
      "-dn",
      "-t",
      "1",
      "-f",
      "null",
      "-",
    ]);
    const durationMatch = /Duration:\s*(\d+):(\d+):([\d.]+)/.exec(probe);
    if (!durationMatch) invalid("Audio davomiyligini aniqlab bo‘lmadi.");
    const duration =
      Number(durationMatch[1]) * 3600 +
      Number(durationMatch[2]) * 60 +
      Number(durationMatch[3]);
    if (
      !Number.isFinite(duration) ||
      duration <= 0 ||
      duration > MAX_AUDIO_DURATION_SECONDS
    )
      invalid("Audio 15 daqiqadan qisqa bo‘lishi kerak.");

    await runAudioProcessor([
      "-nostdin",
      "-hide_banner",
      "-loglevel",
      "error",
      "-xerror",
      "-protocol_whitelist",
      "file,pipe",
      "-i",
      inputPath,
      "-map",
      "0:a:0",
      "-vn",
      "-sn",
      "-dn",
      "-map_metadata",
      "-1",
      "-t",
      String(MAX_AUDIO_DURATION_SECONDS + 1),
      "-threads",
      "1",
      "-c:a",
      "libmp3lame",
      "-b:a",
      "128k",
      "-ar",
      "44100",
      "-ac",
      "2",
      "-f",
      "mp3",
      outputPath,
    ]);

    const normalized = await readFile(outputPath);
    if (normalized.length < 16 || normalized.length > MAX_UPLOAD_BYTES)
      invalid("Audio MP3 fayli 15 MB dan kichik bo‘lishi kerak.");
    const metadata = await parseBuffer(
      normalized,
      { mimeType: "audio/mpeg", size: normalized.length },
      {
        duration: true,
        skipCovers: true,
        maxMemoryAllocation: MAX_UPLOAD_BYTES,
      },
    );
    const {
      duration: normalizedDuration,
      sampleRate,
      numberOfChannels,
      container,
    } = metadata.format;
    if (
      !/MPEG/i.test(container ?? "") ||
      !normalizedDuration ||
      !Number.isFinite(normalizedDuration) ||
      normalizedDuration > MAX_AUDIO_DURATION_SECONDS + 0.1 ||
      duration <= 0 ||
      !sampleRate ||
      numberOfChannels !== 2 ||
      sampleRate !== 44_100
    )
      invalid("Audio MP3 faylini tekshirib bo‘lmadi.");
    return { content: normalized, mime: "audio/mpeg", extension: "mp3" };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    invalid("Audio faylni o‘qib yoki MP3 formatiga o‘girib bo‘lmadi.");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function runAudioProcessor(args: string[]) {
  return new Promise<string>((resolve, reject) => {
    const process = spawn(ffmpegPath!, args, {
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
    });
    let diagnostics = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      process.kill("SIGKILL");
    }, AUDIO_PROCESS_TIMEOUT_MS);
    process.stderr.setEncoding("utf8");
    process.stderr.on("data", (chunk: string) => {
      diagnostics = (diagnostics + chunk).slice(-16_000);
    });
    process.once("error", () => {
      clearTimeout(timer);
      reject(
        new ApiError(
          503,
          "MEDIA_PROCESSOR_UNAVAILABLE",
          "Audio faylni qayta ishlash vaqtincha mavjud emas.",
        ),
      );
    });
    process.once("close", (code) => {
      clearTimeout(timer);
      if (timedOut) {
        reject(
          new ApiError(
            400,
            "INVALID_FILE",
            "Audio qayta ishlash vaqti tugadi.",
          ),
        );
      } else if (code !== 0) {
        reject(
          new ApiError(400, "INVALID_FILE", "Audio fayl formati qo‘llanmaydi."),
        );
      } else {
        resolve(diagnostics);
      }
    });
  });
}

export async function normalizeReceipt(bytes: Buffer) {
  if (bytes.length < 16 || bytes.length > MAX_RECEIPT_BYTES) invalid();
  if (bytes.subarray(0, 5).toString() !== "%PDF-") return normalizeImage(bytes);
  try {
    const content = await sanitizeReceiptPdf(bytes);
    return { content, mime: "application/pdf", extension: "pdf" };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    invalid("PDF faylni ochib bo‘lmadi. Parolsiz PDF yoki rasm tanlang.");
  }
}
