import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

/*
 * PWA 图标同样用同源小图(public/pwa-*.png)。原来 manifest 里挂的是 R2 那张
 * 1254×1254 / 2.3 MB 的 PNG 并标成 "any maskable" —— 安装时就要为一张图标下 2.3 MB。
 */
const appIcon192 = '/pwa-192.png';
const appIcon512 = '/pwa-512.png';

const apiProxyTarget = process.env.LEDGERFLOW_API_PROXY_TARGET || 'http://127.0.0.1:8787';

const DEV_SW_CLEANUP_SOURCE = `
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const cacheKeys = await caches.keys();
    await Promise.all(cacheKeys.map((key) => caches.delete(key)));
    await self.registration.unregister();
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    await Promise.all(clients.map((client) => client.navigate(client.url)));
  })());
});
`;

function devServiceWorkerCleanup(): Plugin {
  return {
    name: 'ledgerflow-dev-service-worker-cleanup',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/sw.js', (_request, response) => {
        response.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        response.setHeader('Cache-Control', 'no-store');
        response.end(DEV_SW_CLEANUP_SOURCE);
      });
    }
  };
}

const apiProxy = {
  '/api/github/releases/latest': {
    target: 'https://api.github.com/repos/tempppw01/ledgerflow/releases/latest',
    changeOrigin: true,
    rewrite: () => '',
    headers: { 'User-Agent': 'LedgerFlow', Accept: 'application/vnd.github+json' }
  },
  '/api/github/releases': {
    target: 'https://api.github.com/repos/tempppw01/ledgerflow/releases',
    changeOrigin: true,
    rewrite: (requestPath: string) => requestPath.replace(/^\/api\/github\/releases/, ''),
    headers: { 'User-Agent': 'LedgerFlow', Accept: 'application/vnd.github+json' }
  },
  '/api': {
    target: apiProxyTarget,
    changeOrigin: true
  }
};

// 字体文件不进仓库,@font-face 里用的是同源 /cdn/fonts/*.woff2。
// dev / preview 通过下面的代理把它转发到 R2,浏览器侧就是同源请求,
// 不再需要 R2 提供 Access-Control-Allow-Origin(它并不提供)。
const cdnProxyTarget =
  process.env.LEDGERFLOW_CDN_PROXY_TARGET || 'https://pub-7c333d8dd649422b8c267f82f1a9b4c4.r2.dev';

const cdnProxy = {
  '/cdn': {
    target: cdnProxyTarget,
    changeOrigin: true,
    rewrite: (requestPath: string) => requestPath.replace(/^\/cdn/, '')
  }
};

// /api 与 /cdn 必须同时挂上:漏掉任何一个都会让对应功能在 dev/preview 下失效。
const devProxy = {
  ...apiProxy,
  ...cdnProxy
};

function manualChunks(id: string) {
  if (!id.includes('node_modules')) {
    return undefined;
  }

  // 手动分包策略不要轻易合并：
  // 1. pdf-lib / fontkit 体积大且只在导出、拆 PDF 等场景使用，必须单独留在 vendor-pdf；
  // 2. React 运行时、路由、表单、i18n、query 状态库拆开后，更容易定位包体回退；
  // 3. 新增重依赖时优先补到这里，而不是让其重新落回默认 vendor。
  // **连它们的传递依赖一起匹配**:只写 '/node_modules/pdf-lib/' 与 '/node_modules/fontkit/'
  // 会漏掉 fontkit 拉进来的 brotli / pako / tiny-inflate / unicode-* / restructure ——
  // 它们会落进兜底的 vendor,而 vendor 是首屏 preload 的。实测:改前 vendor 418 kB
  // (gzip 229 kB)被写进 index.html 的 modulepreload,里面装的正是这些
  // 「只有导出 PDF 才用到」的解压表与字符表。分包规则漏一层依赖,体积就回到首屏。
  const pdfOnlyPackages = [
    '/node_modules/pdf-lib/',
    '/node_modules/@pdf-lib/',
    '/node_modules/fontkit/',
    '/node_modules/brotli/',
    '/node_modules/pako/',
    '/node_modules/tiny-inflate/',
    '/node_modules/unicode-properties/',
    '/node_modules/unicode-trie/',
    '/node_modules/restructure/'
  ];
  if (pdfOnlyPackages.some((packagePath) => id.includes(packagePath))) {
    return 'vendor-pdf';
  }

  if (
    id.includes('/node_modules/react/') ||
    id.includes('/node_modules/react-dom/') ||
    id.includes('/node_modules/scheduler/') ||
    id.includes('/node_modules/use-sync-external-store/')
  ) {
    return 'vendor-react';
  }

  if (id.includes('/node_modules/zustand/')) return 'vendor-state';
  if (id.includes('/node_modules/opencc-js/')) return 'vendor-opencc';
  if (/\/node_modules\/(echarts|zrender)\//.test(id)) return 'vendor-charts';
  if (id.includes('i18next') || id.includes('react-i18next')) return 'vendor-i18n';
  if (id.includes('react-hook-form') || id.includes('@hookform/resolvers') || id.includes('zod')) {
    return 'vendor-form';
  }
  if (id.includes('react-router-dom')) return 'vendor-router';
  if (id.includes('@tanstack/react-query')) return 'vendor-query';

  return 'vendor';
}

export default defineConfig({
  server: {
    proxy: devProxy,
    /*
     * 编辑器/工具常以「临时目录 + rename」方式落盘,Windows 上的 watcher 抓到这些
     * 瞬时 tmp 文件会抛 EBUSY 并**直接终止 dev server**,这里统一忽略。
     *
     * `data/` 也必须忽略:它是本机运行时目录(SQLite 库与 data/backups/ 里的备份),
     * 已在 .gitignore 里,但 watcher 不看 gitignore。备份一个正在被后端打开的
     * .sqlite 副本时,watcher 会抓到被锁定的文件并抛 EBUSY —— 表现是「备份完
     * 数据库,dev server 莫名挂了」。这个坑踩过两次,记在这里。
     */
    watch: {
      ignored: ['**/.*.tmpdir/**', '**/*.tmpdir/**', '**/data/**']
    }
  },
  // 构建产物预览时同样需要把 /api 转发到后端，否则前端无法完成数据库初始化；devProxy 同时覆盖 /api 与 /cdn。
  preview: {
    proxy: devProxy
  },
  plugins: [
    react(),
    devServiceWorkerCleanup(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'LedgerFlow 记账软件',
        short_name: 'LedgerFlow',
        theme_color: '#0f172a',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: appIcon192, sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: appIcon512, sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
        // 新版本构建完成后立即接管,避免旧 Service Worker 继续返回过期的 chunk。
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern:
              /^https:\/\/pub-7c333d8dd649422b8c267f82f1a9b4c4\.r2\.dev\/fonts\/.*\.(?:woff2?|ttf)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'ledgerflow-r2-fonts',
              expiration: {
                maxEntries: 16,
                maxAgeSeconds: 60 * 60 * 24 * 365
              },
              cacheableResponse: {
                statuses: [0, 200]
              }
            }
          },
          {
            urlPattern:
              /^https:\/\/pub-7c333d8dd649422b8c267f82f1a9b4c4\.r2\.dev\/(?:ui|Illustrations|public)\/.*\.(?:gif|png|svg|webp)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'ledgerflow-r2-assets',
              expiration: {
                maxEntries: 96,
                maxAgeSeconds: 60 * 60 * 24 * 90
              },
              cacheableResponse: {
                statuses: [0, 200]
              }
            }
          }
        ]
      }
    })
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks
      }
    }
  }
});
