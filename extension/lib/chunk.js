(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  var FETCH_GAP_MS = 1000;
  var CRAWL_UA = 'AfrihelpKnowledge/1.0 (personal Afrihost support copilot; public Help Centre pages)';

  var TOPIC_PRODUCT = {
    'fibre-broadband': 'Fibre',
    'fixed-wireless-internet': 'LTE',
    'afrihost-mobile': 'AirMobile',
    voip: 'VoIP',
    'domains-and-hosting': 'Hosting',
    'adsl-and-vdsl': 'DSL',
    email: 'Email',
    accounts: 'Billing',
    clientzone: 'ClientZone',
    'clientzone-app': 'ClientZone',
    hardware: 'Hardware',
    'home-network': 'Home network',
    security: 'Security',
    'other-products': 'Other',
    'network-management': 'Network'
  };

  function decode(value) {
    return String(value || '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&#x([0-9a-f]+);/gi, function (_, hex) {
        return String.fromCharCode(parseInt(hex, 16));
      })
      .replace(/&#(\d+);/g, function (_, num) {
        return String.fromCharCode(Number(num));
      });
  }

  function innerText(html) {
    return decode(String(html || ''))
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function wordCount(value) {
    var words = String(value || '').trim().split(/\s+/);
    return words[0] ? words.length : 0;
  }

  function gapWait(since, now, min) {
    var gap = min || FETCH_GAP_MS;
    if (!since) return 0;
    var elapsed = now - since;
    return elapsed >= gap ? 0 : gap - elapsed;
  }

  function elementAt(html, index) {
    var match = /^<(\/?)([a-z0-9]+)\b([^>]*)>/i.exec(html.slice(index));
    if (!match) return null;
    return {
      close: match[1] === '/',
      name: match[2].toLowerCase(),
      attrs: match[3] || '',
      raw: match[0],
      length: match[0].length
    };
  }

  function takeElement(html, start, name) {
    var open = elementAt(html, start);
    var cursor = start + open.length;
    if (/\/>$/.test(open.raw)) return { html: '', end: cursor };
    var depth = 1;
    var re = new RegExp('<(/?)' + name + '\\b[^>]*>', 'gi');
    re.lastIndex = cursor;
    var match;
    while ((match = re.exec(html))) {
      depth += match[1] ? -1 : 1;
      if (depth === 0) {
        return { html: html.slice(cursor, match.index), end: match.index + match[0].length };
      }
    }
    return { html: html.slice(cursor), end: html.length };
  }

  function listItems(html) {
    var items = [];
    var cursor = 0;
    while (cursor < html.length) {
      var open = html.toLowerCase().indexOf('<li', cursor);
      if (open < 0) break;
      var taken = takeElement(html, open, 'li');
      var text = innerText(taken.html);
      if (text) items.push(text);
      cursor = taken.end;
    }
    return items;
  }

  function articleRegion(html) {
    var source = String(html || '');
    var start = source.search(/<h1\b/i);
    if (start < 0) return source;
    var lower = source.toLowerCase();
    var end = lower.indexOf('was this article helpful', start);
    if (end < 0) end = lower.indexOf('help-rating-container', start);
    return source.slice(start, end > start ? end : source.length);
  }

  function cleanArticle(html) {
    return articleRegion(html)
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<svg[\s\S]*?<\/svg>/gi, '')
      .replace(/<figure[\s\S]*?<\/figure>/gi, '');
  }

  function scanBlocks(html) {
    var blocks = [];
    var cursor = 0;
    while (cursor < html.length) {
      var lt = html.indexOf('<', cursor);
      if (lt < 0) break;
      var el = elementAt(html, lt);
      if (!el || el.close) {
        cursor = lt + 1;
        continue;
      }
      var kind = '';
      if (/^h[1-4]$/.test(el.name) || el.name === 'p' || el.name === 'ul' || el.name === 'ol') kind = el.name;
      if (el.name === 'div' && /info-block/.test(el.attrs)) kind = 'note';
      if (el.name === 'div' && (/id=["']video["']/.test(el.attrs) || /video-thumbnail/.test(el.attrs))) kind = 'video';
      if (!kind) {
        cursor = lt + el.length;
        continue;
      }
      var tag = kind === 'note' || kind === 'video' ? 'div' : el.name;
      var taken = takeElement(html, lt, tag);
      if (kind === 'video') blocks.push({ type: 'video' });
      else if (kind === 'ul' || kind === 'ol') blocks.push({ type: 'list', items: listItems(taken.html) });
      else if (kind === 'note') blocks.push({ type: 'note', text: innerText(taken.html) });
      else blocks.push({ type: kind, text: innerText(taken.html) });
      cursor = taken.end;
    }
    return blocks;
  }

  function routerModel(title) {
    var text = String(title || '');
    if (/ws5200/i.test(text)) return 'Huawei WS5200';
    if (/ax3|ws7100/i.test(text)) return 'Huawei AX3 WS7100';
    if (/ex511/i.test(text)) return 'TP-Link EX511';
    if (/d-?\s*link/i.test(text) && /\b825\b/.test(text)) return 'D-Link 825';
    return '';
  }

  function productForTopic(slug, title) {
    var key = String(slug || '').toLowerCase();
    var product = TOPIC_PRODUCT[key] || '';
    if (key === 'domains-and-hosting') {
      var name = String(title || '');
      if (/\bdomains?\b/i.test(name) && !/hosting/i.test(name)) return 'Domains';
      return 'Hosting';
    }
    return product;
  }

  function packParagraphs(paragraphs) {
    var chunks = [];
    var buf = [];
    var count = 0;
    paragraphs.forEach(function (paragraph) {
      var words = wordCount(paragraph);
      if (count >= 150 && count + words > 250) {
        chunks.push(buf.join('\n\n'));
        buf = [paragraph];
        count = words;
      } else {
        buf.push(paragraph);
        count += words;
      }
    });
    if (buf.length) chunks.push(buf.join('\n\n'));
    return chunks;
  }

  function makeChunk(meta, section, text, videoOnly) {
    return {
      title: meta.title,
      url: meta.url || '',
      product: meta.product || '',
      router: meta.router || '',
      section: section || 'Introduction',
      text: videoOnly ? 'steps in video' : text,
      fetchedAt: meta.fetchedAt || '',
      videoOnly: !!videoOnly
    };
  }

  function chunkArticle(html, meta) {
    meta = meta || {};
    var blocks = scanBlocks(cleanArticle(html));
    var title = meta.title || '';
    var sections = [];
    var current = { heading: 'Introduction', blocks: [] };

    function flush() {
      if (current.blocks.length) sections.push(current);
      current = { heading: '', blocks: [] };
    }

    blocks.forEach(function (block) {
      if (/^h[1-4]$/.test(block.type)) {
        if (block.type === 'h1' && !title) {
          title = block.text;
          return;
        }
        flush();
        current.heading = block.text || 'Section';
        return;
      }
      if ((block.type === 'p' || block.type === 'note') && !block.text) return;
      if (block.type === 'list' && (!block.items || !block.items.length)) return;
      current.blocks.push(block);
    });
    flush();

    meta = {
      title: title || meta.title || 'Untitled',
      url: meta.url || '',
      product: meta.product || '',
      router: meta.router || routerModel(title || meta.title || ''),
      fetchedAt: meta.fetchedAt || ''
    };

    var hasSteps = sections.some(function (section) {
      return section.blocks.some(function (block) { return block.type === 'list'; });
    });
    var hasVideo = sections.some(function (section) {
      return section.blocks.some(function (block) { return block.type === 'video'; });
    });
    var proseWords = 0;
    sections.forEach(function (section) {
      section.blocks.forEach(function (block) {
        if (block.text) proseWords += wordCount(block.text);
      });
    });
    if (hasVideo && !hasSteps && proseWords < 80) {
      return [makeChunk(meta, 'Video', '', true)];
    }

    var chunks = [];
    sections.forEach(function (section) {
      var lists = section.blocks.filter(function (block) { return block.type === 'list'; });
      var video = section.blocks.some(function (block) { return block.type === 'video'; });
      if (lists.length) {
        var lines = [];
        var step = 0;
        if (section.heading && section.heading !== 'Introduction') lines.push(section.heading);
        section.blocks.forEach(function (block) {
          if (block.type === 'p' || block.type === 'note') lines.push(block.text);
          if (block.type === 'list') {
            block.items.forEach(function (item) {
              step += 1;
              lines.push(step + '. ' + item);
            });
          }
        });
        if (lines.length) chunks.push(makeChunk(meta, section.heading, lines.join('\n')));
      } else {
        var paragraphs = [];
        section.blocks.forEach(function (block) {
          if (block.text) paragraphs.push(block.text);
        });
        packParagraphs(paragraphs).forEach(function (text) {
          chunks.push(makeChunk(meta, section.heading, text));
        });
      }
      if (video) chunks.push(makeChunk(meta, 'Video', '', true));
    });
    return chunks.filter(function (chunk) { return chunk.text; });
  }

  function normaliseHelpUrl(href) {
    var raw = String(href || '').trim();
    if (!raw || raw.charAt(0) === '#') return '';
    var host = 'help.afrihost.com';
    var path = raw;
    var absolute = /^https?:\/\/([^/]+)([^?#]*)/i.exec(raw);
    if (absolute) {
      if (absolute[1].toLowerCase() !== host) return '';
      path = absolute[2] || '/';
    } else if (raw.charAt(0) !== '/') {
      return '';
    } else {
      path = raw.split(/[?#]/)[0];
    }
    path = path.replace(/\/+$/, '') || '/';
    var entry = /^\/entry\/([a-z0-9-]+)$/i.exec(path);
    if (entry && entry[1].toLowerCase() !== '_payload.json' && entry[1].charAt(0) !== '_') {
      return 'https://help.afrihost.com/entry/' + entry[1].toLowerCase() + '/';
    }
    var topic = /^\/topic\/([a-z0-9-]+)$/i.exec(path);
    if (topic && topic[1].charAt(0) !== '_') {
      return 'https://help.afrihost.com/topic/' + topic[1].toLowerCase() + '/';
    }
    return '';
  }

  function helpLinks(html) {
    var entries = [];
    var topics = [];
    var seenEntry = {};
    var seenTopic = {};
    var re = /href="([^"]+)"/gi;
    var match;
    while ((match = re.exec(String(html || '')))) {
      var url = normaliseHelpUrl(match[1]);
      if (!url) continue;
      if (url.indexOf('/entry/') !== -1 && !seenEntry[url]) {
        seenEntry[url] = 1;
        entries.push(url);
      }
      if (url.indexOf('/topic/') !== -1 && !seenTopic[url]) {
        seenTopic[url] = 1;
        topics.push(url);
      }
    }
    return { entries: entries, topics: topics };
  }

  function backLinkTopic(html) {
    var match = String(html || '').match(/href="\/topic\/([^"#/]+)"[^>]*class="[^"]*back-link|class="[^"]*back-link[^"]*"[^>]*href="\/topic\/([^"#/]+)"/i);
    if (!match) return '';
    return (match[1] || match[2] || '').toLowerCase();
  }

  function robotsGroups(robotsText) {
    var groups = [];
    var current = null;
    String(robotsText || '').split(/\r?\n/).forEach(function (line) {
      var clean = line.replace(/#.*$/, '').trim();
      if (!clean) return;
      var match = clean.match(/^([a-z-]+)\s*:\s*(.*)$/i);
      if (!match) return;
      var key = match[1].toLowerCase();
      var value = (match[2] || '').trim();
      if (key === 'user-agent') {
        if (!current || current.rules) {
          current = { agents: [], disallow: [], rules: false };
          groups.push(current);
        }
        current.agents.push(value.toLowerCase());
      } else if (key === 'disallow' && current) {
        current.rules = true;
        if (value) current.disallow.push(value);
      }
    });
    return groups;
  }

  function robotsAllows(urlPath, robotsText) {
    if (!robotsText) return true;
    var path = String(urlPath || '/');
    var groups = robotsGroups(robotsText);
    var best = null;
    var bestLen = -1;
    var ua = CRAWL_UA.toLowerCase();
    groups.forEach(function (group) {
      group.agents.forEach(function (agent) {
        var matched = agent === '*' || (agent && ua.indexOf(agent) === 0);
        if (!matched) return;
        var len = agent === '*' ? 0 : agent.length;
        if (len > bestLen) {
          best = group;
          bestLen = len;
        }
      });
    });
    if (!best) return true;
    return !best.disallow.some(function (rule) {
      return path.indexOf(rule) === 0;
    });
  }

  var TERMS_PRODUCT = {
    general: 'General',
    fibre: 'Fibre',
    wireless: 'LTE',
    voip: 'VoIP',
    'dsl-data': 'DSL',
    'dsl-lines': 'DSL',
    'air-mobile-legacy': 'AirMobile',
    glossary: 'Glossary'
  };

  function stripBannerText(value) {
    return String(value || '')
      .replace(/^\s*(?:notice|alert|banner)\s*:\s*.+$/gim, '')
      .replace(/\b(?:scheduled maintenance|installation delay)\b[^.?!]*[.?!]?/gi, function (match) {
        // Keep legal clause mentions; drop short standalone banner lines.
        return match.length > 120 ? match : '';
      })
      .replace(/\s+/g, ' ')
      .trim();
  }

  function stripPdfLinks(html) {
    return String(html || '')
      .replace(/<a\b[^>]*href=["'][^"']*\.pdf[^"']*["'][^>]*>[\s\S]*?<\/a>/gi, '')
      .replace(/href=["'][^"']*\.pdf[^"']*["']/gi, 'href=""');
  }

  function stripBannerHtml(html) {
    return String(html || '')
      .replace(/<(?:div|section|aside|p)\b[^>]*(?:banner|site-notice|announcement|promo-notice|alert-bar)[^>]*>[\s\S]*?<\/(?:div|section|aside|p)>/gi, ' ');
  }

  function listItemsFromMarkup(html) {
    return listItems(stripPdfLinks(html));
  }

  function parseNuxtData(html) {
    var match = String(html || '').match(/id="__NUXT_DATA__">(\[[\s\S]*?\])<\/script>/);
    if (!match) return null;
    try {
      return JSON.parse(match[1]);
    } catch (error) {
      return null;
    }
  }

  function resolveNuxt(data, idx, depth, seen) {
    if (depth > 80) return null;
    if (!Array.isArray(data) || typeof idx !== 'number' || idx < 0 || idx >= data.length) return idx;
    if (seen[idx]) return null;
    seen[idx] = 1;
    var value = data[idx];
    if (Array.isArray(value)) {
      if (value.length && typeof value[0] === 'string' && /^(?:Reactive|ShallowReactive|ref|Ref)$/.test(value[0])) {
        return resolveNuxt(data, value[1], depth + 1, seen);
      }
      return value.map(function (item) {
        return typeof item === 'number' ? resolveNuxt(data, item, depth + 1, Object.assign({}, seen)) : item;
      });
    }
    if (value && typeof value === 'object') {
      var out = {};
      Object.keys(value).forEach(function (key) {
        var child = value[key];
        out[key] = typeof child === 'number' ? resolveNuxt(data, child, depth + 1, Object.assign({}, seen)) : child;
      });
      return out;
    }
    return value;
  }

  function termsEntryFromHtml(html) {
    var data = parseNuxtData(html);
    if (!data || !data.length) return null;
    var root = resolveNuxt(data, 0, 0, {});
    var bags = [];
    if (root && root.data && typeof root.data === 'object') bags.push(root.data);
    if (root && root.pinia && typeof root.pinia === 'object') bags.push(root.pinia);
    var i;
    for (i = 0; i < bags.length; i++) {
      var bag = bags[i];
      var key;
      for (key in bag) {
        if (!Object.prototype.hasOwnProperty.call(bag, key)) continue;
        if (key.indexOf('term-') !== 0) continue;
        var entryBag = bag[key];
        if (entryBag && entryBag.entry) return entryBag.entry;
      }
    }
    return null;
  }

  function productForTermsSlug(slug) {
    var key = String(slug || '').toLowerCase();
    return TERMS_PRODUCT[key] || 'General';
  }

  function chunkTermsBlocks(blocks, meta) {
    meta = meta || {};
    var chunks = [];
    (blocks || []).forEach(function (block) {
      var clause = Number(block.sortOrder) || (chunks.length + 1);
      var title = String(block.title || 'Clause ' + clause).replace(/\s+/g, ' ').trim();
      var markup = stripBannerHtml(stripPdfLinks(block.markup || ''));
      var items = listItemsFromMarkup(markup);
      if (!items.length) {
        var prose = stripBannerText(innerText(markup));
        if (!prose) return;
        chunks.push(makeChunk(meta, clause + '. ' + title, clause + '. ' + title + '\n' + prose));
        return;
      }
      items.forEach(function (item, index) {
        var text = stripBannerText(item);
        if (!text) return;
        // Skip leftover provider PDF link-only rows.
        if (/^https?:\/\//i.test(text) && /\.pdf\b/i.test(text)) return;
        if (/standard terms and conditions/i.test(text) && text.length < 80) return;
        var number = clause + '.' + (index + 1);
        chunks.push(makeChunk(
          meta,
          number + ' ' + title,
          number + ' ' + title + '\n' + text
        ));
      });
    });
    return chunks;
  }

  function chunkTermsPage(html, meta) {
    meta = meta || {};
    var entry = termsEntryFromHtml(html);
    var slug = meta.slug || (entry && entry.slug) || '';
    var product = meta.product || productForTermsSlug(slug);
    var title = (entry && entry.title) || meta.title || ('Afrihost terms: ' + slug);
    var url = meta.url || '';
    var pageMeta = {
      title: String(title).replace(/\.$/, ''),
      url: url,
      product: product,
      router: '',
      fetchedAt: meta.fetchedAt || ''
    };
    if (entry && Array.isArray(entry.content) && entry.content.length) {
      return chunkTermsBlocks(entry.content, pageMeta);
    }
    // Fallback: treat cleaned page HTML as one article body.
    var cleaned = stripBannerHtml(stripPdfLinks(String(html || '')));
    return chunkArticle(cleaned, pageMeta);
  }

  root.Afrihelp.FETCH_GAP_MS = FETCH_GAP_MS;
  root.Afrihelp.CRAWL_UA = CRAWL_UA;
  root.Afrihelp.gapWait = gapWait;
  root.Afrihelp.routerModel = routerModel;
  root.Afrihelp.productForTopic = productForTopic;
  root.Afrihelp.productForTermsSlug = productForTermsSlug;
  root.Afrihelp.chunkArticle = chunkArticle;
  root.Afrihelp.chunkTermsPage = chunkTermsPage;
  root.Afrihelp.helpLinks = helpLinks;
  root.Afrihelp.backLinkTopic = backLinkTopic;
  root.Afrihelp.robotsAllows = robotsAllows;
  root.Afrihelp.wordCount = wordCount;
  root.Afrihelp.stripPdfLinks = stripPdfLinks;
})(typeof globalThis !== 'undefined' ? globalThis : this);
