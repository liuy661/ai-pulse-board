#!/usr/bin/env node
/**
 * AI Pulse Board — Automated Data Fetcher & AI Summarizer (Node.js 20+, zero npm dependencies!)
 *
 * Runs on GitHub Actions every 6 hours (or locally with Node 20+).
 * - Fetches RSS/Atom feeds (OpenAI, Google AI, Hugging Face, Simon Willison, The Verge, TechCrunch, Product Hunt)
 * - Fetches Hacker News (Algolia API) & Reddit (r/LocalLLaMA, r/artificial, r/ClaudeAI, r/OpenAI)
 * - Fetches GitHub Trending AI repositories (GitHub Search API)
 * - Fetches YouTube AI Creators via official YouTube Atom RSS (auto-resolves @handles to UC channel IDs!)
 * - Summarizes & extracts structured Chinese feedback (应用场景 / 真香点 / 槽点 / 重要性评分) using Gemini / OpenAI / DeepSeek if an API key is set, with a clean heuristic fallback otherwise.
 * - Incrementally merges into data/feed.json and retains 30 days of history so no big events are missed!
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SOURCES_PATH = path.join(ROOT, 'data', 'sources.json');
const FEED_PATH = path.join(ROOT, 'data', 'feed.json');

const USER_AGENT = 'AI-Pulse-Board/1.0 (+https://github.com/)';

function stripHtml(html = '') {
  return html
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function makeId(prefix, key) {
  const hash = crypto.createHash('sha1').update(String(key)).digest('hex').slice(0, 10);
  return `${prefix}-${hash}`;
}

async function fetchText(url, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/xml, application/atom+xml, application/rss+xml, application/json, text/html, */*' }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url, timeoutMs = 15000) {
  const text = await fetchText(url, timeoutMs);
  return JSON.parse(text);
}

function parseXmlItems(xml, maxItems = 8) {
  const items = [];
  const isAtom = /<entry[\s>]/i.test(xml);
  const blockRegex = isAtom ? /<entry[\s>][\s\S]*?<\/entry>/gi : /<item[\s>][\s\S]*?<\/item>/gi;
  const blocks = xml.match(blockRegex) || [];

  for (const block of blocks.slice(0, maxItems)) {
    const getTag = (tag) => {
      const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
      return m ? stripHtml(m[1]) : '';
    };
    const title = getTag('title');
    let link = getTag('link');
    if (!link) {
      const hrefMatch = block.match(/<link[^>]+href=["']([^"']+)["']/i);
      if (hrefMatch) link = hrefMatch[1];
    }
    const published =
      getTag('published') ||
      getTag('pubDate') ||
      getTag('updated') ||
      getTag('dc:date') ||
      new Date().toISOString();
    const summary = getTag('media:description') || getTag('description') || getTag('summary') || getTag('content');
    const videoId = getTag('yt:videoId');
    const thumbMatch = block.match(/<media:thumbnail[^>]+url=["']([^"']+)["']/i);

    if (title && link) {
      items.push({
        title,
        link: link.trim(),
        publishedAt: isNaN(Date.parse(published)) ? new Date().toISOString() : new Date(published).toISOString(),
        summary: summary.slice(0, 800),
        videoId: videoId || '',
        thumbnail: thumbMatch ? thumbMatch[1] : videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : ''
      });
    }
  }
  return items;
}

async function resolveYoutubeChannelId(channel) {
  if (channel.channelId) return channel.channelId;
  if (!channel.url) return '';
  try {
    const html = await fetchText(channel.url, 12000);
    const match = html.match(/"channelId":"(UC[a-zA-Z0-9_-]{22})"/) || html.match(/channel_id=(UC[a-zA-Z0-9_-]{22})/);
    return match ? match[1] : '';
  } catch {
    return '';
  }
}

async function collectRss(sources) {
  const results = [];
  for (const feed of sources.rssFeeds || []) {
    if (!feed.enabled) continue;
    try {
      const xml = await fetchText(feed.url);
      const entries = parseXmlItems(xml, 5);
      for (const e of entries) {
        results.push({
          id: makeId(feed.id, e.link),
          rawTitle: e.title,
          rawSummary: e.summary,
          category: feed.category || 'industry',
          sourceName: feed.name,
          sourceType: feed.category === 'new-model' ? 'official' : 'community',
          url: e.link,
          publishedAt: e.publishedAt,
          heatScore: 76,
          tags: [feed.name]
        });
      }
      console.log(`[RSS] ${feed.name}: ${entries.length} items`);
    } catch (err) {
      console.warn(`[RSS] Failed ${feed.name}: ${err.message}`);
    }
  }
  return results;
}

