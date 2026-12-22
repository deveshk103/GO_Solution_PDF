chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.action !== "startExport") return;

  runExport(msg.tabId, msg.mode || "all", Boolean(msg.autoPrint))
    .then(() => sendResponse({ ok: true }))
    .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));

  return true;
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

  // 2. Scroll to load images, split cards safely (handling unclosed NAT divs), and extract HTML
  const [extracted] = await chrome.scripting.executeScript({
    target: { tabId, frameIds: [best.frameId] },
    func: async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

      // Scroll inner container so lazy images load
      const scrollTargets = [...document.querySelectorAll("*")]
        .filter((el) => {
          const s = getComputedStyle(el);
          return /(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 100;
        })
        .sort((a, b) => b.scrollHeight - a.scrollHeight);

      const scroller = scrollTargets[0] || document.scrollingElement || document.documentElement;
      const origTop = scroller.scrollTop;

      const step = Math.max(250, Math.floor((scroller.clientHeight || 600) * 0.7));
      for (let y = 0; y <= scroller.scrollHeight; y += step) {
        scroller.scrollTop = y;
        await sleep(30);
      }
      scroller.scrollTop = origTop;

      // Force eager loading on images
      const liveImgs = [...document.querySelectorAll("img")];
      liveImgs.forEach((img) => {
        const lazy = img.getAttribute("data-src") || img.getAttribute("data-lazy-src");
        if (lazy && !img.src) img.src = lazy;
        img.loading = "eager";
      });

      await Promise.race([
        Promise.all(liveImgs.map((img) => (img.decode ? img.decode().catch(() => {}) : Promise.resolve()))),
        sleep(4000),
      ]);

      // --- Color & metadata helpers ---
      const parseRgb = (str) => {
        const m = (str || "").match(/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\s*\)/);
        if (!m) return null;
        if (m[4] !== undefined && parseFloat(m[4]) === 0) return null;
        return { r: +m[1], g: +m[2], b: +m[3] };
      };

      const isRed = (rgb) => {
        if (!rgb) return false;
        const { r, g, b } = rgb;
        return r >= 140 && r - g >= 20 && r - b >= 20 && Math.abs(g - b) <= 60;
      };

      const isGreen = (rgb) => {
        if (!rgb) return false;
        const { r, g, b } = rgb;
        return g >= 110 && g - r >= 18 && g >= b;
      };

      const isIgnoredColorRegion = (el, root) => {
        let cur = el;
        for (let depth = 0; depth < 3 && cur && cur !== root && cur.nodeType === 1; depth++) {
          if (cur.classList?.contains("question-section")) return true;
          if (cur.querySelector("img")) return false;
          const t = (cur.innerText || "").trim();
          if (/your answer|correct answer|not attempted/i.test(t)) return false;
          if (
            t.length > 0 &&
            t.length < 130 &&
            /marks for correct response|negative marking|marks awarded|difficulty|attempt\s*%|time taken/i.test(t)
          ) {
            return true;
          }
          cur = cur.parentElement;
        }
        return false;
      };

      // Walk a card's own DOM in document order, stopping before any nested subsequent card
      const classifyCard = (root, cardSet) => {
        const ownTextParts = [];
        let hasRed = false;
        let hasGreen = false;
        let hasNotAttempted = false;
        let hasIncorrectWord = false;
        let hasCorrectBadge = false;
        let hasYourAnswer = false;
        let hasCorrectAnswerLabel = false;
        let stopped = false;

        const walk = (node) => {
          if (stopped) return;
          if (node.nodeType === Node.TEXT_NODE) {
            const val = (node.nodeValue || "").trim();
            if (val) ownTextParts.push(val);
            return;
          }
          if (node.nodeType !== Node.ELEMENT_NODE) return;

          if (node !== root && cardSet && cardSet.has(node)) {
            stopped = true;
            return;
          }
          if (node.id === "__sol_pdf_toast") return;

          const s = getComputedStyle(node);
          if (s.display === "none" || s.visibility === "hidden" || parseFloat(s.opacity) === 0) return;

          if (!isIgnoredColorRegion(node, root)) {
            if (node.children.length === 0) {
              const t = (node.textContent || "").trim();
              if (t && t.length < 80) {
                if (/\b(not\s+attempted|unattempted|unanswered|skipped)\b/i.test(t)) hasNotAttempted = true;
                if (/\b(incorrect|wrong)\b/i.test(t)) hasIncorrectWord = true;
                if (/^correct$/i.test(t)) hasCorrectBadge = true;
                if (/\byour\s+answer\b/i.test(t)) hasYourAnswer = true;
                if (/\bcorrect\s+answer\b/i.test(t)) hasCorrectAnswerLabel = true;
              }
            }

            const tag = node.tagName.toLowerCase();
            const isSvg = ["svg", "path", "circle", "rect", "polygon", "line"].includes(tag);
            const hasNestedCard = cardSet && [...node.children].some((ch) => cardSet.has(ch));

            if (isSvg) {
              const colors = [parseRgb(s.fill), parseRgb(s.stroke), parseRgb(s.color)];
              if (colors.some(isRed)) hasRed = true;
              if (colors.some(isGreen)) hasGreen = true;
            } else if (!hasNestedCard && tag !== "img" && !node.querySelector("img")) {
              const textLen = (node.innerText || "").length;
              if (textLen < 140) {
                const colors = [parseRgb(s.backgroundColor), parseRgb(s.borderTopColor), parseRgb(s.color)];
                if (colors.some(isRed)) hasRed = true;
                if (colors.some(isGreen)) hasGreen = true;
              }
            }
          }

          for (const child of node.childNodes) {
            walk(child);
            if (stopped) return;
          }
        };

        walk(root);

        // 1. Authoritative check: "Marks awarded" line (e.g., +1.00, +2.00, -0.33, 0.00)
        const ownText = ownTextParts.join(" ");
        const marksMatch = ownText.match(/Marks\s+awarded\s*:?\s*([+-]?\d+(?:\.\d+)?)/i);
        if (marksMatch) {
          const awarded = parseFloat(marksMatch[1]);
          if (awarded > 0) return "correct";
          if (awarded < 0) return "wrong";
        }

        // 2. Distinguish 0-mark Wrong (NAT/MSQ) vs Skipped vs Correct (when Marks awarded absent)
        if (hasRed || hasIncorrectWord) return "wrong";
        if (hasNotAttempted) return "skipped";
        if (hasYourAnswer && hasCorrectAnswerLabel) return "wrong";
        if (hasCorrectAnswerLabel && !hasYourAnswer && !hasCorrectBadge) return "skipped";
        if (marksMatch && parseFloat(marksMatch[1]) === 0) {
          return hasYourAnswer ? "wrong" : "skipped";
        }
        if (hasGreen || hasCorrectBadge || hasYourAnswer) return "correct";
        return "unknown";
      };

      // Recursively clone a card, stopping cleanly before any nested subsequent card
      const cleanClone = (root, cardSet) => {
        let stopped = false;

        const cloneRec = (node) => {
          if (stopped) return null;
          if (node.nodeType === Node.TEXT_NODE) {
            return document.createTextNode(node.nodeValue);
          }
          if (node.nodeType !== Node.ELEMENT_NODE) return null;

          if (node !== root && cardSet && cardSet.has(node)) {
            stopped = true;
            return null;
          }
          if (node.id === "__sol_pdf_toast") return null;

          const tag = node.tagName.toLowerCase();
          if (["script", "style", "link", "noscript", "iframe", "nav", "header"].includes(tag)) return null;

          const s = getComputedStyle(node);
          if (s.display === "none" || s.visibility === "hidden" || parseFloat(s.opacity) === 0) return null;

          if (tag === "button" && /Question Navigation|Previous|Next|Refresh|View Solution/i.test(node.innerText || "")) {
            return null;
          }

          if (tag === "canvas") {
            try {
              const img = document.createElement("img");
              img.src = node.toDataURL("image/png");
              img.style.maxWidth = "100%";
              return img;
            } catch (e) {
              return null;
            }
          }

          if (tag === "svg") {
            const svgClone = node.cloneNode(true);
            const r = node.getBoundingClientRect();
            if (r.width && r.height) {
              svgClone.setAttribute("width", Math.round(r.width));
              svgClone.setAttribute("height", Math.round(r.height));
            }
            svgClone.style.color = s.color;
            svgClone.style.flexShrink = "0";
            return svgClone;
          }

          const c = node.cloneNode(false);
          c.removeAttribute("style");

          if (tag === "img") {
            const src =
              node.currentSrc || node.getAttribute("data-src") || node.getAttribute("data-lazy-src") || node.src;
            if (src) c.setAttribute("src", src);
            c.removeAttribute("loading");
            c.removeAttribute("srcset");
            return c;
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

          const rect = node.getBoundingClientRect();
          if (s.display.includes("flex") && rect.height > 0 && rect.height < 140) {
            c.style.display = "flex";
            c.style.alignItems = s.alignItems;
            c.style.justifyContent = s.justifyContent;
            c.style.gap = s.gap !== "normal" ? s.gap : "10px";
          }

          for (const child of node.childNodes) {
            const clonedChild = cloneRec(child);
            if (clonedChild) c.appendChild(clonedChild);
            if (stopped) break;
          }

          return c;
        };

        const out = cloneRec(root);
        return out ? out.outerHTML : "";
      };

      // --- Locate Question cards ---
      const qRegex = /^Question\s+(\d+)\b/i;
      const headingCandidates = [...document.body.querySelectorAll("h1, h2, h3, h4, h5, h6, div, span, p")].filter(
        (el) => {
          if (el.closest("nav, [role='dialog']")) return false;
          const t = (el.innerText || "").trim();
          if (!qRegex.test(t) || t.length > 45) return false;
          return ![...el.children].some((ch) => qRegex.test((ch.innerText || "").trim()));
        }
      );

      // Primary: `.question` cards (handles broken/unclosed NAT wrappers cleanly)
      const cardEntries = [];
      const seenCards = new Set();
      for (const h of headingCandidates) {
        const card = h.closest(".question");
        if (!card || seenCards.has(card)) continue;
        const m = (h.innerText || "").trim().match(qRegex);
        if (!m) continue;
        seenCards.add(card);
        cardEntries.push({ el: card, num: m[1] });
      }

      // Generic fallback if a site doesn't use `.question`
      if (cardEntries.length < 2 && headingCandidates.length >= 2) {
        const countHeadersIn = (node) => headingCandidates.filter((h) => node.contains(h)).length;
        for (const h of headingCandidates) {
          let cur = h;
          while (cur.parentElement && cur.parentElement !== document.body && countHeadersIn(cur.parentElement) === 1) {
            cur = cur.parentElement;
          }
          if (seenCards.has(cur)) continue;
          const m = (h.innerText || "").trim().match(qRegex);
          seenCards.add(cur);
          cardEntries.push({ el: cur, num: m ? m[1] : String(cardEntries.length + 1) });
        }
      }

      const cardSet = new Set(cardEntries.map((c) => c.el));
      const questions = cardEntries.map(({ el, num }) => ({
        label: `Question ${num}`,
        status: classifyCard(el, cardSet),
        html: cleanClone(el, cardSet),
      }));

      const fallbackHtml = questions.length === 0 ? cleanClone(document.body, null) : "";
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