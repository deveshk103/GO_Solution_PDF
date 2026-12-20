chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;

  // 1. Inspect every frame on the tab to locate the Solutions/Report frame
  const probes = await chrome.scripting.executeScript({
    target: { tabId: tab.id, allFrames: true },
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
      return { score, imgs, len: text.length };
    },
  });

  const best = probes
    .filter((p) => p.result && p.result.score > 0)
    .sort((a, b) => b.result.score - a.result.score)[0];

  if (!best) return;

  // 2. Scroll the inner container to trigger lazy images and extract clean HTML
  const [extracted] = await chrome.scripting.executeScript({
    target: { tabId: tab.id, frameIds: [best.frameId] },
    func: async () => {
      const toast = document.createElement("div");
      toast.id = "__sol_pdf_toast";
      toast.textContent = "Collecting all questions & images...";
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

      // Find the tall inner scrollable container (or fallback to document)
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

      // Force eager loading on lazy question images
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

      // Clone without mutating the live page
      const clone = document.body.cloneNode(true);
      const liveEls = document.body.querySelectorAll("*");
      const cloneEls = clone.querySelectorAll("*");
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
          toRemove.push(c);
          continue;
        }

        // Strip site inline styles that cause blank/clipped printouts
        c.removeAttribute("style");

        if (c.tagName === "IMG") {
          const src = live.currentSrc || live.getAttribute("data-src") || live.getAttribute("data-lazy-src") || live.src;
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

        // Keep horizontal alignment for compact rows (headers, option items) without breaking tall containers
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

      toast.remove();

      return {
        html: clone.innerHTML,
        baseUrl: location.href,
        title: document.title || "Solutions",
      };
    },
  });

  if (!extracted?.result) return;

  await chrome.storage.local.set({ exportPayload: extracted.result });
  await chrome.tabs.create({ url: chrome.runtime.getURL("print.html") });
});