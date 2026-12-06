/*
 * 服务端鉴权隐私控制模块（方案 B：Cloudflare Workers + KV）
 *
 * - 公开静态文件中不包含任何真实姓名、院校、手机号、邮箱、私密照片或加密密文。
 * - 验证口令通过 POST /api/unlock 由 Cloudflare 边缘节点校验并下发 HttpOnly 会话 Cookie。
 * - 真实资料与图片/视频通过 /api/private/profile 与 /api/private/asset/:id 鉴权后下发，
 *   未授权直链返回 401 / 403。
 * - 支持 HR 免密直达链接：https://www.lqy-photo.top/#key=口令（读取后自动擦除地址栏参数）。
 */
(() => {
  const listeners = new Set();
  let unlocked = false;
  let unlockedState = null;

  let toastTimer = null;
  const showToast = (message) => {
    let toast = document.querySelector('.privacy-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.className = 'privacy-toast';
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('is-visible'), 3000);
  };

  const applyStaticIdentity = (identity) => {
    if (identity.pageTitle) document.title = identity.pageTitle;
    const metaDesc = document.getElementById('meta-description');
    if (metaDesc && identity.metaDescription) metaDesc.setAttribute('content', identity.metaDescription);

    document.querySelectorAll('[data-private]').forEach((el) => {
      const key = el.getAttribute('data-private');
      if (key && identity[key] !== undefined) el.textContent = identity[key];
    });
    document.querySelectorAll('[data-private-html]').forEach((el) => {
      const key = el.getAttribute('data-private-html');
      if (key && identity[key] !== undefined) el.innerHTML = identity[key];
    });
  };

  const updateToggleButton = (isUnlocked) => {
    const button = document.getElementById('privacy-toggle');
    if (!button) return;
    button.classList.toggle('is-unlocked', isUnlocked);
    const label = button.querySelector('.privacy-pill-label');
    if (label) label.textContent = isUnlocked ? '完整版 · 点击锁定' : '解锁完整简历';
    button.setAttribute('title', isUnlocked ? '点击退出完整视图并返回脱敏公开版' : '输入面试官口令查看完整姓名、院校与联系方式');
  };

  const notifyListeners = (state) => {
    listeners.forEach((callback) => {
      try {
        callback(state);
      } catch (err) {
        console.error('[Privacy] 更新回调异常:', err);
      }
    });
  };

  const applyUnlockedPayload = (payload, options = {}) => {
    const assets = {};
    Object.entries(payload.assets || {}).forEach(([assetId, url]) => {
      assets[assetId] = typeof url === 'string' ? url : url?.url;
    });
    unlocked = true;
    unlockedState = { payload, assets };
    applyStaticIdentity(payload.identity || {});
    updateToggleButton(true);
    notifyListeners(unlockedState);
    if (!options.silent) {
      showToast('已解锁完整简历视图');
    }
    return unlockedState;
  };

  const fetchPrivateProfile = async () => {
    const response = await fetch('/api/private/profile', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store'
    });
    if (response.status === 401 || response.status === 403) return null;
    if (!response.ok) throw new Error(`PROFILE_HTTP_${response.status}`);
    return response.json();
  };

  const unlockWithPassphrase = async (passphrase, options = {}) => {
    const trimmed = String(passphrase || '').trim();
    if (!trimmed) throw new Error('EMPTY_PASSPHRASE');

    const response = await fetch('/api/unlock', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: trimmed })
    });

    if (response.status === 401 || response.status === 403) {
      throw new Error('WRONG_PASSPHRASE');
    }
    if (response.status === 404 || response.status === 405) {
      throw new Error('API_UNAVAILABLE');
    }
    if (!response.ok) {
      throw new Error(`UNLOCK_HTTP_${response.status}`);
    }

    const payload = await fetchPrivateProfile();
    if (!payload) throw new Error('SESSION_MISSING');
    return applyUnlockedPayload(payload, options);
  };

  const lockSession = async () => {
    try {
      await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
    } catch (_) {
      // ignore
    }
    window.location.reload();
  };

  // --- 解锁弹窗 ---
  let modal = null;
  let modalInput = null;
  let modalError = null;
  let modalSubmit = null;
  let modalReason = null;

  const ensureModal = () => {
    if (modal) return modal;
    modal = document.createElement('div');
    modal.className = 'privacy-modal';
    modal.hidden = true;
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'privacy-modal-title');
    modal.innerHTML = `
      <div class="privacy-modal-card">
        <button type="button" class="privacy-modal-close" aria-label="关闭弹窗">×</button>
        <p class="privacy-modal-kicker">INTERVIEWER ACCESS · CLOUDFLARE EDGE AUTH</p>
        <h3 id="privacy-modal-title">解锁完整简历信息</h3>
        <p class="privacy-modal-desc" id="privacy-modal-reason">公开访问默认展示脱敏版本（真实姓名、院校、联系方式及个人照片仅保存在服务端，未授权不会下发）。请输入简历中的访问口令查看完整版。</p>
        <form class="privacy-modal-form" novalidate>
          <label class="privacy-input-wrap">
            <input type="password" class="privacy-input" autocomplete="off" placeholder="请输入面试官访问口令" required />
            <button type="button" class="privacy-eye" aria-label="显示或隐藏口令">显示</button>
          </label>
          <p class="privacy-modal-error" hidden></p>
          <button type="submit" class="privacy-submit">验证并解锁</button>
        </form>
        <p class="privacy-modal-tip">提示：口令由 Cloudflare 边缘节点安全校验并下发 HttpOnly 会话凭证，可随时点击右上角重新锁定。</p>
      </div>
    `;
    document.body.appendChild(modal);

    modalInput = modal.querySelector('.privacy-input');
    modalError = modal.querySelector('.privacy-modal-error');
    modalSubmit = modal.querySelector('.privacy-submit');
    modalReason = modal.querySelector('#privacy-modal-reason');

    const close = () => {
      modal.hidden = true;
      document.body.classList.remove('privacy-modal-open');
    };

    modal.addEventListener('click', (event) => {
      if (event.target === modal || event.target.closest('.privacy-modal-close')) close();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !modal.hidden) close();
    });

    const eyeBtn = modal.querySelector('.privacy-eye');
    eyeBtn.addEventListener('click', () => {
      const showing = modalInput.type === 'text';
      modalInput.type = showing ? 'password' : 'text';
      eyeBtn.textContent = showing ? '显示' : '隐藏';
    });

    modal.querySelector('.privacy-modal-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      modalError.hidden = true;
      modalSubmit.disabled = true;
      modalSubmit.textContent = '正在验证口令…';
      try {
        await unlockWithPassphrase(modalInput.value);
        modalInput.value = '';
        close();
      } catch (err) {
        modalError.hidden = false;
        if (err.message === 'EMPTY_PASSPHRASE') {
          modalError.textContent = '请输入访问口令。';
        } else if (err.message === 'WRONG_PASSPHRASE') {
          modalError.textContent = '口令不正确，请核对简历上的访问口令或直达链接。';
        } else if (err.message === 'API_UNAVAILABLE') {
          modalError.textContent = '当前环境未启用 Cloudflare 边缘鉴权接口（请通过线上域名或 wrangler dev 访问）。';
        } else {
          modalError.textContent = '验证失败，请稍后重试。';
        }
      } finally {
        modalSubmit.disabled = false;
        modalSubmit.textContent = '验证并解锁';
      }
    });

    return modal;
  };

  const openModal = (customReason) => {
    ensureModal();
    modalReason.textContent = customReason || '公开访问默认展示脱敏版本（真实姓名、院校、联系方式及个人照片仅保存在服务端，未授权不会下发）。请输入简历中的访问口令查看完整版。';
    modalError.hidden = true;
    modal.hidden = false;
    document.body.classList.add('privacy-modal-open');
    window.setTimeout(() => modalInput?.focus(), 40);
  };

  const extractUrlKey = () => {
    const hash = window.location.hash || '';
    if (hash.includes('key=')) {
      const clean = hash.slice(1);
      const parts = clean.split('&');
      let keyVal = '';
      const kept = [];
      parts.forEach((part) => {
        if (part.startsWith('key=')) keyVal = decodeURIComponent(part.slice(4));
        else if (part) kept.push(part);
      });
      const nextHash = kept.length ? `#${kept.join('&')}` : '';
      try {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${nextHash}`);
      } catch (_) {}
      if (keyVal) return keyVal;
    }

    const params = new URLSearchParams(window.location.search);
    if (params.has('key')) {
      const keyVal = params.get('key');
      params.delete('key');
      const nextSearch = params.toString() ? `?${params.toString()}` : '';
      try {
        window.history.replaceState(null, '', `${window.location.pathname}${nextSearch}${window.location.hash}`);
      } catch (_) {}
      if (keyVal) return keyVal;
    }
    return '';
  };

  const bootstrap = async () => {
    const toggleBtn = document.getElementById('privacy-toggle');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        if (unlocked) lockSession();
        else openModal();
      });
    }

    const urlKey = extractUrlKey();
    if (urlKey) {
      try {
        await unlockWithPassphrase(urlKey);
        return;
      } catch (err) {
        if (err.message === 'WRONG_PASSPHRASE') {
          openModal('直达链接中的访问口令已失效或有误，请重新输入口令解锁完整版。');
        }
        return;
      }
    }

    // 静默检测浏览器是否已持有有效 HttpOnly 会话凭证
    try {
      const payload = await fetchPrivateProfile();
      if (payload) applyUnlockedPayload(payload, { silent: true });
    } catch (_) {
      // 静态预览或未配置后端时静默保持脱敏态
    }
  };

  window.PortfolioPrivacy = {
    isUnlocked: () => unlocked,
    getState: () => unlockedState,
    openModal,
    lock: lockSession,
    showToast,
    onUnlock: (callback) => {
      if (typeof callback !== 'function') return;
      listeners.add(callback);
      if (unlockedState) callback(unlockedState);
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})();
