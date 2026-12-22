/**
 * AI Pulse Board — Persistence & Cross-Device Sync Manager
 * Handles bookmarks (+ personal notes & tags), read tracking,
 * "Since Last Visit" checkpoint, custom YouTube channels, JSON backup,
 * and optional GitHub Gist cloud sync.
 */
(function () {
  const STORAGE_KEY = 'ai_pulse_user_state_v1';
  const SYNC_CFG_KEY = 'ai_pulse_sync_cfg_v1';

  function defaultState() {
    // On first visit, set a helpful 24h-ago baseline so the user immediately sees
    // how "上次看过后新增" works; subsequent visits update cleanly on user checkpoint or session start.
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    return {
      theme: 'light',
      lastVisitCheckpoint: twentyFourHoursAgo,
      isFirstVisitSimulated: true,
      readIds: [],
      bookmarks: {}, // { [itemId]: { savedAt, note, tags: [], snapshot: {...} } }
      customChannels: null, // array overriding/augmenting sources.json youtubeChannels when edited
      updatedAt: new Date().toISOString()
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const init = defaultState();
        saveState(init);
        return init;
      }
      const parsed = JSON.parse(raw);
      return { ...defaultState(), ...parsed };
    } catch {
      return defaultState();
    }
  }

  function saveState(state) {
    state.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn('localStorage save failed:', e);
    }
  }

  function loadSyncConfig() {
    try {
      return JSON.parse(localStorage.getItem(SYNC_CFG_KEY) || '{}');
    } catch {
      return {};
    }
  }

  function saveSyncConfig(cfg) {
    try {
      localStorage.setItem(SYNC_CFG_KEY, JSON.stringify(cfg));
    } catch {}
  }

  async function pushToGist(state, token, gistId) {
    if (!token) throw new Error('请先填写 GitHub Personal Access Token');
    const payload = {
      description: 'AI Pulse Board — Bookmarks & Reading Sync',
      public: false,
      files: {
        'ai-pulse-state.json': {
          content: JSON.stringify(state, null, 2)
        }
      }
    };
    const isUpdate = Boolean(gistId && gistId.trim());
    const url = isUpdate
      ? `https://api.github.com/gists/${encodeURIComponent(gistId.trim())}`
      : 'https://api.github.com/gists';

    const res = await fetch(url, {
      method: isUpdate ? 'PATCH' : 'POST',
      headers: {
        Authorization: `Bearer ${token.trim()}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`云端上传失败 (${res.status}): ${errText.slice(0, 120)}`);
    }
    const data = await res.json();
    return data.id;
  }

  async function pullFromGist(token, gistId) {
    if (!token || !gistId) throw new Error('拉取同步需要同时填写 Token 和 Gist ID');
    const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId.trim())}`, {
      headers: {
        Authorization: `Bearer ${token.trim()}`,
        Accept: 'application/vnd.github+json'
      }
    });
    if (!res.ok) {
      throw new Error(`云端拉取失败 (${res.status})`);
    }
    const data = await res.json();
    const file = data?.files?.['ai-pulse-state.json'];
    if (!file || !file.content) throw new Error('Gist 中未找到 ai-pulse-state.json');
    return JSON.parse(file.content);
  }

  window.PulseStorage = {
    loadState,
    saveState,
    loadSyncConfig,
    saveSyncConfig,
    pushToGist,
    pullFromGist
  };
})();
