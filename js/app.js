/**
 * AI Pulse Board — Main Frontend Application
 */
(function () {
  const CAT_LABELS = {
    'new-model': '🚀 新模型发布',
    'new-tool': '🛠️ 新工具/开源',
    community: '💬 社区真实口碑',
    youtube: '🎬 油管视频',
    industry: '🌐 行业动态'
  };

  const BOOKMARK_TAGS = ['待试玩', '工作提效', '稍后看', '重要参考'];

  let userState = window.PulseStorage.loadState();
  let feedData = { meta: {}, items: [] };
  let sourcesData = { youtubeChannels: [] };

  const ui = {
    activeTab: 'feed',
    timeWindow: '7d',
    category: 'all',
    unreadOnly: false,
    sentiment: 'all',
    ytLang: 'all',
    ytCreator: 'all',
    bookmarkTag: 'all',
    search: '',
    activeDetailId: null
  };

  // Helpers
  function esc(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(url) {
    if (!url) return '#';
    return /^https?:\/\//i.test(url) ? url : '#';
  }

  function formatRelativeTime(iso) {
    const ts = Date.parse(iso || '');
    if (isNaN(ts)) return '近期';
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return '刚刚';
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins} 分钟前`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} 小时前`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days} 天前`;
    const d = new Date(ts);
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  }

  function formatExactTime(iso) {
    const ts = Date.parse(iso || '');
    if (isNaN(ts)) return '未知';
    const d = new Date(ts);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function isRead(id) {
    return userState.readIds.includes(id);
  }

  function markRead(id) {
    if (!userState.readIds.includes(id)) {
      userState.readIds.push(id);
      if (userState.readIds.length > 500) {
        userState.readIds = userState.readIds.slice(-500);
      }
      window.PulseStorage.saveState(userState);
    }
  }

  function isBookmarked(id) {
    return Boolean(userState.bookmarks[id]);
  }

  function isNewSinceLastVisit(item) {
    const itemTs = Date.parse(item.publishedAt || '');
    const cpTs = Date.parse(userState.lastVisitCheckpoint || '');
    if (isNaN(itemTs) || isNaN(cpTs)) return false;
    return itemTs > cpTs;
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.add('hidden'), 2600);
  }

  function getActiveChannels() {
    if (Array.isArray(userState.customChannels)) {
      return userState.customChannels;
    }
    return sourcesData.youtubeChannels || [];
  }

  function getAllItems() {
    // Combine live feed items with any archived bookmarked snapshots not currently in feed.json
    const map = new Map();
    for (const item of feedData.items || []) {
      map.set(item.id, item);
    }
    return Array.from(map.values());
  }

  function getBookmarkedItems() {
    const liveMap = new Map((feedData.items || []).map((i) => [i.id, i]));
    const list = [];
    for (const [id, entry] of Object.entries(userState.bookmarks || {})) {
      const item = liveMap.get(id) || entry.snapshot;
      if (item) {
        list.push({ item, meta: entry });
      }
    }
    return list.sort((a, b) => Date.parse(b.meta.savedAt || 0) - Date.parse(a.meta.savedAt || 0));
  }

  // Theme
  function applyTheme() {
    const dark = userState.theme === 'dark';
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    const icon = document.getElementById('themeIcon');
    icon.innerHTML = dark
      ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>'
      : '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>';
  }

  // Matches search
  function matchesSearch(item, q) {
    if (!q) return true;
    const lower = q.toLowerCase();
    const hay = [
      item.title,
      item.originalTitle,
      item.summary,
      item.sourceName,
      ...(item.tags || []),
      ...(item.feedback?.useCases || []),
      ...(item.feedback?.pros || []),
      ...(item.feedback?.cons || [])
    ]
      .join(' ')
      .toLowerCase();
    return hay.includes(lower);
  }

  // Renderers
  function renderHeaderAndCatchup() {
    const items = getAllItems();
    const lastUpd = feedData.meta?.lastUpdated ? formatExactTime(feedData.meta.lastUpdated) : '刚刚';
    document.getElementById('lastUpdatedLabel').textContent = `更新 ${lastUpd} · ${items.length} 条情报`;

    const newSinceItems = items.filter((i) => isNewSinceLastVisit(i));
    const unreadNewCount = newSinceItems.filter((i) => !isRead(i.id)).length;
    const unreadHighlights = items.filter((i) => i.isHighlight && !isRead(i.id)).length;

    document.getElementById('countSinceLast').textContent = newSinceItems.length;

    // Badges
    const dNew = document.getElementById('desktopBadgeNew');
    const mDot = document.getElementById('mobileDotNew');
    if (unreadNewCount > 0) {
      dNew.textContent = unreadNewCount;
      dNew.classList.remove('hidden');
      mDot.classList.remove('hidden');
    } else {
      dNew.classList.add('hidden');
      mDot.classList.add('hidden');
    }

    const bCount = Object.keys(userState.bookmarks || {}).length;
    const dBm = document.getElementById('desktopBadgeBookmarks');
    const mBm = document.getElementById('mobileBadgeBookmarks');
    if (bCount > 0) {
      dBm.textContent = bCount;
      dBm.classList.remove('hidden');
      mBm.textContent = bCount;
      mBm.classList.remove('hidden');
    } else {
      dBm.classList.add('hidden');
      mBm.classList.add('hidden');
    }

    const cpAgo = formatRelativeTime(userState.lastVisitCheckpoint);
    const titleEl = document.getElementById('catchupTitle');
    const subEl = document.getElementById('catchupSub');

    if (unreadNewCount > 0 || unreadHighlights > 0) {
      titleEl.textContent = `距离上次查看（${cpAgo}）新增 ${newSinceItems.length} 条动态 · 本周还有 ${unreadHighlights} 件必看大事未读`;
      subEl.textContent = userState.isFirstVisitSimulated
        ? '提示：首次打开已自动按“昨天看过”演示防漏看效果；看完后点“全部已读”或刷新访问点，下次打开即按你的真实节奏增量提醒。'
        : '所有重要发布在后台保留 30 天，隔几天再看也能通过上方置顶大事与「上次后新增」一键补齐。';
    } else {
      titleEl.textContent = `👏 太棒了！截至 ${formatExactTime(new Date().toISOString())}，近期重磅动态你已全部掌握`;
      subEl.textContent = '可随时切换“近7天/全部”复盘，或在下方进入工具口碑库与油管博主专区。';
    }

    document.getElementById('visitCheckpointInfo').textContent = `当前记录的“上次访问基准时间”：${formatExactTime(userState.lastVisitCheckpoint)}（${cpAgo}）`;
  }

  function renderHighlights() {
    const rail = document.getElementById('highlightsRail');
    const section = document.getElementById('highlightsSection');
    const highlights = getAllItems()
      .filter((i) => i.isHighlight || (i.importance >= 9 && i.category !== 'youtube'))
      .slice(0, 6);

    if (highlights.length === 0 || ui.search) {
      section.classList.add('hidden');
      return;
    }
    section.classList.remove('hidden');

    rail.innerHTML = highlights
      .map((item) => {
        const read = isRead(item.id);
        const firstUseCase = item.feedback?.useCases?.[0] || item.summary;
        return `
          <article class="highlight-card ${read ? 'is-read' : ''}" data-open-id="${esc(item.id)}">
            <div class="highlight-top">
              <span class="meta-left">
                ${read ? '' : '<span class="unread-dot" title="未读"></span>'}
                <span class="cat-badge ${esc(item.category)}">${CAT_LABELS[item.category] || '重要'}</span>
              </span>
              <span class="sentiment-pill ${esc(item.sentimentLevel || 'neutral')}">${esc(item.sentiment || '高关注')}</span>
            </div>
            <div class="highlight-title">${esc(item.title)}</div>
            <div class="highlight-usecase"><span class="highlight-usecase-text">🎯 ${esc(firstUseCase)}</span></div>
            <div class="highlight-foot">
              <span>${esc(item.sourceName)} · ${formatRelativeTime(item.publishedAt)}</span>
              <span>${isBookmarked(item.id) ? '⭐ 已收藏' : '点击看口碑 →'}</span>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function renderFeedbackBlock(item, compact = false) {
    const fb = item.feedback;
    if (!fb) return '';
    const useCases = (fb.useCases || []).slice(0, compact ? 2 : 4);
    const pros = (fb.pros || []).slice(0, compact ? 1 : 3);
    const cons = (fb.cons || []).slice(0, compact ? 1 : 3);

    return `
      <div class="feedback-box">
        ${
          useCases.length
            ? `<div>
                <div class="fb-section-label">🎯 大家拿它干嘛（应用场景）</div>
                <ul class="fb-list">${useCases.map((u) => `<li>${esc(u)}</li>`).join('')}</ul>
              </div>`
            : ''
        }
        ${
          pros.length || cons.length
            ? `<div class="fb-split">
                ${
                  pros.length
                    ? `<div class="fb-pro">
                        <div class="fb-section-label">👍 真香点 / 好评</div>
                        <ul class="fb-list">${pros.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
                      </div>`
                    : ''
                }
                ${
                  cons.length
                    ? `<div class="fb-con">
                        <div class="fb-section-label">🤔 槽点 / 局限</div>
                        <ul class="fb-list">${cons.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
                      </div>`
                    : ''
                }
              </div>`
            : ''
        }
      </div>
    `;
  }

  function renderStandardCard(item, opts = {}) {
    const read = isRead(item.id);
    const bm = isBookmarked(item.id);
    const isNew = isNewSinceLastVisit(item);
    const isYt = item.category === 'youtube';
    const bmEntry = userState.bookmarks[item.id];

    return `
      <article class="card ${read ? 'is-read' : ''}" data-card-id="${esc(item.id)}">
        <div class="card-meta">
          <div class="meta-left">
            ${read ? '' : '<span class="unread-dot" title="未读"></span>'}
            <span class="cat-badge ${esc(item.category)}">${CAT_LABELS[item.category] || 'AI资讯'}</span>
            ${isNew ? '<span class="new-since-badge">上次后新增</span>' : ''}
            <span>${esc(item.sourceName)}</span>
            <span>·</span>
            <span>${formatRelativeTime(item.publishedAt)}</span>
          </div>
          <span class="sentiment-pill ${esc(item.sentimentLevel || 'neutral')}">${esc(item.sentiment || '值得关注')}</span>
        </div>

        <h3 class="card-title" data-open-id="${esc(item.id)}">${esc(item.title)}</h3>
        <p class="card-summary">${esc(item.summary)}</p>

        ${renderFeedbackBlock(item, !opts.expanded)}

        ${
          opts.showNotes && bmEntry
            ? `<div class="note-box">
                <div class="note-tags">
                  ${BOOKMARK_TAGS.map((t) => {
                    const active = (bmEntry.tags || []).includes(t);
                    return `<button class="note-tag-btn ${active ? 'active' : ''}" data-toggle-btag="${esc(t)}" data-id="${esc(item.id)}">${esc(t)}</button>`;
                  }).join('')}
                </div>
                <textarea class="note-input" data-note-id="${esc(item.id)}" placeholder="写点个人备忘（例如：周末试玩、适合做周报自动化）...">${esc(bmEntry.note || '')}</textarea>
              </div>`
            : ''
        }

        <div class="card-tags">
          ${(item.tags || []).map((t) => `<span class="tag-pill">#${esc(t)}</span>`).join('')}
        </div>

        <div class="card-footer">
          <div class="card-actions">
            <button class="action-btn ${bm ? 'bookmarked' : ''}" data-bookmark-id="${esc(item.id)}">
              ${bm ? '⭐ 已收藏' : '☆ 收藏'}
            </button>
            <button class="action-btn" data-open-id="${esc(item.id)}">详情</button>
          </div>
          <a class="link-btn ${isYt ? 'yt' : ''}" href="${safeUrl(item.url)}" target="_blank" rel="noopener noreferrer" data-external-id="${esc(item.id)}">
            ${isYt ? '去 YouTube 观看 ↗' : '查看原帖 / 官网 ↗'}
          </a>
        </div>
      </article>
    `;
  }

  function renderFeedList() {
    const container = document.getElementById('feedList');
    const now = Date.now();
    const windowMs = { '24h': 24 * 3600e3, '3d': 3 * 86400e3, '7d': 7 * 86400e3 };

    const filtered = getAllItems().filter((item) => {
      if (!matchesSearch(item, ui.search)) return false;
      if (ui.category !== 'all' && item.category !== ui.category) return false;
      if (ui.unreadOnly && isRead(item.id)) return false;

      if (ui.timeWindow === 'since-last') {
        if (!isNewSinceLastVisit(item)) return false;
      } else if (windowMs[ui.timeWindow]) {
        const ts = Date.parse(item.publishedAt || '');
        if (!isNaN(ts) && now - ts > windowMs[ui.timeWindow]) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <div class="empty-icon">✨</div>
          <div class="empty-title">当前筛选条件下暂无内容</div>
          <p class="muted">可以切换到「近7天」或「全部(30天)」查看更早的重要发布，或取消“仅看未读”。</p>
        </div>
      `;
      return;
    }

    container.innerHTML = filtered.map((item) => renderStandardCard(item, { expanded: false })).join('');
  }

  function renderReviewsList() {
    const container = document.getElementById('reviewsList');
    const filtered = getAllItems().filter((item) => {
      if (item.category === 'youtube') return false;
      if (!matchesSearch(item, ui.search)) return false;
      if (ui.sentiment !== 'all' && item.sentiment !== ui.sentiment) return false;
      return true;
    });

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <div class="empty-icon">🛠️</div>
          <div class="empty-title">暂无匹配的口碑评测</div>
          <p class="muted">试试切换其他口碑评级或清空搜索词。</p>
        </div>
      `;
      return;
    }

    container.innerHTML = filtered.map((item) => renderStandardCard(item, { expanded: true })).join('');
  }

  function renderYouTubeSection() {
    const channels = getActiveChannels().filter((c) => c.enabled !== false);
    const chipsContainer = document.getElementById('ytCreatorChips');
    const filteredChannels = channels.filter((c) => ui.ytLang === 'all' || c.lang === ui.ytLang);

    chipsContainer.innerHTML = [
      `<button class="pill sm ${ui.ytCreator === 'all' ? 'active' : ''}" data-yt-creator="all">全部订阅 (${filteredChannels.length})</button>`,
      ...filteredChannels.map(
        (c) =>
          `<button class="pill sm ${ui.ytCreator === c.name ? 'active' : ''}" data-yt-creator="${esc(c.name)}">${esc(c.name)}</button>`
      )
    ].join('');

    const videos = getAllItems().filter((item) => {
      if (item.category !== 'youtube') return false;
      if (!matchesSearch(item, ui.search)) return false;
      const enabledNames = new Set(channels.map((c) => c.name));
      if (enabledNames.size > 0 && !enabledNames.has(item.sourceName) && channels.some((c) => c.name === item.sourceName)) {
        return false;
      }
      if (ui.ytLang !== 'all' && item.channelLang !== ui.ytLang) return false;
      if (ui.ytCreator !== 'all' && item.sourceName !== ui.ytCreator) return false;
      return true;
    });

    const container = document.getElementById('youtubeList');
    if (videos.length === 0) {
      const selectedChannelObj = channels.find((c) => c.name === ui.ytCreator);
      container.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <div class="empty-icon">🎬</div>
          <div class="empty-title">暂无匹配的视频动态</div>
          <p class="muted">
            ${
              selectedChannelObj
                ? `该博主刚添加，尚未抓取历史视频。点击下方可直达频道主页，或运行一次数据更新脚本自动拉取最新视频。`
                : '可以点击右上角「刷新」或切换到「全部博主」查看。'
            }
          </p>
          ${
            selectedChannelObj
              ? `<a class="btn-chip yt" style="margin-top:10px;" href="${safeUrl(selectedChannelObj.url)}" target="_blank" rel="noopener noreferrer">直达 ${esc(selectedChannelObj.name)} YouTube 频道 ↗</a>`
              : ''
          }
        </div>
      `;
      return;
    }

    container.innerHTML = videos
      .map((item) => {
        const bm = isBookmarked(item.id);
        const isZh = item.channelLang === 'zh';
        const takeaway = item.feedback?.useCases?.[0] || item.summary;
        return `
          <article class="yt-card">
            <a class="yt-thumb ${isZh ? 'zh' : ''}" href="${safeUrl(item.url)}" target="_blank" rel="noopener noreferrer" data-external-id="${esc(item.id)}">
              ${
                item.thumbnail
                  ? `<img src="${safeUrl(item.thumbnail)}" alt="${esc(item.title)}" loading="lazy" />`
                  : `<div class="yt-thumb-fallback">
                      <div class="yt-play-circle">▶</div>
                      <div class="yt-creator-overlay">${esc(item.sourceName)}</div>
                    </div>`
              }
              <span class="yt-lang-pill">${isZh ? '🇨🇳 中文实战' : '🌍 海外头部'}</span>
              ${item.duration ? `<span class="yt-duration">${esc(item.duration)}</span>` : ''}
            </a>
            <div class="yt-body">
              <div class="meta-left">
                <strong>${esc(item.sourceName)}</strong>
                <span>·</span>
                <span>${formatRelativeTime(item.publishedAt)}</span>
                ${isNewSinceLastVisit(item) ? '<span class="new-since-badge">新更新</span>' : ''}
              </div>
              <h3 class="yt-title">${esc(item.title)}</h3>
              ${item.originalTitle && item.originalTitle !== item.title ? `<div class="yt-original">${esc(item.originalTitle)}</div>` : ''}
              <div class="yt-takeaway">💡 ${esc(takeaway)}</div>
              <div class="card-footer" style="margin-top:auto;">
                <button class="action-btn ${bm ? 'bookmarked' : ''}" data-bookmark-id="${esc(item.id)}">
                  ${bm ? '⭐ 已收藏' : '☆ 稍后看'}
                </button>
                <a class="link-btn yt" href="${safeUrl(item.url)}" target="_blank" rel="noopener noreferrer" data-external-id="${esc(item.id)}">
                  ▶ YouTube 观看 ↗
                </a>
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function renderBookmarksSection() {
    const container = document.getElementById('bookmarksList');
    const saved = getBookmarkedItems().filter(({ item, meta }) => {
      if (!matchesSearch(item, ui.search)) return false;
      if (ui.bookmarkTag !== 'all' && !(meta.tags || []).includes(ui.bookmarkTag)) return false;
      return true;
    });

    if (saved.length === 0) {
      container.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <div class="empty-icon">⭐</div>
          <div class="empty-title">收藏夹还是空的</div>
          <p class="muted">刷到重磅新模型、好用的工具案例或想看的 YouTube 视频，点卡片左下角「☆ 收藏」就会沉淀到这里，还能写个人实战笔记。</p>
        </div>
      `;
      return;
    }

    container.innerHTML = saved.map(({ item }) => renderStandardCard(item, { expanded: true, showNotes: true })).join('');
  }

  function renderAll() {
    renderHeaderAndCatchup();
    renderHighlights();
    renderFeedList();
    renderReviewsList();
    renderYouTubeSection();
    renderBookmarksSection();
  }

  // Detail Modal
  function openDetail(id) {
    const item = getAllItems().find((i) => i.id === id) || userState.bookmarks[id]?.snapshot;
    if (!item) return;
    ui.activeDetailId = id;
    markRead(id);
    renderAll();

    const bm = isBookmarked(id);
    const isYt = item.category === 'youtube';
    document.getElementById('detailMeta').innerHTML = `
      <div class="meta-left">
        <span class="cat-badge ${esc(item.category)}">${CAT_LABELS[item.category] || 'AI资讯'}</span>
        <span>${esc(item.sourceName)}</span>
        <span>·</span>
        <span>${formatExactTime(item.publishedAt)}</span>
      </div>
    `;

    document.getElementById('detailBody').innerHTML = `
      <h2 style="margin:0; font-size:19px; line-height:1.38;">${esc(item.title)}</h2>
      ${item.originalTitle && item.originalTitle !== item.title ? `<div class="muted">原标题：${esc(item.originalTitle)}</div>` : ''}
      <p class="card-summary" style="font-size:14.5px; color:var(--text);">${esc(item.summary)}</p>
      ${renderFeedbackBlock(item, false)}
      <div class="card-tags">
        ${(item.tags || []).map((t) => `<span class="tag-pill">#${esc(t)}</span>`).join('')}
      </div>
    `;

    document.getElementById('detailFoot').innerHTML = `
      <button class="btn-chip ${bm ? 'primary' : 'ghost'}" id="detailBookmarkBtn">
        ${bm ? '⭐ 已在收藏夹' : '☆ 加入收藏夹'}
      </button>
      <a class="btn-chip ${isYt ? 'yt' : 'primary'}" href="${safeUrl(item.url)}" target="_blank" rel="noopener noreferrer">
        ${isYt ? '▶ 打开 YouTube 观看 ↗' : '前往原帖 / 官网 ↗'}
      </a>
    `;

    document.getElementById('detailBookmarkBtn').onclick = () => {
      toggleBookmark(id);
      openDetail(id);
    };

    document.getElementById('detailModal').classList.remove('hidden');
  }

  function closeDetail() {
    document.getElementById('detailModal').classList.add('hidden');
    ui.activeDetailId = null;
  }

  // Bookmarks
  function toggleBookmark(id) {
    if (userState.bookmarks[id]) {
      delete userState.bookmarks[id];
      showToast('已取消收藏');
    } else {
      const item = getAllItems().find((i) => i.id === id);
      if (!item) return;
      userState.bookmarks[id] = {
        savedAt: new Date().toISOString(),
        note: '',
        tags: item.category === 'youtube' ? ['稍后看'] : ['待试玩'],
        snapshot: item
      };
      showToast('⭐ 已加入收藏夹');
    }
    window.PulseStorage.saveState(userState);
    renderAll();
  }

  // Channel Manager
  function renderChannelManager() {
    const channels = getActiveChannels();
    const list = document.getElementById('channelManagerList');
    list.innerHTML = channels
      .map(
        (ch, idx) => `
        <div class="channel-row">
          <div class="channel-row-info">
            <div class="channel-row-name">
              <span>${esc(ch.name)}</span>
              <span class="tag-pill">${ch.lang === 'zh' ? '🇨🇳 中文' : '🌍 海外'}</span>
            </div>
            <div class="channel-row-sub">${esc(ch.focus || ch.url || ch.channelId)}</div>
          </div>
          <div class="card-actions">
            <button class="action-btn" data-toggle-ch="${idx}">${ch.enabled === false ? '已停用' : '已订阅'}</button>
            <a class="action-btn" href="${safeUrl(ch.url)}" target="_blank" rel="noopener noreferrer">主页↗</a>
            <button class="action-btn" data-delete-ch="${idx}" title="移除">🗑️</button>
          </div>
        </div>
      `
      )
      .join('');
  }

  function openChannelManager() {
    renderChannelManager();
    document.getElementById('channelsModal').classList.remove('hidden');
  }

  // Switch tab
  function switchTab(tab) {
    ui.activeTab = tab;
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `panel-${tab}`));
    document.querySelectorAll('.nav-btn, .mnav-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Data Loading & Live Refresh
  async function loadData(bustCache = false) {
    const qs = bustCache ? `?t=${Date.now()}` : '';
    const [feedRes, srcRes] = await Promise.all([
      fetch(`./data/feed.json${qs}`),
      fetch(`./data/sources.json${qs}`)
    ]);
    if (feedRes.ok) feedData = await feedRes.json();
    if (srcRes.ok) sourcesData = await srcRes.json();
    renderAll();
  }

  async function triggerRefresh() {
    const btn = document.getElementById('btnRefresh');
    btn.classList.add('spinning');
    try {
      // Try local PowerShell server live fetch endpoint first
      const res = await fetch('./api/refresh', { method: 'POST' });
      if (res.ok) {
        await loadData(true);
        showToast('✅ 已完成实时抓取并刷新最新情报');
        return;
      }
    } catch {
      // Static hosting mode (GitHub Pages / Vercel) — reload latest feed.json
    }
    try {
      await loadData(true);
      showToast('🔄 已同步云端最新情报快照');
    } catch {
      showToast('刷新失败，请检查网络连接');
    } finally {
      btn.classList.remove('spinning');
    }
  }

  // Event Bindings
  function bindEvents() {
    document.querySelectorAll('.nav-btn, .mnav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.getElementById('brandHome').addEventListener('click', () => switchTab('feed'));
    document.getElementById('btnRefresh').addEventListener('click', triggerRefresh);
    document.getElementById('btnTheme').addEventListener('click', () => {
      userState.theme = userState.theme === 'dark' ? 'light' : 'dark';
      window.PulseStorage.saveState(userState);
      applyTheme();
    });

    // Search
    const searchInput = document.getElementById('searchInput');
    const searchClear = document.getElementById('searchClear');
    searchInput.addEventListener('input', () => {
      ui.search = searchInput.value.trim();
      searchClear.classList.toggle('hidden', !ui.search);
      renderAll();
    });
    searchClear.addEventListener('click', () => {
      searchInput.value = '';
      ui.search = '';
      searchClear.classList.add('hidden');
      renderAll();
    });

    // Catch-up buttons
    document.getElementById('btnShowSinceLast').addEventListener('click', () => {
      ui.timeWindow = 'since-last';
      document.querySelectorAll('#timeFilterRow .pill').forEach((p) =>
        p.classList.toggle('active', p.dataset.window === 'since-last')
      );
      renderFeedList();
      showToast('✨ 已筛选上次访问后的新增内容');
    });

    document.getElementById('btnMarkAllRead').addEventListener('click', () => {
      const ids = getAllItems().map((i) => i.id);
      userState.readIds = Array.from(new Set([...userState.readIds, ...ids]));
      userState.lastVisitCheckpoint = new Date().toISOString();
      userState.isFirstVisitSimulated = false;
      window.PulseStorage.saveState(userState);
      renderAll();
      showToast('✅ 已全部标为已读，并更新了“上次访问点”');
    });

    // Filter rows
    document.getElementById('timeFilterRow').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      ui.timeWindow = btn.dataset.window;
      document.querySelectorAll('#timeFilterRow .pill').forEach((p) => p.classList.toggle('active', p === btn));
      renderFeedList();
    });

    document.getElementById('catFilterRow').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      ui.category = btn.dataset.cat;
      document.querySelectorAll('#catFilterRow .pill').forEach((p) => p.classList.toggle('active', p === btn));
      renderFeedList();
    });

    document.getElementById('toggleUnreadOnly').addEventListener('change', (e) => {
      ui.unreadOnly = e.target.checked;
      renderFeedList();
    });

    document.getElementById('sentimentFilterRow').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      ui.sentiment = btn.dataset.sentiment;
      document.querySelectorAll('#sentimentFilterRow .pill').forEach((p) => p.classList.toggle('active', p === btn));
      renderReviewsList();
    });

    document.getElementById('ytLangFilterRow').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      ui.ytLang = btn.dataset.lang;
      ui.ytCreator = 'all';
      document.querySelectorAll('#ytLangFilterRow .pill').forEach((p) => p.classList.toggle('active', p === btn));
      renderYouTubeSection();
    });

    document.getElementById('ytCreatorChips').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      ui.ytCreator = btn.dataset.ytCreator;
      renderYouTubeSection();
    });

    document.getElementById('bookmarkTagFilterRow').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      ui.bookmarkTag = btn.dataset.btag;
      document.querySelectorAll('#bookmarkTagFilterRow .pill').forEach((p) => p.classList.toggle('active', p === btn));
      renderBookmarksSection();
    });

    // Global delegated clicks for cards, bookmarks, notes
    document.body.addEventListener('click', (e) => {
      const bmBtn = e.target.closest('[data-bookmark-id]');
      if (bmBtn) {
        e.stopPropagation();
        toggleBookmark(bmBtn.dataset.bookmarkId);
        return;
      }

      const extLink = e.target.closest('[data-external-id]');
      if (extLink) {
        markRead(extLink.dataset.externalId);
        setTimeout(renderAll, 200);
        return;
      }

      const btagBtn = e.target.closest('[data-toggle-btag]');
      if (btagBtn) {
        const id = btagBtn.dataset.id;
        const tag = btagBtn.dataset.toggleBtag;
        const entry = userState.bookmarks[id];
        if (entry) {
          const set = new Set(entry.tags || []);
          if (set.has(tag)) set.delete(tag);
          else set.add(tag);
          entry.tags = Array.from(set);
          window.PulseStorage.saveState(userState);
          renderBookmarksSection();
        }
        return;
      }

      const openEl = e.target.closest('[data-open-id]');
      if (openEl) {
        openDetail(openEl.dataset.openId);
      }
    });

    document.body.addEventListener('input', (e) => {
      const noteEl = e.target.closest('[data-note-id]');
      if (noteEl) {
        const id = noteEl.dataset.noteId;
        if (userState.bookmarks[id]) {
          userState.bookmarks[id].note = noteEl.value;
          window.PulseStorage.saveState(userState);
        }
      }
    });

    // Detail Modal close
    document.getElementById('detailClose').addEventListener('click', closeDetail);
    document.getElementById('detailModal').addEventListener('click', (e) => {
      if (e.target.id === 'detailModal') closeDetail();
    });

    // Channel Manager Modal
    document.getElementById('btnManageChannels').addEventListener('click', openChannelManager);
    const closeChannels = () => document.getElementById('channelsModal').classList.add('hidden');
    document.getElementById('channelsClose').addEventListener('click', closeChannels);
    document.getElementById('channelsDone').addEventListener('click', closeChannels);
    document.getElementById('channelsModal').addEventListener('click', (e) => {
      if (e.target.id === 'channelsModal') closeChannels();
    });

    document.getElementById('addChannelForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('chName').value.trim();
      const lang = document.getElementById('chLang').value;
      const rawInput = document.getElementById('chUrlOrId').value.trim();
      const focus = document.getElementById('chFocus').value.trim();
      if (!name || !rawInput) return;

      let channelId = '';
      let url = rawInput;
      if (/^UC[a-zA-Z0-9_-]{22}$/.test(rawInput)) {
        channelId = rawInput;
        url = `https://www.youtube.com/channel/${channelId}`;
      } else if (rawInput.startsWith('@')) {
        url = `https://www.youtube.com/${rawInput}`;
      } else if (!/^https?:\/\//i.test(rawInput)) {
        url = `https://www.youtube.com/@${rawInput}`;
      }

      const list = [...getActiveChannels()];
      list.unshift({
        id: `yt-custom-${Date.now()}`,
        name,
        channelId,
        url,
        rssUrl: channelId ? `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}` : '',
        lang,
        focus: focus || '自定义订阅 AI 博主',
        enabled: true
      });
      userState.customChannels = list;
      window.PulseStorage.saveState(userState);
      e.target.reset();
      renderChannelManager();
      renderYouTubeSection();
      showToast(`✅ 已添加博主「${name}」`);
    });

    document.getElementById('channelManagerList').addEventListener('click', (e) => {
      const toggleBtn = e.target.closest('[data-toggle-ch]');
      const delBtn = e.target.closest('[data-delete-ch]');
      const list = [...getActiveChannels()];
      if (toggleBtn) {
        const idx = Number(toggleBtn.dataset.toggleCh);
        list[idx] = { ...list[idx], enabled: list[idx].enabled === false };
        userState.customChannels = list;
        window.PulseStorage.saveState(userState);
        renderChannelManager();
        renderYouTubeSection();
      } else if (delBtn) {
        const idx = Number(delBtn.dataset.deleteCh);
        list.splice(idx, 1);
        userState.customChannels = list;
        window.PulseStorage.saveState(userState);
        renderChannelManager();
        renderYouTubeSection();
        showToast('已移除该订阅频道');
      }
    });

    document.getElementById('btnDownloadSources').addEventListener('click', () => {
      const updated = { ...sourcesData, youtubeChannels: getActiveChannels(), updatedAt: new Date().toISOString() };
      const blob = new Blob([JSON.stringify(updated, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'sources.json';
      a.click();
      showToast('📥 已导出 sources.json，替换仓库里的 data/sources.json 即可云端生效');
    });

    // Settings Modal
    const openSettings = () => {
      const cfg = window.PulseStorage.loadSyncConfig();
      document.getElementById('syncToken').value = cfg.token || '';
      document.getElementById('syncGistId').value = cfg.gistId || '';
      document.getElementById('settingsModal').classList.remove('hidden');
    };
    const closeSettings = () => document.getElementById('settingsModal').classList.add('hidden');
    document.getElementById('btnSettings').addEventListener('click', openSettings);
    document.getElementById('btnExportFromBookmarks').addEventListener('click', openSettings);
    document.getElementById('settingsClose').addEventListener('click', closeSettings);
    document.getElementById('settingsModal').addEventListener('click', (e) => {
      if (e.target.id === 'settingsModal') closeSettings();
    });

    // Gist Sync
    document.getElementById('btnSyncPush').addEventListener('click', async () => {
      const token = document.getElementById('syncToken').value.trim();
      const gistId = document.getElementById('syncGistId').value.trim();
      const status = document.getElementById('syncStatus');
      status.textContent = '正在上传到 GitHub Gist...';
      try {
        const newGistId = await window.PulseStorage.pushToGist(userState, token, gistId);
        document.getElementById('syncGistId').value = newGistId;
        window.PulseStorage.saveSyncConfig({ token, gistId: newGistId });
        status.textContent = `✅ 上传成功！Gist ID: ${newGistId}（在手机端填入同一 Token 和 Gist ID 点击拉取即可同步）`;
        showToast('☁️ 收藏与笔记已同步到云端');
      } catch (err) {
        status.textContent = `❌ ${err.message}`;
      }
    });

    document.getElementById('btnSyncPull').addEventListener('click', async () => {
      const token = document.getElementById('syncToken').value.trim();
      const gistId = document.getElementById('syncGistId').value.trim();
      const status = document.getElementById('syncStatus');
      status.textContent = '正在从 GitHub Gist 拉取...';
      try {
        const remote = await window.PulseStorage.pullFromGist(token, gistId);
        userState = { ...userState, ...remote };
        window.PulseStorage.saveState(userState);
        window.PulseStorage.saveSyncConfig({ token, gistId });
        applyTheme();
        renderAll();
        status.textContent = `✅ 拉取成功！已同步 ${Object.keys(userState.bookmarks || {}).length} 条收藏。`;
        showToast('☁️ 已从云端恢复收藏与进度');
      } catch (err) {
        status.textContent = `❌ ${err.message}`;
      }
    });

    // Local Backup Export / Import
    document.getElementById('btnExportBackup').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(userState, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `ai-pulse-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      showToast('💾 已导出本地备份文件');
    });

    document.getElementById('inputImportBackup').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        userState = { ...userState, ...parsed };
        window.PulseStorage.saveState(userState);
        applyTheme();
        renderAll();
        showToast('✅ 已成功导入收藏与阅读记录');
      } catch {
        showToast('❌ 备份文件格式无效');
      }
      e.target.value = '';
    });

    // Checkpoint controls
    document.getElementById('btnUpdateCheckpoint').addEventListener('click', () => {
      userState.lastVisitCheckpoint = new Date().toISOString();
      userState.isFirstVisitSimulated = false;
      window.PulseStorage.saveState(userState);
      renderAll();
      showToast('🕒 已将当前时间设为“上次访问点”');
    });

    document.getElementById('btnSimulate3DaysAgo').addEventListener('click', () => {
      userState.lastVisitCheckpoint = new Date(Date.now() - 3 * 86400e3).toISOString();
      userState.isFirstVisitSimulated = true;
      window.PulseStorage.saveState(userState);
      renderAll();
      closeSettings();
      showToast('🕒 已模拟“3天前看过”，可点「✨ 上次后新增」体验');
    });

    document.getElementById('btnClearRead').addEventListener('click', () => {
      userState.readIds = [];
      window.PulseStorage.saveState(userState);
      renderAll();
      showToast('已清空所有已读标记');
    });
  }

  // Register Service Worker for PWA installability
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // Init
  applyTheme();
  bindEvents();
  loadData().catch((err) => {
    console.error(err);
    document.getElementById('lastUpdatedLabel').textContent = '加载失败，请通过本地服务或网页托管打开';
  });
})();
