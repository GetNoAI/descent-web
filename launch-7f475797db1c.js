(() => {
  "use strict";
  const get = id => document.getElementById(id);
  const stage = get("stage"), canvas = get("game"), veil = get("veil");
  const help = get("controls"), screen = get("screen");
  const manifest = JSON.parse(get("build").textContent);
  const base = document.baseURI;
  const nativeFetch = window.fetch;
  const files = new Map(Object.entries(manifest.split).map(([name, data]) =>
    [new URL(name, base).href, data]));
  let failed = false, shown = 0, ready = false;

  function fail(message) {
    if (failed) return;
    failed = true;
    if (help.open) help.close();
    veil.hidden = false;
    veil.classList.remove("gone");
    get("status").textContent = "Descent couldn’t start";
    get("detail").textContent = message;
    get("detail").hidden = false;
    get("number").hidden = get("track").hidden = true;
    get("retry").hidden = false;
  }
  get("retry").onclick = () => location.reload();
  function controls() {
    if (help.open) help.close();
    else {
      if (document.pointerLockElement) document.exitPointerLock();
      help.showModal();
    }
  }
  help.addEventListener("close", () => (ready ? canvas : get("help")).focus());
  get("help").onclick = controls;
  async function fullscreen() {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await stage.requestFullscreen();
    if (ready) canvas.focus();
  }
  screen.hidden = !document.fullscreenEnabled || !stage.requestFullscreen;
  screen.onclick = () => fullscreen().catch(() => { screen.hidden = true; });
  document.addEventListener("fullscreenchange", () => {
    screen.textContent = document.fullscreenElement ? "Exit full screen" : "Full screen";
  });
  document.addEventListener("keydown", e => {
    if (e.repeat) return;
    if (e.key === "F1" || (e.altKey && e.key === "Enter" && !screen.hidden)) {
      e.stopImmediatePropagation();
      e.preventDefault();
      if (e.key === "F1") controls();
      else screen.click();
    }
  }, true);
  canvas.addEventListener("contextmenu", e => e.preventDefault());
  canvas.addEventListener("pointerdown", () => canvas.focus({preventScroll: true}));

  function progress(fraction) {
    if (failed) return;
    shown = Math.max(shown, Math.floor(fraction * 100));
    get("track").setAttribute("aria-valuenow", shown);
    get("progress").style.width = shown + "%";
    get("number").textContent = shown + "%";
    if (shown >= 90) get("status").textContent = "Opening the gate";
  }

  // Unity reads one response per archive. Supply those exact bytes in order
  // without retaining a second copy of the complete game in browser memory.
  async function pieceBytes(piece, signal) {
    const url = new URL(piece.path, base);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await nativeFetch.call(window, url, {
          cache: attempt ? "reload" : "default", signal
        });
        if (!response.ok) throw new Error("HTTP " + response.status);
        const data = await response.arrayBuffer();
        if (data.byteLength !== piece.bytes) throw new Error("incomplete download");
        if (window.crypto?.subtle) {
          const sha = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
          const hex = Array.from(sha, v => v.toString(16).padStart(2, "0")).join("");
          if (hex !== piece.sha256) throw new Error("checksum mismatch");
        }
        return new Uint8Array(data);
      } catch (e) {
        if (signal?.aborted) throw e;
        if (!attempt) continue;
        const message = "Couldn’t load " + piece.path + " (" + e.message +
          "). Check the connection or upload the complete Build folder, then try again.";
        fail(message);
        throw new Error(message);
      }
    }
  }
  function gameFetch(input, init) {
    const href = new URL(input instanceof Request ? input.url : input, base).href;
    const file = files.get(href);
    if (!file) return nativeFetch.call(window, input, init);
    let next = 0;
    const body = new ReadableStream({
      async pull(controller) {
        const bytes = await pieceBytes(file.pieces[next++], init?.signal);
        controller.enqueue(bytes);
        if (next === file.pieces.length) controller.close();
      }
    }, {highWaterMark: 0});
    return Promise.resolve(new Response(body, {
      headers: {"Content-Type": "application/octet-stream", "Content-Length": String(file.bytes)}
    }));
  }

  async function boot() {
    if (location.protocol === "file:") {
      fail("Open the site over HTTP or HTTPS. For local testing, serve this folder with python3 -m http.server 8000 and open http://localhost:8000.");
      return;
    }
    if (!window.WebGL2RenderingContext || !window.ReadableStream) {
      fail("This game needs a browser with WebGL 2 and streaming downloads enabled.");
      return;
    }
    if (typeof createUnityInstance !== "function") {
      fail("The Unity loader is missing. Check that the Build folder is beside index.html.");
      return;
    }
    window.fetch = gameFetch;
    try {
      await createUnityInstance(canvas, {
        ...manifest.urls,
        streamingAssetsUrl: "StreamingAssets",
        companyName: "Descent", productName: "Descent", productVersion: "0.1.0",
        autoSyncPersistentDataPath: true,
        devicePixelRatio: Math.min(1.5, window.devicePixelRatio || 1),
        showBanner(message, type) {
          if (type === "error") fail(String(message).replace(/<[^>]*>/g, ""));
          else console.warn(message);
        }
      }, progress);
      if (failed) return;
      progress(1);
      ready = true;
      stage.dataset.ready = "1";
      if (!help.open) canvas.focus({preventScroll: true});
      veil.classList.add("gone");
      setTimeout(() => { if (!failed) veil.hidden = true; }, 460);
    } catch (error) {
      fail(String(error?.message || error || "Reload the page and check WebGL 2 support."));
    } finally {
      if (window.fetch === gameFetch) window.fetch = nativeFetch;
    }
  }
  boot();
})();
