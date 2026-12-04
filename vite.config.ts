import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vitest/config';
import { dstRows, regionRows } from './src/pages/seoTables.ts';
import { pages } from './src/pages/year2027.ts';

// 일간별 운세 페이지(/2027/…)는 엔진·풀이 지식에서 뽑아 만든다 — 만든 파일은 저장소에 넣지 않는다(.gitignore)
const generated: Record<string, string> = {};
// 토스 안 미니앱 빌드(VITE_TOSS=1) — 검색용 페이지 없이 앱 화면만 dist-toss로 묶는다
const TOSS = process.env.VITE_TOSS === '1';
if (!process.env.VITEST && !TOSS)
  for (const p of pages()) {
    mkdirSync(resolve(__dirname, p.dir), { recursive: true });
    writeFileSync(resolve(__dirname, p.dir, 'index.html'), p.html);
    generated[p.dir.replace('/', '-')] = resolve(__dirname, p.dir, 'index.html');
  }

// 구글 서치 콘솔·네이버 서치어드바이저 소유 확인 태그 — 저장소 변수 GOOGLE_SITE_VERIFICATION·NAVER_SITE_VERIFICATION에 값만 넣으면 붙는다
function siteVerification(): Plugin {
  const tag = (name: string, v?: string) => (v && /^[\w-]+$/.test(v) ? `<meta name="${name}" content="${v}" />` : '');
  return {
    name: 'site-verification',
    transformIndexHtml: (html) =>
      html
        .replace('<!--dst-rows-->', dstRows())
        .replace('<!--region-rows-->', regionRows())
        // 토스 미니앱은 밝은 화면만 쓰고 손가락 확대를 막는다 (비게임 출시 가이드)
        .replace('<html lang="ko">', TOSS ? '<html lang="ko" data-theme="light">' : '<html lang="ko">')
        .replace(
          'content="width=device-width, initial-scale=1.0"',
          TOSS ? 'content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no"' : 'content="width=device-width, initial-scale=1.0"',
        )
        .replace('<!--site-verification-->', tag('google-site-verification', process.env.VITE_GOOGLE_SITE_VERIFICATION) + tag('naver-site-verification', process.env.VITE_NAVER_SITE_VERIFICATION)),
  };
}

/** 토스 미니앱 묶음에는 웹사이트 전용 파일(도메인·검색 로봇용)을 넣지 않는다 */
function tossOnly(): Plugin {
  return {
    name: 'toss-only',
    closeBundle() {
      for (const f of ['CNAME', 'sitemap.xml', 'robots.txt']) rmSync(resolve(__dirname, 'dist-toss', f), { force: true });
    },
  };
}

/**
 * 토스 미니앱을 컴퓨터 브라우저에서 시험할 때(npm run dev:toss) 토스 SDK를 흉내 내는 개발 도구 — 실제 묶음에는 들어가지 않는다.
 * 인앱 상품 값은 config/plans.ts의 토스 가격과 같게 둔다.
 */
async function tossDevtools(): Promise<Plugin[]> {
  // 미리보기(scripts/preview-artifact.mjs --toss)는 VITE_TOSS_MOCK=1로 흉내 도구를 묶음에 넣는다. 토스에 올리는 묶음(build:toss)에는 넣지 않는다
  const preview = process.env.VITE_TOSS_MOCK === '1';
  if (!TOSS) return [];
  const ait = (await import('@apps-in-toss/devtools/unplugin')).default;
  const item = (sku: string, displayName: string, displayAmount: string) => ({ sku, type: 'CONSUMABLE' as const, displayName, displayAmount, iconUrl: '', description: displayName });
  return [
    ait.vite({
      ...(preview ? { forceEnable: true, mock: true } : {}),
      initialState: {
        iap: {
          products: [
            item('concern', '고민 리포트 1개', '3,850원'),
            item('year', '신년운세 리포트', '6,930원'),
            item('all', '전체 묶음 (고민 4개 + 신년운세)', '19,800원'),
            item('partner', '궁합·재회 리포트 (상대 1명)', '4,950원'),
            item('cards', '카드 전부 열기', '2,860원'),
          ],
        },
      },
    }) as Plugin,
  ];
}

export default defineConfig(async ({ command }) => ({
  // 상대 경로: GitHub Pages(https://아이디.github.io/저장소/) 하위 경로에서도 동작 (라우팅은 # 해시 방식)
  base: './',
  plugins: [
    ...(command === 'serve' || process.env.VITE_TOSS_MOCK === '1' ? await tossDevtools() : []),
    react(),
    tailwindcss(),
    siteVerification(),
    ...(TOSS && command === 'build' ? [tossOnly()] : []),
  ],
  build: {
    // 첫 화면 묶음에는 입력 직후 바로 보여 줄 풀이 지식베이스(한국어 문장)가 통째로 들어 있다(압축 후 약 160kB).
    // 웹툰·교차 검증은 따로 불러오므로, 경고 기준만 조금 올린다.
    chunkSizeWarningLimit: 600,
    // 검색으로 들어오는 진짜 주소 페이지 (#/ 해시 주소가 아니라 따로 색인돼요)
    rollupOptions: { input: TOSS ? { main: resolve(__dirname, 'index.html') } : { main: resolve(__dirname, 'index.html'), time: resolve(__dirname, 'time/index.html'), ...generated } },
    ...(TOSS ? { outDir: 'dist-toss' } : {}),
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8787',
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 120000,
  },
}));