async function collectHackerNews(cfg) {
  if (!cfg?.enabled) return [];
  const results = [];
  const sinceEpoch = Math.floor((Date.now() - 7 * 86400 * 1000) / 1000);
  const seen = new Set();

  for (const q of (cfg.queries || ['AI']).slice(0, 4)) {
    try {
      const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(q)}&tags=story&numericFilters=created_at_i>${sinceEpoch},points>${cfg.minPoints || 80}&hitsPerPage=5`;
      const data = await fetchJson(url);
      for (const hit of data.hits || []) {
        const storyUrl = hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`;
        if (seen.has(hit.objectID)) continue;
        seen.add(hit.objectID);
        results.push({
          id: makeId('hn', hit.objectID),
          rawTitle: hit.title,
          rawSummary: `Hacker News 热议帖（${hit.points} 赞，${hit.num_comments} 条评论）。原帖讨论地址：https://news.ycombinator.com/item?id=${hit.objectID}`,
          category: 'community',
          sourceName: 'Hacker News',
          sourceType: 'community',
          url: `https://news.ycombinator.com/item?id=${hit.objectID}`,
          externalUrl: storyUrl,
          publishedAt: hit.created_at || new Date().toISOString(),
          heatScore: Math.min(99, 68 + Math.round((hit.points || 0) / 15)),
          tags: ['Hacker News', '社区热议']
        });
      }
    } catch (err) {
      console.warn(`[HN] Query "${q}" failed: ${err.message}`);
    }
  }
  console.log(`[HN] Collected ${results.length} stories`);
  return results;
}

async function collectReddit(cfg) {
  if (!cfg?.enabled) return [];
  const results = [];
  for (const sub of cfg.subreddits || []) {
    try {
      const url = `https://www.reddit.com/r/${sub}/top.json?t=week&limit=6`;
      const data = await fetchJson(url);
      for (const child of data?.data?.children || []) {
        const p = child.data;
        if (!p || p.stickied || (p.score || 0) < (cfg.minScore || 100)) continue;
        results.push({
          id: makeId(`reddit-${sub}`, p.id),
          rawTitle: p.title,
          rawSummary: (p.selftext || '').slice(0, 600) || `Reddit r/${sub} 热帖（${p.score} 赞，${p.num_comments} 条评论）`,
          category: 'community',
          sourceName: `Reddit r/${sub}`,
          sourceType: 'community',
          url: `https://www.reddit.com${p.permalink}`,
          publishedAt: new Date((p.created_utc || Date.now() / 1000) * 1000).toISOString(),
          heatScore: Math.min(98, 70 + Math.round((p.score || 0) / 30)),
          tags: [`r/${sub}`, '社区口碑']
        });
      }
      console.log(`[Reddit] r/${sub}: ok`);
    } catch (err) {
      console.warn(`[Reddit] r/${sub} failed: ${err.message}`);
    }
  }
  return results;
}

async function collectGitHub(cfg) {
  if (!cfg?.enabled) return [];
  const results = [];
  const sinceDate = new Date(Date.now() - 14 * 86400 * 1000).toISOString().slice(0, 10);
  try {
    const q = encodeURIComponent(`(ai agent OR llm OR mcp) pushed:>=${sinceDate} stars:>=${cfg.minStars || 200}`);
    const url = `https://api.github.com/search/repositories?q=${q}&sort=stars&order=desc&per_page=6`;
    const data = await fetchJson(url);
    for (const repo of data.items || []) {
      results.push({
        id: makeId('gh', repo.full_name),
        rawTitle: `${repo.full_name} (⭐ ${repo.stargazers_count.toLocaleString()})`,
        rawSummary: repo.description || 'GitHub 近期热门 AI 开源项目',
        category: 'new-tool',
        sourceName: 'GitHub Trending',
        sourceType: 'community',
        url: repo.html_url,
        publishedAt: repo.pushed_at || repo.created_at || new Date().toISOString(),
        heatScore: Math.min(95, 74 + Math.round(Math.log10(Math.max(10, repo.stargazers_count)) * 4)),
        tags: ['GitHub开源', ...(repo.topics || []).slice(0, 2)]
      });
    }
    console.log(`[GitHub] Collected ${results.length} repos`);
  } catch (err) {
    console.warn(`[GitHub] Failed: ${err.message}`);
  }
  return results;
}

