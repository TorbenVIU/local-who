import { appKeyOf, distinctPackageName } from '@localwho/shared';
import { clearPreviews, putPreview } from '../lib/previews-db.ts';
import { toPortInfo, type MockServer } from './scenarios.ts';

const WIDTH = 480;
const HEIGHT = 300;

type Ctx = OffscreenCanvasRenderingContext2D;

function bar(ctx: Ctx, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(h / 2, 6));
  ctx.fill();
}

function text(ctx: Ctx, value: string, x: number, y: number, font: string, color: string): void {
  ctx.font = `${font} system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = color;
  ctx.fillText(value, x, y);
}

function drawSite(ctx: Ctx, shot: NonNullable<MockServer['screenshot']>, fg: string, soft: string) {
  ctx.fillStyle = shot.brand;
  ctx.fillRect(0, 0, WIDTH, 40);
  bar(ctx, 16, 13, 70, 14, 'rgb(255 255 255 / 85%)');
  for (let i = 0; i < 4; i++) bar(ctx, 250 + i * 55, 16, 40, 8, 'rgb(255 255 255 / 55%)');
  text(ctx, shot.title, 24, 104, '700 30px', fg);
  bar(ctx, 24, 122, 300, 9, soft);
  bar(ctx, 24, 138, 240, 9, soft);
  bar(ctx, 24, 162, 110, 30, shot.brand);
  for (let i = 0; i < 3; i++) {
    bar(ctx, 24 + i * 148, 214, 136, 72, soft);
    bar(ctx, 36 + i * 148, 230, 70, 8, shot.brand);
  }
}

function drawApp(ctx: Ctx, shot: NonNullable<MockServer['screenshot']>, fg: string, soft: string) {
  ctx.fillStyle = shot.brand;
  ctx.fillRect(0, 0, 110, HEIGHT);
  for (let i = 0; i < 7; i++) {
    bar(ctx, 14, 52 + i * 26, i === 1 ? 82 : 64, 9, `rgb(255 255 255 / ${i === 1 ? 90 : 45}%)`);
  }
  bar(ctx, 14, 16, 50, 14, 'rgb(255 255 255 / 85%)');
  text(ctx, shot.title, 128, 42, '700 20px', fg);
  for (let i = 0; i < 3; i++) bar(ctx, 128 + i * 115, 62, 104, 50, soft);
  for (let i = 0; i < 6; i++) {
    bar(ctx, 128, 132 + i * 26, 336, 18, soft);
    bar(ctx, 136, 137 + i * 26, 90 + ((i * 37) % 80), 8, shot.brand);
  }
}

function drawStorybook(
  ctx: Ctx,
  shot: NonNullable<MockServer['screenshot']>,
  fg: string,
  soft: string,
) {
  ctx.fillStyle = soft;
  ctx.fillRect(0, 0, 130, HEIGHT);
  bar(ctx, 12, 14, 80, 12, shot.brand);
  for (let i = 0; i < 10; i++) {
    bar(ctx, 18 + (i % 3) * 8, 46 + i * 22, 70, 8, i === 3 ? shot.brand : 'rgb(128 128 128 / 45%)');
  }
  ctx.fillStyle = 'rgb(128 128 128 / 20%)';
  ctx.fillRect(130, 0, WIDTH - 130, 32);
  bar(ctx, 250, 120, 110, 40, shot.brand);
  text(ctx, shot.title, 282, 146, '600 15px', '#fff');
  text(ctx, shot.title, 146, 64, '700 16px', fg);
}

function drawDocs(ctx: Ctx, shot: NonNullable<MockServer['screenshot']>, fg: string, soft: string) {
  bar(ctx, 16, 14, 110, 14, shot.brand);
  ctx.fillStyle = soft;
  ctx.fillRect(0, 40, WIDTH, 1);
  for (let i = 0; i < 9; i++) bar(ctx, 16, 60 + i * 22, 80, 8, i === 2 ? shot.brand : soft);
  text(ctx, shot.title, 130, 84, '700 24px', fg);
  for (let i = 0; i < 8; i++) bar(ctx, 130, 104 + i * 20, 330 - ((i * 53) % 120), 8, soft);
}

export async function renderScreenshot(server: MockServer, stamp?: string): Promise<Blob | null> {
  const shot = server.screenshot;
  if (!shot) return null;
  const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const bg = shot.dark ? '#111318' : '#ffffff';
  const fg = shot.dark ? '#f2f4f7' : '#111827';
  const soft = shot.dark ? '#2a2f38' : '#e8ebf0';
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const draw = { site: drawSite, app: drawApp, storybook: drawStorybook, docs: drawDocs }[
    shot.kind
  ];
  draw(ctx, shot, fg, soft);
  if (stamp) text(ctx, stamp, WIDTH - 70, HEIGHT - 10, '600 11px', shot.brand);
  return canvas.convertToBlob({ type: 'image/webp', quality: 0.75 });
}

async function renderFavicon(server: MockServer): Promise<Blob | null> {
  if (!server.screenshot || !server.repo) return null;
  const canvas = new OffscreenCanvas(32, 32);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  bar(ctx, 0, 0, 32, 32, server.screenshot.brand);
  ctx.textAlign = 'center';
  text(ctx, server.repo.charAt(0).toUpperCase(), 16, 23, '700 20px', '#fff');
  return canvas.convertToBlob({ type: 'image/png' });
}

/** Writes a preview the same way the service worker does after a capture. */
export async function storePreview(
  server: MockServer,
  startedAt: number,
  capturedAt: number,
  stamp?: string,
): Promise<string | null> {
  const info = toPortInfo(server, startedAt);
  const appKey = appKeyOf(info);
  const image = await renderScreenshot(server, stamp);
  if (!appKey || !info.repo || !image || info.framework === 'spfx' || info.sharedPort) return null;
  const favicon = await renderFavicon(server);
  await putPreview({
    appKey,
    repoName: info.repo.name,
    packageName: distinctPackageName(info),
    image,
    favicon,
    title: `${server.screenshot?.title ?? info.repo.name} – ${info.repo.name}`,
    urlPath: '/',
    port: info.port,
    capturedAt,
    lastSeen: capturedAt,
    size: image.size + (favicon?.size ?? 0),
  });
  return appKey;
}

export async function seedPreviews(
  servers: readonly MockServer[],
  startedAt: (server: MockServer) => number,
): Promise<void> {
  await clearPreviews();
  const now = Date.now();
  await Promise.all(
    servers.map((server, index) =>
      storePreview(server, startedAt(server), now - (index + 1) * 7 * 60_000),
    ),
  );
}
