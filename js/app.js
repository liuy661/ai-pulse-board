/**
 * AI Pulse Board v2.0 — Clean Scannable List + Full Chinese Reader + Mutually Exclusive Tabs
 *
 * Clear separation (ZERO overlap between tabs):
 * - 📰 全球资讯 (news):     category === 'industry' (国内大事 + 海外动态)
 * - 🛠️ 模型与工具 (tools):   category in ['new-model', 'new-tool', 'community']
 * - 🎬 油管博主 (youtube):  category === 'youtube'
 * - ⭐ 我的收藏 (bookmarks): user-starred items across all 3 tabs + personal notes
 */
(function () {
  const TOOL_CATS = new Set(['new-model', 'new-tool', 'community']);
  const CAT_LABELS = {
    industry: '行业新闻',
    'new-model': '🚀 新模型',
    'new-tool': '🛠️ 新工具',
    community: '💬 社区实测',
    youtube: '🎬 油管视频'
  };
  const BOOKMARK_TAGS = ['待试玩', '工作提效', '稍后看', '重要参考'];

  let userState = window.PulseStorage.loadState();
  let feedData = { meta: {}, items: [] };
  let sourcesData = { youtubeChannels: [] };

  const ui = {
    activeTab: 'digest',
    newsRegion: 'all',
    timeWindow: '7d',
    unreadOnly: false,
    toolType: 'all',
    toolRegion: 'all',
    sentiment: 'all',
    ytLang: 'all',
    ytCreator: 'all',
    bookmarkTag: 'all',
    search: ''
  };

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

  function inferRegion(item) {
    if (item.region === 'cn' || item.region === 'global') return item.region;
    if (item.channelLang === 'zh') return 'cn';
    const text = `${item.title || ''} ${item.sourceName || ''}`;
    return /(中国|国内|国产|深度求索|deepseek|阿里|通义|千问|qwen|字节|豆包|腾讯|混元|百度|文心|华为|昇腾|智谱|glm|月之暗面|kimi|minimax|量子位|机器之心|36氪|爱范儿|少数派|秋芝|花叔|卡兹克)/i.test(
      text
    )
      ? 'cn'
      : 'global';
  }

  function itemBucket(item) {
    if (item.category === 'youtube' || item.sourceType === 'youtube') return 'youtube';
    if (TOOL_CATS.has(item.category)) return 'tools';
    return 'news';
  }

  function formatRelativeTime(iso) {
    const ts = Date.parse(iso || '');
    if (isNaN(ts)) return '近期';
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return '刚刚';
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins}分钟前`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}小时前`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}天前`;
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
      if (userState.readIds.length > 500) userState.readIds = userState.readIds.slice(-500);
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
    showToast._timer = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  function getActiveChannels() {
    return Array.isArray(userState.customChannels) ? userState.customChannels : sourcesData.youtubeChannels || [];
  }

  function getAllItems() {
    return (feedData.items||[]).filter(i=>/[一-龥]/.test(i.title)&& (i.articleZh?.match(/[一-龥]/g)||[]).length>=40 && (i.summary?.match(/[一-龥]/g)||[]).length>=6);
  }

  function getBookmarkedItems() {
    const liveMap = new Map(getAllItems().map((i) => [i.id, i]));
    const list = [];
    for (const [id, entry] of Object.entries(userState.bookmarks || {})) {
      const item = liveMap.get(id) || entry.snapshot;
      if (item) list.push({ item, meta: entry });
    }
    return list.sort((a, b) => Date.parse(b.meta.savedAt || 0) - Date.parse(a.meta.savedAt || 0));
  }

  function applyTheme() {
    const dark = userState.theme === 'dark';
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    document.getElementById('themeIcon').innerHTML = dark
      ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>'
      : '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>';
  }

  function matchesSearch(item, q) {
    if (!q) return true;
    const lower = q.toLowerCase();
    const hay = [
      item.title,
      item.originalTitle,
      item.summary,
      item.articleZh,
      item.sourceName,
      ...(item.keyPoints || []),
      ...(item.tags || []),
      ...(item.feedback?.useCases || [])
    ]
      .join(' ')
      .toLowerCase();
    return hay.includes(lower);
  }

  function passesTimeWindow(item) {
    if (ui.timeWindow === 'all') return true;
    if (ui.timeWindow === 'since-last') return isNewSinceLastVisit(item);
    const map = { '24h': 24 * 3600e3, '3d': 3 * 86400e3, '7d': 7 * 86400e3 };
    const limit = map[ui.timeWindow];
    if (!limit) return true;
    const ts = Date.parse(item.publishedAt || '');
    return isNaN(ts) || Date.now() - ts <= limit;
  }

  // Render clean compact list row (ONLY title + tiny meta + recommendation + bookmark)
  function renderCompactRow(item, opts = {}) {
    const read = isRead(item.id);
    const bm = isBookmarked(item.id);
    const region = inferRegion(item);
    const isNew = isNewSinceLastVisit(item);
    const subParts = [
      item.category==='youtube'?basisLabel(item):'',
      `<span class="region-tag ${region}">${region === 'cn' ? '🇨🇳 国内' : '🌍 海外'}</span>`,
      opts.showCat ? `<span>${CAT_LABELS[item.category] || ''}</span>` : '',
      `<span>${esc(item.sourceName)}</span>`,
      item.duration ? `<span>⏱ ${esc(item.duration)}</span>` : '',
      `<span>${formatRelativeTime(item.publishedAt)}</span>`,
      isNew ? '<span class="new-dot-tag">新</span>' : ''
    ].filter(Boolean);

    return `
      <div class="list-row ${read ? 'is-read' : ''}" data-open-id="${esc(item.id)}">
        <div class="row-main">
          <div class="row-title-line">
            ${read ? '' : '<span class="unread-dot" title="未读"></span>'}
            <div class="row-title">${esc(item.title)}</div>
          </div>
          <div class="row-sub">${subParts.join(' · ')}</div>
        </div>
        <div class="row-right">
          <span class="sentiment-pill ${esc(item.sentimentLevel || 'neutral')}">${esc(item.sentiment || '值得关注')}</span>
          <button class="star-btn ${bm ? 'active' : ''}" data-bookmark-id="${esc(item.id)}" title="${bm ? '取消收藏' : '收藏'}" aria-label="收藏">
            ${bm ? '★' : '☆'}
          </button>
        </div>
      </div>
    `;
  }

  function renderHeaderAndCatchup() {
    const items = getAllItems();
    const lastUpd = feedData.meta?.lastDigest ? formatExactTime(feedData.meta.lastDigest) : '暂无';
    document.getElementById('lastUpdatedLabel').textContent = `摘要 ${lastUpd} · ${items.length} 条情报`;

    const newsItems = items.filter((i) => itemBucket(i) === 'news');
    const toolItems = items.filter((i) => itemBucket(i) === 'tools');
    const newNewsUnread = newsItems.filter((i) => isNewSinceLastVisit(i) && !isRead(i.id)).length;
    const newToolsUnread = toolItems.filter((i) => isNewSinceLastVisit(i) && !isRead(i.id)).length;
    const newNewsCount = newsItems.filter((i) => isNewSinceLastVisit(i)).length;

    document.getElementById('countSinceLast').textContent = newNewsCount;

    const dNews = document.getElementById('desktopBadgeNews');
    const mNews = document.getElementById('mobileDotNews');
    dNews.textContent = newNewsUnread;
    dNews.classList.toggle('hidden', newNewsUnread === 0);
    mNews.classList.toggle('hidden', newNewsUnread === 0);

    const dTools = document.getElementById('desktopBadgeTools');
    const mTools = document.getElementById('mobileDotTools');
    dTools.textContent = newToolsUnread;
    dTools.classList.toggle('hidden', newToolsUnread === 0);
    mTools.classList.toggle('hidden', newToolsUnread === 0);

    const bCount = Object.keys(userState.bookmarks || {}).length;
    const dBm = document.getElementById('desktopBadgeBookmarks');
    const mBm = document.getElementById('mobileBadgeBookmarks');
    dBm.textContent = bCount;
    dBm.classList.toggle('hidden', bCount === 0);
    mBm.textContent = bCount;
    mBm.classList.toggle('hidden', bCount === 0);

    const cpAgo = formatRelativeTime(userState.lastVisitCheckpoint);
    const totalNewUnread = newNewsUnread + newToolsUnread;
    const catchupText = document.getElementById('catchupText');
    if (totalNewUnread > 0) {
      catchupText.textContent = `距上次查看（${cpAgo}）新增 ${newNewsUnread} 条资讯 · ${newToolsUnread} 个新模型/工具未读`;
    } else {
      catchupText.textContent = `👏 截至 ${formatExactTime(new Date().toISOString())}，暂无新增未读资讯或工具`;
    }

    document.getElementById('visitCheckpointInfo').textContent = `当前“上次访问基准”：${formatExactTime(userState.lastVisitCheckpoint)}（${cpAgo}）`;
  }

  function renderHighlights() {
    const rail = document.getElementById('highlightsRail');
    const section = document.getElementById('highlightsSection');
    const highlights = getAllItems()
      .filter((i) => itemBucket(i) !== 'youtube' && (i.isHighlight || i.importance >= 9))
      .slice(0, 6);

    if (highlights.length === 0 || ui.search) {
      section.classList.add('hidden');
      return;
    }
    section.classList.remove('hidden');

    rail.innerHTML = highlights
      .map((item) => {
        const read = isRead(item.id);
        const region = inferRegion(item);
        return `
          <div class="hl-chip ${read ? 'is-read' : ''}" data-open-id="${esc(item.id)}">
            <div class="hl-top">
              <span class="region-tag ${region}">${region === 'cn' ? '🇨🇳 国内' : '🌍 海外'}</span>
              <span class="sentiment-pill ${esc(item.sentimentLevel || 'neutral')}">${esc(item.sentiment || '重磅')}</span>
            </div>
            <div class="hl-title">${esc(item.title)}</div>
          </div>
        `;
      })
      .join('');
  }

  function renderNewsTab() {
    const container = document.getElementById('newsList');
    const filtered = getAllItems().filter((item) => {
      if (itemBucket(item) !== 'news') return false;
      if (!matchesSearch(item, ui.search)) return false;
      if (ui.newsRegion !== 'all' && inferRegion(item) !== ui.newsRegion) return false;
      if (!passesTimeWindow(item)) return false;
      if (ui.unreadOnly && isRead(item.id)) return false;
      return true;
    });

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">📰</div>
          <div class="empty-title">当前条件下暂无新闻</div>
          <p class="muted">可切换为「近7天」「30天」或「全部地区」查看完整资讯。</p>
        </div>
      `;
      return;
    }

    container.innerHTML = uniqueEvents(filtered).map((item) => renderCompactRow(item)).join('');
  }

  function renderToolsTab() {
    const container = document.getElementById('toolsList');
    const filtered = getAllItems().filter((item) => {
      if (itemBucket(item) !== 'tools') return false;
      if (!matchesSearch(item, ui.search)) return false;
      if (ui.toolType !== 'all' && item.category !== ui.toolType) return false;
      if (ui.toolRegion !== 'all' && inferRegion(item) !== ui.toolRegion) return false;
      if (ui.sentiment !== 'all' && item.sentiment !== ui.sentiment) return false;
      return true;
    });

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">🛠️</div>
          <div class="empty-title">当前筛选下暂无模型或工具</div>
          <p class="muted">试试切换「全部」或调整推荐度筛选。</p>
        </div>
      `;
      return;
    }

    container.innerHTML = uniqueEvents(filtered).map((item) => renderCompactRow(item, { showCat: true })).join('');
  }

  function renderYouTubeTab() {
    const channels = getActiveChannels().filter((c) => c.enabled !== false);
    const filteredChannels = channels.filter((c) => ui.ytLang === 'all' || c.lang === ui.ytLang);

    document.getElementById('ytCreatorChips').innerHTML = [
      `<button class="pill sm ${ui.ytCreator === 'all' ? 'active' : ''}" data-yt-creator="all">全部订阅 (${filteredChannels.length})</button>`,
      ...filteredChannels.map(
        (c) => `<button class="pill sm ${ui.ytCreator === c.name ? 'active' : ''}" data-yt-creator="${esc(c.name)}">${esc(c.name)}</button>`
      )
    ].join('');

    const videos = getAllItems().filter((item) => {
      if (itemBucket(item) !== 'youtube') return false;
      if (!matchesSearch(item, ui.search)) return false;
      if (ui.ytLang !== 'all' && (item.channelLang || (inferRegion(item) === 'cn' ? 'zh' : 'global')) !== ui.ytLang) return false;
      if (ui.ytCreator !== 'all' && item.sourceName !== ui.ytCreator) return false;
      return true;
    });

    const container = document.getElementById('youtubeList');
    if (videos.length === 0) {
      const ch = channels.find((c) => c.name === ui.ytCreator);
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">🎬</div>
          <div class="empty-title">暂无匹配的视频更新</div>
          <p class="muted">${ch ? '此频道暂无可读摘要，云端抓取以仓库订阅列表为准。' : '试试切换「全部博主」。'}</p>
          ${ch ? `<a class="mini-btn yt" style="margin-top:8px;" href="${esc(safeUrl(ch.url))}" target="_blank" rel="noopener noreferrer">直达 ${esc(ch.name)} 频道 ↗</a>` : ''}
        </div>
      `;
      return;
    }

    container.innerHTML = videos.map((item) => renderCompactRow(item)).join('');
  }

  function renderBookmarksTab() {
    const container = document.getElementById('bookmarksList');
    const saved = getBookmarkedItems().filter(({ item, meta }) => {
      if (!matchesSearch(item, ui.search)) return false;
      if (ui.bookmarkTag !== 'all' && !(meta.tags || []).includes(ui.bookmarkTag)) return false;
      return true;
    });

    if (saved.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">⭐</div>
          <div class="empty-title">收藏夹还是空的</div>
          <p class="muted">在资讯、工具或油管列表右侧点一下「☆」，就会永久收藏到这里并可写笔记。</p>
        </div>
      `;
      return;
    }

    container.innerHTML = saved
      .map(({ item, meta }) => {
        const region = inferRegion(item);
        return `
          <div class="bm-card">
            <div class="bm-top" data-open-id="${esc(item.id)}">
              <div class="row-main">
                <div class="row-title">${esc(item.title)}</div>
                <div class="row-sub">
                  <span class="region-tag ${region}">${region === 'cn' ? '🇨🇳 国内' : '🌍 海外'}</span>
                  <span>${CAT_LABELS[item.category] || '资讯'}</span>
                  <span>·</span>
                  <span>${esc(item.sourceName)}</span>
                  <span>·</span>
                  <span>${formatRelativeTime(item.publishedAt)}</span>
                </div>
              </div>
              <div class="row-right">
                <span class="sentiment-pill ${esc(item.sentimentLevel || 'neutral')}">${esc(item.sentiment || '收藏')}</span>
                <button class="star-btn active" data-bookmark-id="${esc(item.id)}" title="取消收藏">★</button>
              </div>
            </div>
            <div class="note-box">
              <div class="note-tags">
                ${BOOKMARK_TAGS.map((t) => {
                  const active = (meta.tags || []).includes(t);
                  return `<button class="note-tag-btn ${active ? 'active' : ''}" data-toggle-btag="${esc(t)}" data-id="${esc(item.id)}">${esc(t)}</button>`;
                }).join('')}
              </div>
              <textarea class="note-input" data-note-id="${esc(item.id)}" placeholder="写点个人备忘（例如：周末试玩、发给团队参考）...">${esc(meta.note || '')}</textarea>
            </div>
          </div>
        `;
      })
      .join('');
  }

    let period='day', preference=localStorage.getItem('pulsePreference')||'all';
  const basisLabel=i=>i.basis==='captions'?'基于字幕片段':i.basis==='description'?'仅据视频简介':'旧版摘要 · 未核实字幕';
  function uniqueEvents(list){const seen=new Set();return list.filter(i=>{const key=eventId(i);if(seen.has(key))return false;seen.add(key);return true})}
  const eventId=i=>String(i.eventKey||i.title).toLowerCase().replace(/[\s，。！：、,!:“”]/g,'');
  function renderDigest(){
    const all=getAllItems(), now=Date.now();
    const options={day:'近24小时',week:'七天回顾',missed:'上次查看后',archive:'重点存档'};
    const list=all.filter(i=>(i.verifiedChinese||i.keyPoints?.length||i.basis||period!=='day'||ui.search)&&matchesSearch(i,ui.search)&&(period==='archive'?i.isHighlight:period==='missed'?isNewSinceLastVisit(i)&&!isRead(i):now-Date.parse(i.publishedAt)<(period==='week'?7:1)*86400000 && Date.parse(i.publishedAt)<=now));
    const score=i=>Number(i.importance||0)+(itemBucket(i)===preference?2:0)-(isRead(i.id)?1:0)-(i.category==='youtube'&&i.basis!=='captions'?2:0);
    const groups=new Map();
    for(const i of list.sort((a,b)=>score(b)-score(a))){
      const key=eventId(i);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(i);
    }
    const entries=[...groups.values()], shown=entries.slice(0,period==='day'?8:period==='archive'||ui.search?entries.length:15);
    const pending=feedData.meta.pendingCount??((feedData.items||[]).length-all.length);
    const buttons=Object.entries(options).map(([k,v])=>'<button class="pill '+(k===period?'active':'')+'" data-period="'+k+'">'+v+'</button>').join('');
    const prefs=Object.entries({all:'综合推荐',news:'优先资讯',tools:'优先工具',youtube:'优先视频'}).map(([k,v])=>'<option value="'+k+'" '+(preference===k?'selected':'')+'>'+v+'</option>').join('');
    const recap=period==='week'&&shown.length?'<div class="keypoints-card"><strong>一周速读</strong>'+['news','tools','youtube'].map((k,n)=>{
      const items=entries.filter(([i])=>itemBucket(i)===k);
      return items.length?'<p><b>'+['资讯','工具与模型','博主'][n]+' · '+items.length+' 件</b></p><button class="abstract" data-open-id="'+esc(items[0][0].id)+'">'+esc(items[0][0].summary)+'</button>':'';
    }).join('')+'</div>':'';
    const rows=shown.map(([i,...rest])=>'<article class="digestItem">'+renderCompactRow(i,{showCat:true})+'<button class="abstract" data-open-id="'+esc(i.id)+'">'+esc(i.summary)+'</button>'+(rest.length?'<small>另有 '+rest.length+' 条相关报道</small>':'')+'</article>').join('');
    document.getElementById('panel-digest').innerHTML='<div class="digestTop"><h2>'+({day:'今日 AI 速览',week:'过去七天的重点',missed:'错过的动态',archive:'重要事件存档'})[period]+'</h2><select aria-label="推荐偏好" id="preference">'+prefs+'</select></div><div class="pill-scroll">'+buttons+'</div><p class="digestMeta">'+groups.size+' 件动态 · 展示 '+shown.length+' 件'+(shown.length?' · 约 '+Math.max(1,Math.ceil(shown.reduce((n,[i])=>n+i.title.length+i.summary.length,0)/320))+' 分钟':'')+(pending?' · '+pending+' 条待处理':'')+'</p>'+recap+(rows||'<p class="empty-state">这个时段暂无匹配的中文内容。可以切换到七天回顾。</p>');
    document.getElementById('preference').onchange=e=>{preference=e.target.value;localStorage.setItem('pulsePreference',preference);renderDigest()};
  }
  document.getElementById('panel-digest').addEventListener('click',e=>{
    if(e.target.dataset.period){period=e.target.dataset.period;renderDigest()}
  });
  function contextHtml(i){
    const related=getAllItems().filter(j=>j.id!==i.id&&eventId(j)===eventId(i));
    return (i.impact?'<div class="keypoints-card"><strong>对你有什么用</strong><p>'+esc(i.impact)+'</p></div>':'')+
      (i.chapters||[]).map(c=>'<a class="mini-btn" target="_blank" rel="noopener" href="'+esc(safeUrl(i.url))+'&amp;t='+Number(c.second)+'s">'+Math.floor(c.second/60)+':'+String(c.second%60).padStart(2,'0')+' '+esc(c.label)+'</a>').join('')+
      (related.length?'<h3>同一事件的其他来源</h3>'+related.map(j=>'<button class="abstract" data-open-id="'+esc(j.id)+'">'+esc(j.sourceName)+' · '+esc(j.title)+'</button>').join(''):'');
  }
  function renderAll() {
    renderDigest();
    renderHeaderAndCatchup();
    renderHighlights();
    renderNewsTab();
    renderToolsTab();
    renderYouTubeTab();
    renderBookmarksTab();
  }

  // Full Chinese Article Reader Sheet
  function openDetail(id) {
    const item = getAllItems().find((i) => i.id === id) || userState.bookmarks[id]?.snapshot;
    if (!item) return;
    markRead(id);
    renderAll();

    const bm = isBookmarked(id);
    const region = inferRegion(item);
    const bucket = itemBucket(item);
    const isYt = bucket === 'youtube';
    const isTool = bucket === 'tools';

    document.getElementById('detailMeta').innerHTML = `
      <div class="row-sub">
        <span class="region-tag ${region}">${region === 'cn' ? '🇨🇳 国内' : '🌍 海外'}</span>
        <span>${CAT_LABELS[item.category] || '资讯'}</span>
        <span>·</span>
        <span>${esc(item.sourceName)}</span>
        <span>·</span>
        <span>${formatExactTime(item.publishedAt)}</span>
      </div>
    `;

    // Build rich Chinese paragraphs
    const bodyText = item.articleZh && item.articleZh.trim().length > 0 ? item.articleZh : item.summary || '';
    const paragraphs = bodyText
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean);

    const keyPointsHtml =
      Array.isArray(item.keyPoints) && item.keyPoints.length > 0
        ? `<div class="keypoints-card">
            <div class="keypoints-label">📌 核心要点</div>
            <ul class="keypoints-list">${item.keyPoints.map((kp) => `<li>${esc(kp)}</li>`).join('')}</ul>
          </div>`
        : '';

    const fb = isTool && Object.values(item.feedback||{}).some(a=>a?.length) ? item.feedback : null;
    const feedbackHtml = fb
      ? `<div class="feedback-box">
          ${
            fb.useCases?.length
              ? `<div>
                  <div class="fb-section-label">🎯 大家拿它干嘛（应用场景）</div>
                  <ul class="fb-list">${fb.useCases.map((u) => `<li>${esc(u)}</li>`).join('')}</ul>
                </div>`
              : ''
          }
          ${
            fb.pros?.length || fb.cons?.length
              ? `<div class="fb-split">
                  ${
                    fb.pros?.length
                      ? `<div class="fb-pro">
                          <div class="fb-section-label">👍 真香点 / 好评</div>
                          <ul class="fb-list">${fb.pros.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
                        </div>`
                      : ''
                  }
                  ${
                    fb.cons?.length
                      ? `<div class="fb-con">
                          <div class="fb-section-label">🤔 槽点 / 局限</div>
                          <ul class="fb-list">${fb.cons.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
                        </div>`
                      : ''
                  }
                </div>`
              : ''
          }
        </div>`
      : '';

    document.getElementById('detailBody').innerHTML = `
      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
        <span class="sentiment-pill ${esc(item.sentimentLevel || 'neutral')}">${esc(item.sentiment || '值得关注')}</span>
        ${item.duration ? `<span class="tag-pill">⏱ 时长 ${esc(item.duration)}</span>` : ''}
      </div>
      <h2 class="reader-title">${esc(item.title)}</h2>
      ${item.originalTitle && item.originalTitle !== item.title ? `<div class="reader-orig">原文标题：${esc(item.originalTitle)}</div>` : ''}
      ${keyPointsHtml}
      <div class="article-body">
        <div class="article-section-label">${isYt ? basisLabel(item) : item.verifiedChinese||item.keyPoints?.length ? '中文精读 · 非全文翻译' : '来源摘录 · 未经精读整理'}</div>
        ${paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}
      </div>
      ${contextHtml(item)}
      ${feedbackHtml}
      <div class="reader-tags">
        ${(item.tags || []).map((t) => `<span class="tag-pill">#${esc(t)}</span>`).join('')}
      </div>
    `;

    document.getElementById('detailFoot').innerHTML = `
      <a class="mini-btn ${isYt ? 'yt' : ''}" href="${esc(safeUrl(item.url))}" target="_blank" rel="noopener noreferrer">
        ${isYt ? '▶ 打开 YouTube 观看原视频 ↗' : '查看来源原链接 ↗'}
      </a>
      <button class="mini-btn ${bm ? 'primary' : ''}" id="detailBookmarkBtn">
        ${bm ? '★ 已收藏' : '☆ 收藏这条'}
      </button>
    `;

    document.getElementById('detailBookmarkBtn').onclick = () => {
      toggleBookmark(id);
      openDetail(id);
    };

    document.getElementById('detailModal').classList.remove('hidden');
  }

  function closeDetail() {
    document.getElementById('detailModal').classList.add('hidden');
  }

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
        tags: itemBucket(item) === 'youtube' ? ['稍后看'] : ['重要参考'],
        snapshot: item
      };
      showToast('⭐ 已加入收藏夹');
    }
    window.PulseStorage.saveState(userState);
    renderAll();
  }

  function renderChannelManager() {
    const channels = getActiveChannels();
    document.getElementById('channelManagerList').innerHTML = channels
      .map(
        (ch, idx) => `
        <div class="channel-row">
          <div class="channel-row-info">
            <div class="channel-row-name">
              <span>${esc(ch.name)}</span>
              <span class="region-tag ${ch.lang === 'zh' ? 'cn' : 'global'}">${ch.lang === 'zh' ? '🇨🇳 中文' : '🌍 海外'}</span>
            </div>
            <div class="channel-row-sub">${esc(ch.focus || ch.url || ch.channelId)}</div>
          </div>
          <div class="btn-row">
            <button class="mini-btn" data-toggle-ch="${idx}">${ch.enabled === false ? '已停用' : '已订阅'}</button>
            <button class="mini-btn danger" data-delete-ch="${idx}">删</button>
          </div>
        </div>
      `
      )
      .join('');
  }

  function switchTab(tab) {
    ui.activeTab = tab;
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `panel-${tab}`));
    document.querySelectorAll('.nav-btn, .mnav-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    document.getElementById('catchupStrip').classList.toggle('hidden', tab === 'bookmarks');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function loadData(bustCache = false) {
    const qs = bustCache ? `?t=${Date.now()}` : '';
    const [feedRes, srcRes] = await Promise.all([fetch(`./data/feed.json${qs}`), fetch(`./data/sources.json${qs}`)]);
    if (feedRes.ok) feedData = await feedRes.json();
    if (srcRes.ok) sourcesData = await srcRes.json();
    renderAll();
  }

  const el=id=>document.getElementById(id);
  const vault='pulse.owner.v1', api='https://api.github.com';
  const repoPath='/repos/liuy661/ai-pulse-board/actions/';
  const ownerDialog=el('ownerDialog');
  let auth='', busy=false, lockTimer;
  const enc=new TextEncoder();
  async function localKey(pass,salt){
    const seed=await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},seed,
      {name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }
  async function seal(value,pass){
    const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
    const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},await localKey(pass,salt),enc.encode(value));
    localStorage.setItem(vault,JSON.stringify([[...salt],[...iv],[...new Uint8Array(data)]]));
  }
  async function unlock(pass){
    const [salt,iv,data]=JSON.parse(localStorage.getItem(vault)).map(a=>new Uint8Array(a));
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv},await localKey(pass,salt),data);
    return new TextDecoder().decode(plain);
  }
  function forget(){
    auth='';
    localStorage.removeItem(vault);
    ownerDialog.close();
    showToast('本机授权已移除');
  }
  el('ownerForget').onclick=el('removeOwner').onclick=forget;
  el('ownerCancel').onclick=()=>ownerDialog.close();
  ownerDialog.onclose=()=>el('ownerForm').reset();
  function passwordMode(saved,visible){
    el('passSection').hidden=!visible;
    el('ownerPass').disabled=!visible;
    el('ownerPass').required=visible;
    el('ownerPass').value='';
    el('passLabel').textContent=saved?'输入本机解锁密码':'设置本机密码（至少 8 位），以后在此浏览器只需输入密码。';
    el('rememberOwner').textContent=visible?'取消保存，仅本页使用':'在本机保存授权（可选）';
    el('rememberOwner').setAttribute('aria-expanded',String(visible));
  }
  el('rememberOwner').onclick=()=>{
    passwordMode(false,el('passSection').hidden);
    if(!el('passSection').hidden)el('ownerPass').focus();
  };
  function openOwner(){
    const saved=!!localStorage.getItem(vault);
    el('ownerSetup').hidden=saved;
    el('ownerToken').disabled=saved;
    passwordMode(saved,saved);
    el('ownerForget').hidden=!saved;
    el('ownerStart').textContent=saved?'解锁并刷新':'授权并刷新';
    el('ownerMsg').textContent=saved?'解锁后会检查新资讯，并按需使用 Gemini 额度。':'';
    ownerDialog.showModal();
    el(saved?'ownerPass':'ownerToken').focus();
  }
  async function github(token,path,method='GET'){
    const res=await fetch(api+path,{method,cache:'no-store',redirect:'error',credentials:'omit',
      headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json',
        'Content-Type':'application/json','X-GitHub-Api-Version':'2026-03-10'},
      body:method==='POST'?JSON.stringify({ref:'main'}):undefined,signal:AbortSignal.timeout(20000)});
    if(!res.ok)throw Error('GitHub 请求失败（'+res.status+'），请检查令牌有效期和 Actions 权限。');
    return res.status===204?{}:res.json();
  }
  async function triggerRefresh(){
    if(busy)return;
    if(!auth)return openOwner();
    await runDigest(auth);
  }
  el('ownerForm').onsubmit=async e=>{
    e.preventDefault();
    if(busy)return;
    const pass=el('ownerPass').value;
    let token=el('ownerToken').value.trim();
    const saved=!!localStorage.getItem(vault);
    el('ownerStart').disabled=true;
    try{
      if(saved){
        try{token=await unlock(pass)}catch{throw Error('解锁失败，请检查本机密码。')}
      }
      if(!/^github_pat_[a-zA-Z0-9_]+$/.test(token))throw Error('请粘贴 GitHub 生成的 github_pat_ 开头的令牌。这里不能填密码。');
      const user=await github(token,'/user');
      if(user.login!=='liuy661')throw Error('仅仓库所有者可生成摘要。');
      if(!ownerDialog.open)return;
      if(!saved&&pass)await seal(token,pass);
      if(!ownerDialog.open)return;
      ownerDialog.close();
      auth=token;
      clearTimeout(lockTimer);
      lockTimer=setTimeout(()=>{auth=''},30*60*1000);
      await runDigest(token);
    }catch(err){el('ownerMsg').textContent=err.message}
    finally{el('ownerStart').disabled=false}
  };
  async function runDigest(token){
    if(busy)return;
    busy=true;
    const btn=el('btnRefresh'), status=el('refreshState');
    btn.disabled=true;
    btn.classList.add('spinning');
    status.textContent='正在检查更新…';
    try{
      const path=repoPath+'workflows/update-feed.yml/';
      const recent=await github(token,path+'runs?event=workflow_dispatch&branch=main&per_page=5');
      const active=recent.workflow_runs.find(r=>r.status!=='completed');
      const before=feedData.meta.lastRun;
      let id=active?.id;
      if(!id){
        const result=await github(token,path+'dispatches','POST');
        id=result.workflow_run_id;
      }
      status.textContent='正在整理资讯，完成后会自动显示。请保留此页面。';
      for(let n=0;n<60;n++){
        await new Promise(resolve=>setTimeout(resolve,10000));
        if(id){
          const run=await github(token,repoPath+'runs/'+id);
          if(run.status!=='completed')continue;
          if(run.conclusion!=='success')throw Error('更新未完成，请查看 GitHub Actions 记录。');
        }
        await loadData(true);
        const meta=feedData.meta;
        if(id?String(id)!==meta.lastRun:!meta.lastRun||before===meta.lastRun)continue;
        status.textContent=meta.lastCount?'已更新 '+meta.lastCount+' 条中文摘要。':
          meta.pendingCount?'暂无新摘要，仍有待处理内容。':'已是最新，暂无新摘要。';
        return;
      }
      status.textContent='仍在等待发布，稍后重新打开网页即可查看，无需再次提交。';
    }catch(err){
      auth='';
      status.textContent=err.message+' 可稍后重新打开看板查看结果。';
    }finally{
      busy=false;
      btn.disabled=false;
      btn.classList.remove('spinning');
    }
  }

  function bindEvents() {
    document.querySelectorAll('.nav-btn, .mnav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.getElementById('brandHome').addEventListener('click', () => switchTab('digest'));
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

    // Catch-up
    document.getElementById('btnShowSinceLast').addEventListener('click', () => {
      period='missed'; switchTab('digest'); renderDigest();
      showToast('✨ 已筛选上次查看后的新增资讯');
    });

    document.getElementById('btnMarkAllRead').addEventListener('click', () => {
      userState.readIds = Array.from(new Set([...userState.readIds, ...getAllItems().map((i) => i.id)]));
      userState.lastVisitCheckpoint = new Date().toISOString();
      userState.isFirstVisitSimulated = false;
      window.PulseStorage.saveState(userState);
      renderAll();
      showToast('✅ 已全部标为已读');
    });

    // Filter bars
    document.getElementById('newsRegionRow').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      ui.newsRegion = btn.dataset.region;
      document.querySelectorAll('#newsRegionRow .pill').forEach((p) => p.classList.toggle('active', p === btn));
      renderNewsTab();
    });

    document.getElementById('timeFilterRow').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      ui.timeWindow = btn.dataset.window;
      document.querySelectorAll('#timeFilterRow .pill').forEach((p) => p.classList.toggle('active', p === btn));
      renderNewsTab();
    });

    document.getElementById('toggleUnreadOnly').addEventListener('change', (e) => {
      ui.unreadOnly = e.target.checked;
      renderNewsTab();
    });

    document.getElementById('toolTypeRow').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      ui.toolType = btn.dataset.ttype;
      document.querySelectorAll('#toolTypeRow .pill').forEach((p) => p.classList.toggle('active', p === btn));
      renderToolsTab();
    });

    document.getElementById('toolRegionRow').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      ui.toolRegion = btn.dataset.tregion;
      document.querySelectorAll('#toolRegionRow .pill').forEach((p) => p.classList.toggle('active', p === btn));
      renderToolsTab();
    });

    document.getElementById('sentimentFilterRow').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      ui.sentiment = btn.dataset.sentiment;
      document.querySelectorAll('#sentimentFilterRow .pill').forEach((p) => p.classList.toggle('active', p === btn));
      renderToolsTab();
    });

    document.getElementById('ytLangFilterRow').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      ui.ytLang = btn.dataset.lang;
      ui.ytCreator = 'all';
      document.querySelectorAll('#ytLangFilterRow .pill').forEach((p) => p.classList.toggle('active', p === btn));
      renderYouTubeTab();
    });

    document.getElementById('ytCreatorChips').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      ui.ytCreator = btn.dataset.ytCreator;
      renderYouTubeTab();
    });

    document.getElementById('bookmarkTagFilterRow').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      ui.bookmarkTag = btn.dataset.btag;
      document.querySelectorAll('#bookmarkTagFilterRow .pill').forEach((p) => p.classList.toggle('active', p === btn));
      renderBookmarksTab();
    });

    // Global delegated clicks
    document.body.addEventListener('click', (e) => {
      const bmBtn = e.target.closest('[data-bookmark-id]');
      if (bmBtn) {
        e.stopPropagation();
        toggleBookmark(bmBtn.dataset.bookmarkId);
        return;
      }
      const btagBtn = e.target.closest('[data-toggle-btag]');
      if (btagBtn) {
        const entry = userState.bookmarks[btagBtn.dataset.id];
        if (entry) {
          const set = new Set(entry.tags || []);
          const tag = btagBtn.dataset.toggleBtag;
          set.has(tag) ? set.delete(tag) : set.add(tag);
          entry.tags = Array.from(set);
          window.PulseStorage.saveState(userState);
          renderBookmarksTab();
        }
        return;
      }
      const openEl = e.target.closest('[data-open-id]');
      if (openEl) openDetail(openEl.dataset.openId);
    });

    document.body.addEventListener('input', (e) => {
      const noteEl = e.target.closest('[data-note-id]');
      if (noteEl && userState.bookmarks[noteEl.dataset.noteId]) {
        userState.bookmarks[noteEl.dataset.noteId].note = noteEl.value;
        window.PulseStorage.saveState(userState);
      }
    });

    // Detail Modal
    document.getElementById('detailClose').addEventListener('click', closeDetail);
    document.getElementById('detailModal').addEventListener('click', (e) => {
      if (e.target.id === 'detailModal') closeDetail();
    });

    // Channel Manager
    document.getElementById('btnManageChannels').addEventListener('click', () => {
      renderChannelManager();
      document.getElementById('channelsModal').classList.remove('hidden');
    });
    const closeCh = () => document.getElementById('channelsModal').classList.add('hidden');
    document.getElementById('channelsClose').addEventListener('click', closeCh);
    document.getElementById('channelsDone').addEventListener('click', closeCh);
    document.getElementById('channelsModal').addEventListener('click', (e) => {
      if (e.target.id === 'channelsModal') closeCh();
    });

    document.getElementById('addChannelForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('chName').value.trim();
      const lang = document.getElementById('chLang').value;
      const raw = document.getElementById('chUrlOrId').value.trim();
      const focus = document.getElementById('chFocus').value.trim();
      if (!name || !raw) return;
      let channelId = '';
      let url = raw;
      if (/^UC[a-zA-Z0-9_-]{22}$/.test(raw)) {
        channelId = raw;
        url = `https://www.youtube.com/channel/${channelId}`;
      } else if (raw.startsWith('@')) {
        url = `https://www.youtube.com/${raw}`;
      } else if (!/^https?:\/\//i.test(raw)) {
        url = `https://www.youtube.com/@${raw}`;
      }
      const list = [...getActiveChannels()];
      list.unshift({ id: `yt-custom-${Date.now()}`, name, channelId, url, lang, focus: focus || '自定义 AI 博主', enabled: true });
      userState.customChannels = list;
      window.PulseStorage.saveState(userState);
      e.target.reset();
      renderChannelManager();
      renderYouTubeTab();
      showToast(`✅ 已添加「${name}」`);
    });

    document.getElementById('channelManagerList').addEventListener('click', (e) => {
      const t = e.target.closest('[data-toggle-ch]');
      const d = e.target.closest('[data-delete-ch]');
      const list = [...getActiveChannels()];
      if (t) {
        const i = Number(t.dataset.toggleCh);
        list[i] = { ...list[i], enabled: list[i].enabled === false };
      } else if (d) {
        list.splice(Number(d.dataset.deleteCh), 1);
      } else return;
      userState.customChannels = list;
      window.PulseStorage.saveState(userState);
      renderChannelManager();
      renderYouTubeTab();
    });

    document.getElementById('btnDownloadSources').addEventListener('click', () => {
      const updated = { ...sourcesData, youtubeChannels: getActiveChannels(), updatedAt: new Date().toISOString() };
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(updated, null, 2)], { type: 'application/json' }));
      a.download = 'sources.json';
      a.click();
      showToast('📥 已导出 sources.json');
    });

    // Settings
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

    document.getElementById('btnSyncPush').addEventListener('click', async () => {
      const token = document.getElementById('syncToken').value.trim();
      const gistId = document.getElementById('syncGistId').value.trim();
      const status = document.getElementById('syncStatus');
      status.textContent = '上传中...';
      try {
        const id = await window.PulseStorage.pushToGist(userState, token, gistId);
        document.getElementById('syncGistId').value = id;
        window.PulseStorage.saveSyncConfig({ token, gistId: id });
        status.textContent = `✅ 已上传！Gist ID: ${id}`;
      } catch (err) {
        status.textContent = `❌ ${err.message}`;
      }
    });

    document.getElementById('btnSyncPull').addEventListener('click', async () => {
      const token = document.getElementById('syncToken').value.trim();
      const gistId = document.getElementById('syncGistId').value.trim();
      const status = document.getElementById('syncStatus');
      status.textContent = '拉取中...';
      try {
        const remote = await window.PulseStorage.pullFromGist(token, gistId);
        userState = { ...userState, ...remote };
        window.PulseStorage.saveState(userState);
        window.PulseStorage.saveSyncConfig({ token, gistId });
        applyTheme();
        renderAll();
        status.textContent = `✅ 已同步 ${Object.keys(userState.bookmarks || {}).length} 条收藏`;
      } catch (err) {
        status.textContent = `❌ ${err.message}`;
      }
    });

    document.getElementById('btnExportBackup').addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(userState, null, 2)], { type: 'application/json' }));
      a.download = `ai-pulse-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
    });

    document.getElementById('inputImportBackup').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        userState = { ...userState, ...JSON.parse(await file.text()) };
        window.PulseStorage.saveState(userState);
        applyTheme();
        renderAll();
        showToast('✅ 已导入收藏记录');
      } catch {
        showToast('❌ 备份文件无效');
      }
      e.target.value = '';
    });

    document.getElementById('btnUpdateCheckpoint').addEventListener('click', () => {
      userState.lastVisitCheckpoint = new Date().toISOString();
      userState.isFirstVisitSimulated = false;
      window.PulseStorage.saveState(userState);
      renderAll();
      showToast('🕒 已更新上次访问点');
    });

    document.getElementById('btnSimulate3DaysAgo').addEventListener('click', () => {
      userState.lastVisitCheckpoint = new Date(Date.now() - 3 * 86400e3).toISOString();
      userState.isFirstVisitSimulated = true;
      window.PulseStorage.saveState(userState);
      renderAll();
      closeSettings();
      showToast('🕒 已模拟 3 天前看过');
    });

    document.getElementById('btnClearRead').addEventListener('click', () => {
      userState.readIds = [];
      window.PulseStorage.saveState(userState);
      renderAll();
      showToast('已清空已读');
    });
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  applyTheme();
  bindEvents();
  loadData().catch((err) => {
    console.error(err);
    document.getElementById('lastUpdatedLabel').textContent = '加载失败，请刷新重试';
  });
})();