async function collectYouTube(channels) {
  const results = [];
  for (const ch of channels || []) {
    if (!ch.enabled) continue;
    try {
      const channelId = await resolveYoutubeChannelId(ch);
      if (!channelId) {
        console.warn(`[YouTube] Skipping ${ch.name}: could not resolve channelId`);
        continue;
      }
      const rssUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
      const xml = await fetchText(rssUrl);
      const entries = parseXmlItems(xml, 3);
      for (const e of entries) {
        results.push({
          id: makeId('yt', e.videoId || e.link),
          rawTitle: e.title,
          rawSummary: e.summary || `${ch.name} 最新发布视频`,
          category: 'youtube',
          sourceName: ch.name,
          sourceType: 'youtube',
          channelId,
          channelLang: ch.lang || 'global',
          thumbnail: e.thumbnail,
          url: e.link,
          publishedAt: e.publishedAt,
          heatScore: 84,
          tags: ['YouTube', ch.lang === 'zh' ? '中文博主' : '海外博主', ch.name]
        });
      }
      console.log(`[YouTube] ${ch.name}: ${entries.length} videos`);
    } catch (err) {
      console.warn(`[YouTube] Failed ${ch.name}: ${err.message}`);
    }
  }
  return results;
}

function heuristicFormat(item) {
  const titleLower = `${item.rawTitle} ${item.rawSummary}`.toLowerCase();
  let category = item.category;
  if (category !== 'youtube') {
    if (/(release|launch|introducing|gpt-|claude|gemini|deepseek|qwen|llama|model)/i.test(titleLower)) {
      category = 'new-model';
    } else if (/(tool|app|agent|ide|open.?source|github|workflow|cli)/i.test(titleLower)) {
      category = 'new-tool';
    }
  }
  const importance = Math.min(10, Math.max(5, Math.round((item.heatScore || 75) / 10)));
  return {
    id: item.id,
    title: item.rawTitle,
    originalTitle: item.rawTitle,
    summary: item.rawSummary.slice(0, 220) || '点击下方链接查看原帖或视频完整内容。',
    category,
    sourceName: item.sourceName,
    sourceType: item.sourceType,
    channelId: item.channelId || '',
    channelLang: item.channelLang || '',
    thumbnail: item.thumbnail || '',
    url: item.url,
    publishedAt: item.publishedAt,
    importance,
    isHighlight: importance >= 9 && category !== 'youtube',
    sentiment: '值得关注',
    sentimentLevel: 'neutral',
    heatScore: item.heatScore || 78,
    tags: Array.from(new Set(item.tags || [])).slice(0, 4),
    feedback: {
      useCases: [
        category === 'youtube'
          ? `点击直达 YouTube 观看 ${item.sourceName} 的最新完整演示与解读`
          : '配置大模型 API Key 后，此处将自动提炼全网实战应用场景'
      ],
      pros: [
        `来源：${item.sourceName}，热度评分 ${item.heatScore || 78}`
      ],
      cons: [
        '当前为免 API 自动抓取模式；配置 Gemini / OpenAI / DeepSeek Key 可开启深度中文口碑总结'
      ]
    }
  };
}

async function callLLM(itemsBatch) {
  const geminiKey = process.env.GEMINI_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY || process.env.DEEPSEEK_API_KEY;
  const openaiBase = process.env.OPENAI_BASE_URL || (process.env.DEEPSEEK_API_KEY && !process.env.OPENAI_API_KEY ? 'https://api.deepseek.com/v1' : 'https://api.openai.com/v1');
  const openaiModel = process.env.AI_MODEL || (process.env.DEEPSEEK_API_KEY && !process.env.OPENAI_API_KEY ? 'deepseek-chat' : 'gpt-4o-mini');

  if (!geminiKey && !openaiKey) return null;

  const prompt = `你是专业AI资讯与产品口碑编辑。请将下面这批英文/中文原始AI动态整理为严格JSON数组（不要markdown围栏），每个元素保留原 id，并输出：
- title: 精炼中文标题（35字以内，突出发布内容或核心看点）
- summary: 80字以内中文核心摘要
- category: 只能是 "new-model" | "new-tool" | "community" | "youtube" | "industry" 之一（若原条目 sourceType=="youtube" 必须保持 "youtube"）
- importance: 1到10整数（9-10仅给重磅新模型/爆款工具/全网大事件）
- sentiment: 只能是 "强烈推荐" | "好评偏多" | "褒贬不一" | "值得警惕"
- sentimentLevel: 对应 "positive" | "positive" | "neutral" | "warning"
- tags: 3-4个简短中文标签数组
- feedback: { useCases: [2-3条具体应用场景], pros: [1-2条真实好评/优势], cons: [1-2条吐槽/局限/注意点] }

输入数据：
${JSON.stringify(itemsBatch.map(({ id, rawTitle, rawSummary, sourceName, sourceType, category }) => ({ id, rawTitle, rawSummary: rawSummary.slice(0, 420), sourceName, sourceType, category })))}`;

  let rawText = '';
  if (geminiKey) {
    const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.3 }
      })
    });
    if (!res.ok) throw new Error(`Gemini API ${res.status}`);
    const data = await res.json();
    rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  } else {
    const res = await fetch(`${openaiBase.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${openaiKey}` },
      body: JSON.stringify({
        model: openaiModel,
        temperature: 0.3,
        messages: [
          { role: 'system', content: '你只输出合法的 JSON 数组。' },
          { role: 'user', content: prompt }
        ]
      })
    });
    if (!res.ok) throw new Error(`OpenAI-compatible API ${res.status}`);
    const data = await res.json();
    rawText = data?.choices?.[0]?.message?.content || '';
  }

  const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  return JSON.parse(cleaned);
}

