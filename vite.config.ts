import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, Plugin } from 'vite';

/** 每次 build 自動為 dist/sw.js 寫入唯一版本號，確保瀏覽器與手機 PWA 必定偵測到更新 */
function stampSwVersionPlugin(): Plugin {
  return {
    name: 'stamp-sw-version',
    closeBundle() {
      const swPath = path.resolve(__dirname, 'dist/sw.js');
      if (!fs.existsSync(swPath)) return;
      const version = `v${Date.now()}`;
      const content = fs.readFileSync(swPath, 'utf-8').replace(/__APP_VERSION__/g, version);
      fs.writeFileSync(swPath, content, 'utf-8');
    }
  };
}

export default defineConfig({
  // 相對路徑，確保本地開發與 GitHub Pages (/<repo-name>/) 皆無 404
  base: './',
  plugins: [stampSwVersionPlugin()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: false
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    strictPort: false
  }
});


