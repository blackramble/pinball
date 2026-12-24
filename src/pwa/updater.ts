export interface PwaUpdateCallbacks {
  /** 偵測到新版本已下載完畢、待套用時觸發；回傳 applyUpdate 函式給按鈕呼叫 */
  onUpdateAvailable: (applyUpdate: () => void) => void;
}

/**
 * 註冊 PWA Service Worker 並監聽新版本更新事件：
 * - 開頁時檢查（updateViaCache: 'none' 避開 HTTP 快取）
 * - App 切回前景（visibilitychange）、恢復連線（online）與每 30 分鐘自動向伺服器檢查新版
 * - 偵測到新版進入 waiting 狀態後呼叫 onUpdateAvailable，由使用者點選後無縫切換重整
 */
export function initPwaUpdater(callbacks: PwaUpdateCallbacks): void {
  if (!('serviceWorker' in navigator)) return;

  let isReloading = false;
  let notifiedWorker: ServiceWorker | null = null;

  const notifyIfNeeded = (worker: ServiceWorker | null) => {
    if (!worker || worker === notifiedWorker) return;
    notifiedWorker = worker;
    callbacks.onUpdateAvailable(() => {
      worker.postMessage({ type: 'SKIP_WAITING' });
    });
  };

  // 當新版 SW 正式接管頁面時自動重整套用最新程式與資源
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (isReloading) return;
    isReloading = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        // 1. 若上次已有下載好但尚未套用的新版 SW，立刻提示
        if (reg.waiting && navigator.serviceWorker.controller) {
          notifyIfNeeded(reg.waiting);
        }

        // 2. 監聽後續偵測到的新版本安裝流程
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            // 僅在原本已有舊版 controller（非首次安裝）且新版已 installed 時提示更新
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              notifyIfNeeded(reg.waiting || installing);
            }
          });
        });

        const checkUpdate = () => {
          void reg.update().catch(() => {
            // 離線或網路瞬斷時靜默略過
          });
        };

        // 3. 手機從主畫面切回前景、重新連網、或長時間遊玩時主動檢查更新
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            checkUpdate();
          }
        });
        window.addEventListener('online', checkUpdate);
        window.setInterval(checkUpdate, 30 * 60 * 1000);
      })
      .catch(() => {
        // 非 HTTPS 區網環境略過即可，不影響遊玩
      });
  });
}
