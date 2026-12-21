(async () => {
  const { exportPayload } = await chrome.storage.local.get("exportPayload");
  const statusEl = document.getElementById("status");
  const filtersEl = document.getElementById("filters");
  const contentEl = document.getElementById("content");
  const printBtn = document.getElementById("printBtn");

  printBtn.addEventListener("click", () => window.print());

  if (!exportPayload) {
    statusEl.textContent = "No exported content found.";
    return;
  }

  document.title = exportPayload.title;
  const base = document.createElement("base");
  base.href = exportPayload.baseUrl;
  document.head.prepend(base);

  const questions = exportPayload.questions || [];
  let currentMode = exportPayload.mode || "all";

  // Fallback for non-Solutions pages (e.g., Score Overview)
  if (questions.length === 0) {
    contentEl.innerHTML = exportPayload.fallbackHtml || "";
    filtersEl.style.display = "none";
    await waitForImages(contentEl, statusEl, "Full page");
    if (exportPayload.autoPrint) setTimeout(() => window.print(), 300);
    return;
  }

  const counts = {
    all: questions.length,
    wrong: questions.filter((q) => q.status === "wrong").length,
    skipped: questions.filter((q) => q.status === "skipped").length,
    correct: questions.filter((q) => q.status === "correct").length,
    unknown: questions.filter((q) => q.status === "unknown").length,
  };
  counts.wrong_skipped = counts.wrong + counts.skipped + counts.unknown;

  const filterDefs = [
    { id: "wrong_skipped", label: `Wrong & Skipped (${counts.wrong_skipped})` },
    { id: "all", label: `All (${counts.all})` },
    { id: "wrong", label: `Wrong (${counts.wrong})` },
    { id: "skipped", label: `Skipped (${counts.skipped})` },
    { id: "correct", label: `Correct (${counts.correct})` },
  ];

  // Build question wrappers with manual include/exclude toggle
  const cards = questions.map((q, idx) => {
    const wrap = document.createElement("div");
    wrap.className = "q-wrap";
    wrap.dataset.status = q.status;

    const meta = document.createElement("div");
    meta.className = "q-meta";
    meta.innerHTML = `
      <span class="badge ${q.status}">${q.label} · ${q.status}</span>
      <label class="q-toggle">
        <input type="checkbox" checked data-idx="${idx}"> Include in PDF
      </label>
    `;

    const body = document.createElement("div");
    body.innerHTML = q.html;

    wrap.append(meta, body);
    contentEl.appendChild(wrap);

    const checkbox = meta.querySelector("input");
    checkbox.addEventListener("change", () => {
      wrap.classList.toggle("hidden", !checkbox.checked);
      updateCountText();
    });

    return { wrap, checkbox, status: q.status };
  });

  const matchesMode = (status, mode) => {
    if (mode === "all") return true;
    if (mode === "wrong_skipped") return status === "wrong" || status === "skipped" || status === "unknown";
    return status === mode;
  };

  let imgProgressText = "";
  const updateCountText = () => {
    const visible = cards.filter((c) => !c.wrap.classList.contains("hidden")).length;
    statusEl.textContent = `Showing ${visible} / ${cards.length} questions${imgProgressText ? " · " + imgProgressText : ""}`;
  };

  const applyFilter = (mode) => {
    currentMode = mode;
    filtersEl.querySelectorAll(".pill").forEach((p) => {
      p.classList.toggle("active", p.dataset.mode === mode);
    });
    cards.forEach((c) => {
      const show = matchesMode(c.status, mode);
      c.checkbox.checked = show;
      c.wrap.classList.toggle("hidden", !show);
    });
    updateCountText();
  };

  filterDefs.forEach((f) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pill";
    btn.dataset.mode = f.id;
    btn.textContent = f.label;
    btn.addEventListener("click", () => applyFilter(f.id));
    filtersEl.appendChild(btn);
  });

  applyFilter(currentMode);

  await waitForImages(contentEl, null, "", (done, total) => {
    imgProgressText = total > 0 ? `${done}/${total} images loaded` : "Ready";
    updateCountText();
  });

  if (exportPayload.autoPrint) {
    setTimeout(() => window.print(), 350);
  }
})();

async function waitForImages(container, statusEl, prefix, onProgress) {
  const imgs = [...container.querySelectorAll("img")];
  if (imgs.length === 0) {
    if (statusEl) statusEl.textContent = `${prefix} ready to print.`;
    if (onProgress) onProgress(0, 0);
    return;
  }

  let done = 0;
  const report = () => {
    if (statusEl) statusEl.textContent = `${prefix}: loaded ${done}/${imgs.length} images`;
    if (onProgress) onProgress(done, imgs.length);
  };
  report();

  const waitImg = (img) =>
    new Promise((resolve) => {
      if (img.complete) {
        done++;
        report();
        return resolve();
      }
      const finish = () => {
        done++;
        report();
        resolve();
      };
      img.addEventListener("load", finish, { once: true });
      img.addEventListener("error", finish, { once: true });
    });

  await Promise.race([Promise.all(imgs.map(waitImg)), new Promise((r) => setTimeout(r, 15000))]);
}