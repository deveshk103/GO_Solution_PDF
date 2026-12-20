(async () => {
  const { exportPayload } = await chrome.storage.local.get("exportPayload");
  const status = document.getElementById("status");
  const content = document.getElementById("content");
  const printBtn = document.getElementById("printBtn");

  printBtn.addEventListener("click", () => window.print());

  if (!exportPayload) {
    status.textContent = "No exported content found.";
    return;
  }

  document.title = exportPayload.title;
  const base = document.createElement("base");
  base.href = exportPayload.baseUrl;
  document.head.prepend(base);

  content.innerHTML = exportPayload.html;

  const imgs = [...content.querySelectorAll("img")];
  if (imgs.length === 0) {
    status.textContent = "Ready to print.";
    setTimeout(() => window.print(), 300);
    return;
  }

  let done = 0;
  const update = () => {
    status.textContent = `Loaded ${done} / ${imgs.length} images`;
  };
  update();

  const waitImg = (img) =>
    new Promise((resolve) => {
      if (img.complete) {
        done++;
        update();
        return resolve();
      }
      const finish = () => {
        done++;
        update();
        resolve();
      };
      img.addEventListener("load", finish, { once: true });
      img.addEventListener("error", finish, { once: true });
    });

  await Promise.race([
    Promise.all(imgs.map(waitImg)),
    new Promise((r) => setTimeout(r, 15000)),
  ]);

  status.textContent = `Ready (${done}/${imgs.length} images loaded)`;
  setTimeout(() => window.print(), 400);
})();