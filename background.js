chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.action !== "startExport") return;

  runExport(msg.tabId, msg.mode || "all", Boolean(msg.autoPrint))
    .then(() => sendResponse({ ok: true }))
    .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));

  return true; // Keep message channel open for async response
});

async function runExport(tabId, mode, autoPrint) {
  // 1. Find the Solutions or Report frame
  const probes = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => {
      const text = document.body?.innerText || "";
      const imgs = document.querySelectorAll("img").length;
      const hasSolutions = /Solutions|Question Navigation|Marks for correct response/i.test(text);
      const hasReport = /Overview|Correct questions|Unanswered questions/i.test(text);
      const score =
        imgs * 10 +
        (hasSolutions ? 600 : 0) +
        (hasReport ? 300 : 0) +
        (text.length > 300 ? 50 : 0) +
        (window !== window.top ? 20 : 0);
      return { score };
    },
  });

  const best = probes
    .filter((p) => p.result && p.result.score > 0)
    .sort((a, b) => b.result.score - a.result.score)[0];

  if (!best) throw new Error("Could not find a Solutions or Report frame on this tab.");

  // 2. Scroll to load lazy images, classify each Question card, and extract clean HTML
  const [extracted] = await chrome.scripting.executeScript({
    target: { tabId, frameIds: [best.frameId] },
    func: async () => {
      const toast = document.createElement("div");
      toast.id = "__sol_pdf_toast";
      toast.textContent = "Collecting & classifying questions...";
      Object.assign(toast.style, {
        position: "fixed",
        top: "14px",
        right: "14px",
        zIndex: "2147483647",
        background: "#111827",
        color: "#fff",
        padding: "10px 14px",
        borderRadius: "8px",
        font: "600 13px system-ui, sans-serif",
        boxShadow: "0 4px 14px rgba(0,0,0,0.3)",
      });
      document.body.appendChild(toast);

      // Scroll inner container so lazy-loaded question images render
      const scrollTargets = [...document.querySelectorAll("*")]
        .filter((el) => {
          const s = getComputedStyle(el);
          return /(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 100;
        })
        .sort((a, b) => b.scrollHeight - a.scrollHeight);

      const scroller = scrollTargets[0] || document.scrollingElement || document.documentElement;
      const origTop = scroller.scrollTop;

      for (let y = 0; y <= scroller.scrollHeight; y += 900) {
        scroller.scrollTop = y;
        await new Promise((r) => setTimeout(r, 40));
      }
      scroller.scrollTop = origTop;

      const liveImgs = [...document.querySelectorAll("img")];
      liveImgs.forEach((img) => {
        const lazy = img.getAttribute("data-src") || img.getAttribute("data-lazy-src");
        if (lazy && !img.src) img.src = lazy;
        img.loading = "eager";
      });

      await Promise.race([
        Promise.all(liveImgs.map((img) => (img.decode ? img.decode().catch(() => {}) : Promise.resolve()))),
        new Promise((r) => setTimeout(r, 4000)),
      ]);

      // --- Color & status helpers ---
      const parseRgb = (str) => {
        const m = (str || "").match(/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\s*\)/);
        if (!m) return null;
        if (m[4] !== undefined && parseFloat(m[4]) === 0) return null;
        return { r: +m[1], g: +m[2], b: +m[3] };
      };

      const isRed = (rgb) => {
        if (!rgb) return false;
        const { r, g, b } = rgb;
        return (
          (r >= 170 && g <= 115 && b <= 115 && r - g >= 60) ||
          (r >= 230 && g >= 180 && g <= 232 && b >= 180 && b <= 232 && r - g >= 18 && r - b >= 18)
        );
      };

      const isGreen = (rgb) => {
        if (!rgb) return false;
        const { r, g, b } = rgb;
        return (
          (g >= 130 && r <= 125 && b <= 135 && g - r >= 35) ||
          (g >= 225 && r >= 180 && r <= 230 && b >= 180 && b <= 232 && g - r >= 15)
        );
      };

      const isMarksHeader = (el) => {
        let cur = el;
        for (let depth = 0; depth < 3 && cur && cur.nodeType === 1; depth++) {
          const t = (cur.innerText || "").trim();
          if (t.length < 180 && /marks for correct response|negative marking/i.test(t)) return true;
          cur = cur.parentElement;
        }
        return false;
      };

      const classifyCard = (card) => {
        let hasWrong = false;
        let hasSkipped = false;
        let hasCorrect = false;

        const nodes = [card, ...card.querySelectorAll("*")];
        for (const el of nodes) {
          if (el.id === "__sol_pdf_toast" || isMarksHeader(el)) continue;
          const s = getComputedStyle(el);
          if (s.display === "none" || s.visibility === "hidden" || parseFloat(s.opacity) === 0) continue;

          // Check direct text tokens on leaf/compact nodes
          if (el.children.length === 0) {
            const t = (el.textContent || "").trim();
            if (t && t.length < 80) {
              if (/\b(not\s+attempted|unattempted|unanswered|skipped)\b/i.test(t)) hasSkipped = true;
              if (/\b(incorrect|wrong)\b/i.test(t)) hasWrong = true;
              if (/^correct$/i.test(t) || /\bcorrect\s+answer\s+given\b/i.test(t)) hasCorrect = true;
            }
          }

          // Check visual red/green indicators (SVG icons, option rows, status badges)
          const tag = el.tagName.toLowerCase();
          const isSvg = ["svg", "path", "circle", "rect", "polygon", "line"].includes(tag);
          const isCompact = (el.innerText || "").length < 140;

          if (isSvg) {
            const colors = [parseRgb(s.fill), parseRgb(s.stroke), parseRgb(s.color)];
            if (colors.some(isRed)) hasWrong = true;
            if (colors.some(isGreen)) hasCorrect = true;
          } else if (isCompact && tag !== "img") {
            const colors = [parseRgb(s.backgroundColor), parseRgb(s.borderTopColor), parseRgb(s.color)];
            if (colors.some(isRed)) hasWrong = true;
            if (colors.some(isGreen)) hasCorrect = true;
          }
        }

        // Priority: Wrong (e.g. red X + green right answer) > Skipped (e.g. "Not attempted" + green right answer) > Correct
        if (hasWrong) return "wrong";
        if (hasSkipped) return "skipped";
        if (hasCorrect) return "correct";
        return "unknown";
      };

      const cleanClone = (root) => {
        const clone = root.cloneNode(true);
        const liveEls = [root, ...root.querySelectorAll("*")];
        const cloneEls = [clone, ...clone.querySelectorAll("*")];
        const toRemove = [];

        for (let i = 0; i < liveEls.length; i++) {
          const live = liveEls[i];
          const c = cloneEls[i];
          const s = getComputedStyle(live);

          if (
            live.id === "__sol_pdf_toast" ||
            s.display === "none" ||
            s.visibility === "hidden" ||
            parseFloat(s.opacity) === 0
          ) {
            if (i > 0) toRemove.push(c);
            continue;
          }

          c.removeAttribute("style");

          if (c.tagName === "IMG") {
            const src =
              live.currentSrc || live.getAttribute("data-src") || live.getAttribute("data-lazy-src") || live.src;
            if (src) c.setAttribute("src", src);
            c.removeAttribute("loading");
            c.removeAttribute("srcset");
            continue;
          }

          if (c.tagName === "CANVAS") {
            try {
              const img = document.createElement("img");
              img.src = live.toDataURL("image/png");
              img.style.maxWidth = "100%";
              c.replaceWith(img);
            } catch (e) {}
            continue;
          }

          if (c.tagName.toLowerCase() === "svg") {
            const r = live.getBoundingClientRect();
            if (r.width && r.height) {
              c.setAttribute("width", Math.round(r.width));
              c.setAttribute("height", Math.round(r.height));
              c.style.color = s.color;
              c.style.flexShrink = "0";
            }
            continue;
          }

          c.style.color = s.color;
          if (Number(s.fontWeight) >= 600) c.style.fontWeight = s.fontWeight;

          const bg = s.backgroundColor;
          if (bg && bg !== "rgba(0, 0, 0, 0)" && bg !== "rgb(255, 255, 255)") {
            c.style.backgroundColor = bg;
            c.style.padding = s.padding;
            c.style.borderRadius = s.borderRadius;
            c.style.margin = "6px 0";
          }

          const rect = live.getBoundingClientRect();
          if (s.display.includes("flex") && rect.height > 0 && rect.height < 140) {
            c.style.display = "flex";
            c.style.alignItems = s.alignItems;
            c.style.justifyContent = s.justifyContent;
            c.style.gap = s.gap !== "normal" ? s.gap : "10px";
          }
        }

        toRemove.forEach((el) => el.remove());
        clone.querySelectorAll("script, style, link, noscript, iframe, nav, header").forEach((el) => el.remove());
        clone.querySelectorAll("button").forEach((btn) => {
          if (/Question Navigation|Previous|Next|Refresh|View Solution/i.test(btn.innerText)) btn.remove();
        });

        return clone.outerHTML;
      };

      // --- Locate individual Question cards ---
      const qRegex = /^Question\s+(\d+)\b/i;
      const headerNodes = [...document.body.querySelectorAll("*")].filter((el) => {
        if (el.closest("nav, [role='dialog']")) return false;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        const t = (el.innerText || "").trim();
        if (!qRegex.test(t) || t.length > 45) return false;
        return ![...el.children].some((ch) => qRegex.test((ch.innerText || "").trim()));
      });

      const countHeadersIn = (node) => headerNodes.filter((h) => node.contains(h)).length;

      const questions = [];
      if (headerNodes.length >= 2) {
        const seen = new Set();
        for (const h of headerNodes) {
          let cur = h;
          while (cur.parentElement && cur.parentElement !== document.body && countHeadersIn(cur.parentElement) === 1) {
            cur = cur.parentElement;
          }
          if (seen.has(cur)) continue;
          seen.add(cur);

          const numMatch = (h.innerText || "").trim().match(qRegex);
          questions.push({
            label: numMatch ? `Question ${numMatch[1]}` : `Question ${questions.length + 1}`,
            status: classifyCard(cur),
            html: cleanClone(cur),
          });
        }
      }

      const fallbackHtml = questions.length === 0 ? cleanClone(document.body) : "";
      toast.remove();

      return {
        title: document.title || "Solutions",
        baseUrl: location.href,
        questions,
        fallbackHtml,
      };
    },
  });

  if (!extracted?.result) throw new Error("Failed to read page content.");

  await chrome.storage.local.set({
    exportPayload: {
      ...extracted.result,
      mode,
      autoPrint,
    },
  });

  await chrome.tabs.create({ url: chrome.runtime.getURL("print.html") });
}