async function main() {
  const sources = JSON.parse(await fs.readFile(SOURCES_PATH, 'utf8'));
  let existing = { meta: {}, items: [] };
  try {
    existing = JSON.parse(await fs.readFile(FEED_PATH, 'utf8'));
  } catch {
    // First run
  }

  const existingById = new Map((existing.items || []).map((i) => [i.id, i]));
  const existingByUrl = new Map((existing.items || []).map((i) => [i.url, i]));

  const collected = [
    ...(await collectRss(sources)),
    ...(await collectHackerNews(sources.communitySources?.hackerNews)),
    ...(await collectReddit(sources.communitySources?.reddit)),
    ...(await collectGitHub(sources.communitySources?.githubTrending)),
    ...(await collectYouTube(sources.youtubeChannels))
  ];

  // Only summarize brand-new items so we save tokens & keep existing curated items intact
  const brandNew = collected.filter((c) => !existingById.has(c.id) && !existingByUrl.has(c.url));
  console.log(`Collected ${collected.length} total, ${brandNew.length} brand-new items.`);

  const aiEnabled = Boolean(process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY || process.env.DEEPSEEK_API_KEY);
  const formattedNew = [];

  if (aiEnabled && brandNew.length > 0) {
    const batchSize = 10;
    for (let i = 0; i < brandNew.length; i += batchSize) {
      const batch = brandNew.slice(i, i + batchSize);
      try {
        const aiResult = await callLLM(batch);
        const aiMap = new Map((aiResult || []).map((r) => [r.id, r]));
        for (const raw of batch) {
          const base = heuristicFormat(raw);
          const ai = aiMap.get(raw.id);
          if (ai) {
            formattedNew.push({
              ...base,
              title: ai.title || base.title,
              summary: ai.summary || base.summary,
              category: raw.sourceType === 'youtube' ? 'youtube' : (ai.category || base.category),
              importance: Number(ai.importance) || base.importance,
              isHighlight: (Number(ai.importance) || base.importance) >= 9 && raw.sourceType !== 'youtube',
              sentiment: ai.sentiment || base.sentiment,
              sentimentLevel: ai.sentimentLevel || base.sentimentLevel,
              tags: Array.isArray(ai.tags) && ai.tags.length ? ai.tags : base.tags,
              feedback: ai.feedback || base.feedback
            });
          } else {
            formattedNew.push(base);
          }
        }
      } catch (err) {
        console.warn(`[AI] Batch summarization failed, using fallback: ${err.message}`);
        batch.forEach((raw) => formattedNew.push(heuristicFormat(raw)));
      }
    }
  } else {
    brandNew.forEach((raw) => formattedNew.push(heuristicFormat(raw)));
  }

  // Merge + retain up to retentionDays (default 30 days)
  const retentionMs = (sources.retentionDays || 30) * 86400 * 1000;
  const cutoff = Date.now() - retentionMs;

  const mergedMap = new Map();
  for (const item of [...formattedNew, ...(existing.items || [])]) {
    if (!mergedMap.has(item.id)) {
      const ts = Date.parse(item.publishedAt || '');
      if (isNaN(ts) || ts >= cutoff || item.isHighlight) {
        mergedMap.set(item.id, item);
      }
    }
  }

  const finalItems = Array.from(mergedMap.values())
    .sort((a, b) => Date.parse(b.publishedAt || 0) - Date.parse(a.publishedAt || 0))
    .slice(0, 150);

  const output = {
    meta: {
      lastUpdated: new Date().toISOString(),
      aiSummarized: aiEnabled,
      pipelineVersion: '1.0.0',
      sourcesCount: (sources.rssFeeds?.length || 0) + (sources.youtubeChannels?.length || 0) + 3
    },
    items: finalItems
  };

  await fs.writeFile(FEED_PATH, JSON.stringify(output, null, 2), 'utf8');
  console.log(`Saved ${finalItems.length} items to data/feed.json (AI enabled: ${aiEnabled}).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
