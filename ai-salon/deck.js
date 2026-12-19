/* 翻页引擎：← → 空格翻页，N 讲稿，M 目录，F 全屏，V 播放或暂停本页视频 */
(function () {
  "use strict";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var slides = $$(".slide"), cur = -1, stage = $("#stage"), notes = $("#notes"), toc = $("#toc");

  function fit() {
    var k = Math.min(innerWidth / 1600, innerHeight / 900);
    stage.style.transform = "scale(" + k + ") translate(-50%,-50%)";
  }
  addEventListener("resize", fit);
  fit();

  function pad(n) { return (n < 10 ? "0" : "") + n; }

  /* 全文逐字动效：首次翻到某页时按阅读顺序拆字并编排时间（中文单字、英文/数字整词，避开脚本控制和交互元素） */
  var CHAR_DUR = 450, MAX_END = 1950, MAX_LAST_START = MAX_END - CHAR_DUR;
  var SKIP_SEL = ".vid,#scene,.scr,.say,.copy,#race-go,button,input,textarea,select,video,audio,img,svg,canvas,script,style";
  var CONT_SEL = ".rise,.grow>*,.steps>li,.pts>li,.asks>li,.cmp tr,.foot,.chap p,.full>.vid";
  var TOKEN_RE = /\s+|—+|…+|(?:[@_\-]*[A-Za-z0-9]+(?:[.,:+\-–～×\/_°%'’♭]+[A-Za-z0-9]+)*[+%°'’\/_]*)|[\uD800-\uDBFF][\uDC00-\uDFFF]|\S/g;
  var CLOSE_RE = /^[，。、；：？！》」』）】”’·.,;:?!)\]]+$/;
  var OPEN_RE = /^[《「『（【“‘(\[]+$/;

  function tokenize(str) {
    var raw = str.match(TOKEN_RE) || [], out = [], res = [], i, j, t, u;
    for (i = 0; i < raw.length; i++) {
      t = raw[i];
      if (CLOSE_RE.test(t) && out.length && !/^\s+$/.test(out[out.length - 1])) out[out.length - 1] += t;
      else out.push(t);
    }
    for (j = out.length - 1; j >= 0; j--) {
      u = out[j];
      if (OPEN_RE.test(u) && res.length && !/^\s+$/.test(res[res.length - 1])) res[res.length - 1] = u + res[res.length - 1];
      else res.push(u);
    }
    res.reverse();
    return res;
  }

  function getRole(el, slide) {
    if (el.closest(".eyebrow") || el.closest(".cover .top") || (slide.classList.contains("chap") && el.closest(".no"))) return "top";
    if (el.closest("h1,h2")) return "title";
    if (el.closest(".lead")) return "lead";
    if (el.closest(".foot")) return "foot";
    return "body";
  }

  function prepareSlide(s) {
    s._split = true;
    var blocks = [], curBlock = null, markStack = [];

    function flush() {
      if (curBlock && curBlock.spans.length) blocks.push(curBlock);
      curBlock = null;
    }

    function ensureBlock(el) {
      if (!curBlock) {
        curBlock = {
          role: getRole(el, s),
          isChapNo: s.classList.contains("chap") && !!el.closest(".no"),
          spans: [],
          marks: []
        };
      }
      return curBlock;
    }

    function splitTextNode(textNode, parentEl) {
      var val = textNode.nodeValue;
      if (!val || !val.trim()) return;
      var tokens = tokenize(val);
      var blk = ensureBlock(parentEl);
      var pd = getComputedStyle(parentEl).display;
      var wrap = (pd === "flex" || pd === "inline-flex" || pd === "grid" || pd === "inline-grid") ? document.createElement("data") : null;
      if (wrap) wrap.className = "cw";
      var frag = document.createDocumentFragment();
      var target = wrap || frag;
      for (var i = 0; i < tokens.length; i++) {
        var t = tokens[i];
        if (/^\s+$/.test(t)) {
          target.appendChild(document.createTextNode(t));
        } else {
          var sp = document.createElement("data");
          sp.className = "c";
          sp.textContent = t;
          target.appendChild(sp);
          blk.spans.push(sp);
          if (markStack.length) {
            var m = markStack[markStack.length - 1];
            if (!m._first) { m._first = sp; blk.marks.push(m); }
          }
        }
      }
      if (wrap) frag.appendChild(wrap);
      textNode.parentNode.replaceChild(frag, textNode);
    }

    function walk(el) {
      var children = Array.prototype.slice.call(el.childNodes);
      for (var i = 0; i < children.length; i++) {
        var node = children[i];
        if (node.nodeType === 3) {
          splitTextNode(node, el);
        } else if (node.nodeType === 1) {
          if (node.tagName === "BR") continue;
          if (node.matches(SKIP_SEL)) { flush(); continue; }
          var disp = getComputedStyle(node).display;
          if (disp === "none") continue;
          var inline = (disp === "inline" || disp === "contents" || disp === "ruby");
          var isMark = node.tagName === "MARK";
          if (!inline) flush();
          if (isMark) { node._first = null; markStack.push(node); }
          walk(node);
          if (isMark) markStack.pop();
          if (!inline) flush();
        }
      }
    }

    walk(s);
    flush();

    var tops = [], titles = [], leads = [], bodies = [], foots = [];
    blocks.forEach(function (b) {
      var n = b.spans.length, step, cap;
      if (b.role === "title") { step = n <= 3 ? 85 : 30; cap = 540; titles.push(b); }
      else if (b.role === "top") { step = b.isChapNo ? 85 : 18; cap = 220; tops.push(b); }
      else if (b.role === "lead") { step = 22; cap = 340; leads.push(b); }
      else if (b.role === "foot") { step = 18; cap = 360; foots.push(b); }
      else { step = n <= 4 ? 28 : 22; cap = 550; bodies.push(b); }
      b.spread = n > 1 ? Math.min((n - 1) * step, cap) : 0;
    });

    var topEnd = 0, hasChapNo = false;
    if (tops.length) {
      var tc = tops[0].isChapNo ? 40 : 20;
      tops.forEach(function (b, i) {
        if (b.isChapNo) hasChapNo = true;
        if (i > 0) tc += 20;
        b.start = tc;
        tc += b.spread;
      });
      topEnd = tc;
    }

    var titleStart = 60, titleEnd = topEnd;
    if (titles.length) {
      if (tops.length) titleStart = hasChapNo ? Math.min(topEnd + 90, 260) : Math.min(topEnd + 45, 95);
      var hc = titleStart;
      titles.forEach(function (b, i) {
        if (i > 0) hc += 40;
        b.start = hc;
        hc += b.spread;
      });
      titleEnd = hc;
    }

    var headerEnd = titleEnd;
    if (leads.length) {
      var lc = titles.length ? Math.max(Math.min(titleEnd - 40, 440), titleStart + 120) : (tops.length ? topEnd + 40 : 80);
      leads.forEach(function (b, i) {
        if (i > 0) lc += 40;
        b.start = lc;
        lc += b.spread;
      });
      headerEnd = lc;
    }

    var rest = bodies.concat(foots);
    if (rest.length) {
      var afterHeader = (titles.length || leads.length || tops.length)
        ? Math.min(Math.max(headerEnd + 50, titles.length ? titleStart + 180 : 120), 760)
        : 120;
      var avail = Math.max(300, MAX_LAST_START - afterHeader);
      var cursor = 0;
      rest.forEach(function (b, k) {
        if (k > 0) {
          var prev = rest[k - 1];
          var gap = (b.role === "foot" && prev.role !== "foot") ? 90
            : (b.role === "foot" && prev.role === "foot") ? 30
            : (prev.spans.length <= 12 && prev.spread <= 240) ? 40 : 75;
          cursor += gap;
        }
        b.natStart = cursor;
        cursor += b.spread;
      });

      if (cursor <= avail) {
        rest.forEach(function (b) { b.start = afterHeader + b.natStart; });
      } else if (rest.length === 1) {
        rest[0].spread = Math.min(rest[0].spread, avail);
        rest[0].start = afterHeader;
      } else {
        var maxSp = Math.max(160, Math.min(550, Math.round(avail * 0.52)));
        var scale = 1;
        rest.forEach(function (b) {
          if (b.spread > maxSp) b.spread = maxSp;
          if (b.natStart > 0) {
            var ms = (avail - b.spread) / b.natStart;
            if (ms < scale) scale = ms;
          }
        });
        if (scale < 0) scale = 0;
        rest.forEach(function (b) { b.start = afterHeader + b.natStart * scale; });
      }
    }

    blocks.forEach(function (b) {
      var n = b.spans.length;
      for (var i = 0; i < n; i++) {
        var ms = n > 1 ? b.start + (b.spread * i) / (n - 1) : b.start;
        var d = Math.max(0, Math.min(MAX_LAST_START, Math.round(ms)));
        b.spans[i]._delay = d;
        b.spans[i].style.setProperty("--d", d + "ms");
      }
      b.marks.forEach(function (m) {
        if (m._first) m.style.setProperty("--md", m._first._delay + "ms");
      });
    });

    /* 容器入场与自身首字同步，避免先整块盖住逐字，也避免父子双重浮起 */
    $$(".grow>*", s).forEach(function (el) {
      if (!el.matches(".rise,li,tr") && el.querySelector(".rise,tr,.steps>li,.pts>li,.asks>li")) {
        el.classList.add("nr");
      }
    });
    var pureIdx = 0;
    $$(CONT_SEL, s).forEach(function (el) {
      if (el.classList.contains("nr")) return;
      var firstC = el.querySelector(".c");
      var cd = firstC ? Math.max(0, Math.min(1460, firstC._delay - 40)) : Math.min(100 + (pureIdx++) * 90, 560);
      el.style.setProperty("--cd", cd + "ms");
    });
  }

  /* 右上角主题标识 */
  var topic = document.createElement("div");
  topic.id = "topic";
  stage.appendChild(topic);
  function showTopic(s) {
    var k = (s.dataset.kind || "").split("|");
    topic.hidden = !k[1] || s.classList.contains("chap");
    if (topic.hidden) return;
    topic.innerHTML = "<b>" + k[0] + "</b><span>" + k[1] + "<small>" + k[2] + "</small></span>";
    topic.style.setProperty("--tc", k[3]);
    topic.style.setProperty("--tf", k[4]);
    topic.className = "";
    void topic.offsetWidth;
    topic.className = "in";
  }

  var sum = 0;
  slides.forEach(function (s, n) {
    var m = Number(s.dataset.min || 0), b = document.createElement("button");
    b.innerHTML = "<i>" + pad(n + 1) + "</i><span>" + s.dataset.title + "</span><em>第 " + Math.round(sum) + " 分 · " + m + " 分钟</em>";
    sum += m;
    b.onclick = function () { go(n); toc.hidden = true; };
    toc.appendChild(b);
  });

  function go(n) {
    n = Math.max(0, Math.min(slides.length - 1, n));
    if (n === cur) return;
    if (cur >= 0) {
      shrink();
      slides[cur].classList.remove("on");
      $$("video, audio", slides[cur]).forEach(function (v) { v.pause(); });
    }
    cur = n;
    var s = slides[n];
    if (!s._split) {
      s.style.visibility = "hidden";
      s.style.display = "flex";
      prepareSlide(s);
      s.style.display = "";
      s.style.visibility = "";
    }
    s.classList.add("on");
    document.body.classList.toggle("dark", s.classList.contains("chap") || s.hasAttribute("data-dark"));
    $("#pg").textContent = pad(n + 1) + " / " + pad(slides.length);
    $("#ch").textContent = s.dataset.ch || "";
    $("#fill").style.width = (n + 1) / slides.length * 100 + "%";
    notes.textContent = s.dataset.notes || "";
    showTopic(s);
    history.replaceState(null, "", "#" + (n + 1));
  }

  /* 视频：没播放时不显示浏览器控制条；带 zoom 的点播放后铺满整个版面 */
  var zoomed = null;
  function shrink() {
    if (!zoomed) return;
    var z = zoomed;
    zoomed = null;
    $("video", z.fig).pause();
    z.fig.classList.toggle("zoomed", false);
    z.hold.replaceWith(z.fig);
  }
  function grow(f) {
    if (zoomed) return;
    var hold = document.createElement("div");
    hold.style.cssText = "width:" + f.offsetWidth + "px;height:" + f.offsetHeight + "px;flex:none";
    f.parentNode.insertBefore(hold, f);
    stage.appendChild(f);
    f.classList.add("zoomed");
    zoomed = { fig: f, hold: hold };
  }
  $$(".vid").forEach(function (f) {
    var v = $("video", f), b = $(".play", f), t = null;
    if (!v) return; /* 公开版里别人的视频只是封面加原帖链接，没有播放器 */
    function toggle() { if (v.paused) v.play(); else v.pause(); }
    function idle() { f.classList.toggle("playing", false); v.controls = false; }
    if (b) b.onclick = toggle;
    if (f.classList.contains("zoom")) {
      var x = document.createElement("button");
      x.className = "shut";
      x.textContent = "收起";
      x.onclick = function () { v.pause(); shrink(); };
      f.appendChild(x);
    }
    v.onplay = function () {
      clearTimeout(t);
      f.classList.add("playing");
      v.controls = true;
      if (f.classList.contains("zoom")) grow(f);
    };
    v.onpause = function () {
      /* 拖进度条时浏览器会短暂暂停再继续，等一下再判断，免得闪出大播放按钮 */
      clearTimeout(t);
      t = setTimeout(function () { if (v.paused) idle(); }, 300);
    };
    v.onended = function () { clearTimeout(t); idle(); shrink(); };
  });

  addEventListener("keydown", function (e) {
    if (e.target.matches("input,textarea")) return;
    if (e.target.matches("button,video,a")) e.target.blur();
    var k = e.key.toLowerCase(), v;
    if (k === "arrowright" || k === "pagedown" || k === " ") { e.preventDefault(); go(cur + 1); }
    else if (k === "arrowleft" || k === "pageup") { e.preventDefault(); go(cur - 1); }
    else if (k === "n") notes.hidden = !notes.hidden;
    else if (k === "m") toc.hidden = !toc.hidden;
    else if (k === "f") { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); }
    else if (k === "v") { v = $("video", slides[cur]); if (v) { if (v.paused) v.play(); else v.pause(); } }
    else if (k === "escape") { notes.hidden = true; toc.hidden = true; shrink(); }
  });

  /* 拆层演示：图层是 Nano Banana 3 拆的，位移、景深、拉开都是这里的代码算的 */
  var sc = $("#scene");
  if (sc) {
    var rig = $(".rig", sc), layers = $$(".rig>div", sc);
    var open = $("#r-open"), dof = $("#r-dof"), focus = $("#r-focus");
    var mx = 0, my = 0, x = 0, y = 0, o = 0, seen = -9999;
    sc.addEventListener("pointermove", function (e) {
      var r = sc.getBoundingClientRect();
      mx = ((e.clientX - r.left) / r.width - 0.5) * 2;
      my = ((e.clientY - r.top) / r.height - 0.5) * 2;
      seen = performance.now();
    });
    var frame = function (t) {
      requestAnimationFrame(frame);
      if (!sc.offsetParent) return;
      if (t - seen > 4000) { mx = Math.sin(t / 1600) * 0.7; my = Math.cos(t / 2100) * 0.4; }
      x += (mx - x) * 0.08;
      y += (my - y) * 0.08;
      o += (open.value / 100 - o) * 0.1;
      rig.style.transform = "translateY(" + 36 * o + "px) scale(" + (1 - 0.38 * o) + ") rotateY(" + (x * 7 - o * 38) + "deg) rotateX(" + (-y * 5 + o * 8) + "deg)";
      layers.forEach(function (d, n) {
        var z = (n - 1) * (38 + o * 230);
        d.style.transform = "translate3d(" + (-x * n * 7 * (1 - o)) + "px," + (-y * n * 5 * (1 - o)) + "px," + z + "px) scale(" + (n ? 1 : 1 + 0.06 * (1 - o)) + ")";
        $("img", d).style.filter = "blur(" + (Math.abs(n - focus.value) * dof.value * (1 - o)).toFixed(2) + "px)";
        $(".edge", d).style.opacity = o;
      });
    };
    requestAnimationFrame(frame);
  }

  var fromHash = function () { go((parseInt(location.hash.slice(1), 10) || 1) - 1); };
  addEventListener("hashchange", fromHash);
  fromHash();
})();
