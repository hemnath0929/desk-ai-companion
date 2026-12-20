import fs from 'node:fs';
import path from 'node:path';
import { app, clipboard, desktopCapturer, screen, type NativeImage } from 'electron';
import type { CaptureResult, RegionRect } from '../../src/shared/types';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function grabDisplayImage(displayId?: number): Promise<{
  image: NativeImage;
  display: Electron.Display;
}> {
  const displays = screen.getAllDisplays();
  const display =
    (displayId !== undefined ? displays.find((d) => d.id === displayId) : undefined) ??
    screen.getDisplayNearestPoint(screen.getCursorScreenPoint());

  const targetW = Math.round(display.bounds.width * display.scaleFactor);
  const targetH = Math.round(display.bounds.height * display.scaleFactor);

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: targetW, height: targetH },
  });

  if (sources.length === 0) {
    throw new Error('No screen source available for capture.');
  }

  const matched =
    sources.find((s) => s.display_id === String(display.id)) ??
    sources[0];

  return { image: matched.thumbnail, display };
}

/**
 * Manual-only screen capture helper.
 * Never saves screenshots to disk; returns in-memory PNG data URL only.
 */
export async function captureFullScreen(
  hideOwnWindows: () => void,
  restoreOwnWindows: () => void,
  onIndicator: (active: boolean) => void,
): Promise<CaptureResult> {
  onIndicator(true);
  hideOwnWindows();
  await delay(140);
  try {
    const { image } = await grabDisplayImage();
    const size = image.getSize();
    // Cap max dimension gently so vision payloads stay fast & crisp
    const resized =
      size.width > 1920 ? image.resize({ width: 1920, quality: 'good' }) : image;
    const finalSize = resized.getSize();
    return {
      dataUrl: `data:image/png;base64,${resized.toPNG().toString('base64')}`,
      width: finalSize.width,
      height: finalSize.height,
      mode: 'full',
      capturedAt: Date.now(),
    };
  } finally {
    restoreOwnWindows();
    setTimeout(() => onIndicator(false), 600);
  }
}

export async function captureRegionFromSnapshot(
  rect: RegionRect,
  snapshotDataUrl?: string,
  hideOwnWindows?: () => void,
  restoreOwnWindows?: () => void,
  onIndicator?: (active: boolean) => void,
): Promise<CaptureResult> {
  onIndicator?.(true);
  try {
    let image: NativeImage;
    let imgW: number;
    let imgH: number;

    if (snapshotDataUrl) {
      const { nativeImage } = await import('electron');
      image = nativeImage.createFromDataURL(snapshotDataUrl);
      const sz = image.getSize();
      imgW = sz.width;
      imgH = sz.height;
    } else {
      hideOwnWindows?.();
      await delay(120);
      const grabbed = await grabDisplayImage(rect.displayId);
      image = grabbed.image;
      const sz = image.getSize();
      imgW = sz.width;
      imgH = sz.height;
    }

    const scaleX = imgW / Math.max(1, rect.displayWidth);
    const scaleY = imgH / Math.max(1, rect.displayHeight);
    const cropX = Math.max(0, Math.round(rect.x * scaleX));
    const cropY = Math.max(0, Math.round(rect.y * scaleY));
    const cropW = Math.max(16, Math.min(imgW - cropX, Math.round(rect.width * scaleX)));
    const cropH = Math.max(16, Math.min(imgH - cropY, Math.round(rect.height * scaleY)));

    const cropped = image.crop({ x: cropX, y: cropY, width: cropW, height: cropH });
    const size = cropped.getSize();

    return {
      dataUrl: `data:image/png;base64,${cropped.toPNG().toString('base64')}`,
      width: size.width,
      height: size.height,
      mode: 'region',
      capturedAt: Date.now(),
    };
  } finally {
    restoreOwnWindows?.();
    setTimeout(() => onIndicator?.(false), 600);
  }
}

export async function takeQuickScreenshotToDiskAndClipboard(
  hideOwnWindows: () => void,
  restoreOwnWindows: () => void,
  onIndicator: (active: boolean) => void,
): Promise<{ ok: boolean; filePath?: string; error?: string }> {
  onIndicator(true);
  hideOwnWindows();
  await delay(160);
  try {
    const { image } = await grabDisplayImage();
    const picturesDir = path.join(app.getPath('pictures'), 'AI Desktop Companion');
    fs.mkdirSync(picturesDir, { recursive: true });
    const now = new Date();
    const stamp = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
      '_',
      String(now.getHours()).padStart(2, '0'),
      String(now.getMinutes()).padStart(2, '0'),
      String(now.getSeconds()).padStart(2, '0'),
    ].join('');
    const filePath = path.join(picturesDir, `Screenshot_${stamp}.png`);
    fs.writeFileSync(filePath, image.toPNG());
    clipboard.writeImage(image);
    return { ok: true, filePath };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    restoreOwnWindows();
    setTimeout(() => onIndicator(false), 600);
  }
}

export async function prepareFrozenScreenPreview(
  hideOwnWindows: () => void,
): Promise<{
  dataUrl: string;
  display: Electron.Display;
}> {
  hideOwnWindows();
  await delay(130);
  const { image, display } = await grabDisplayImage();
  return {
    dataUrl: `data:image/png;base64,${image.toPNG().toString('base64')}`,
    display,
  };
}
