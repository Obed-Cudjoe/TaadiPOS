/*
 * TaadiPOS self-repair (runs before the app).
 *
 * If the app does not start (blank page), the browser has probably kept a broken copy of a program
 * file, e.g. one downloaded in the middle of an update. Then this:
 *   1. downloads every TaadiPOS program file again, fresh, replacing the broken copies,
 *   2. clears the offline copy of the program (it is rebuilt automatically),
 *   3. reloads the page once.
 * It NEVER deletes sales, products, staff or the shop login (those live in IndexedDB, untouched).
 * If it still doesn't start, a message with a "Try again" button is shown instead of a blank page.
 *
 * Plain old JavaScript on purpose: it must work even when everything else fails.
 */
(function () {
  var KEY = "taadi-self-repair";
  var errors = [];

  window.addEventListener("error", function (e) {
    var t = e.target;
    if (t && t !== window && (t.src || t.href)) errors.push("Could not load " + (t.src || t.href));
    else if (e.message) errors.push(e.message);
  }, true);

  function started() {
    var root = document.getElementById("root");
    return !!(root && root.childElementCount > 0);
  }

  function programFiles() {
    var urls = {};
    var add = function (u) {
      if (u && u.indexOf(location.origin + "/") === 0 && /\.(js|css|wasm)(\?|$)/.test(u)) urls[u.split("#")[0]] = 1;
    };
    var els = document.querySelectorAll("script[src], link[href]");
    for (var i = 0; i < els.length; i++) add(els[i].src || els[i].href);
    try {
      var res = performance.getEntriesByType("resource");
      for (var j = 0; j < res.length; j++) add(res[j].name);
    } catch (e) { /* old browser */ }
    return Object.keys(urls);
  }

  function repair() {
    try { localStorage.setItem(KEY, String(Date.now())); } catch (e) { /* private mode */ }
    var jobs = [];
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
      jobs.push(navigator.serviceWorker.getRegistrations().then(function (regs) {
        return Promise.all(regs.map(function (r) { return r.unregister(); }));
      }).catch(function () {}));
    }
    if (window.caches && caches.keys) {
      jobs.push(caches.keys().then(function (keys) {
        return Promise.all(keys.map(function (k) { return caches.delete(k); }));
      }).catch(function () {}));
    }
    // cache: "reload" = fetch from TaadiPOS and overwrite the browser's saved copy
    programFiles().forEach(function (u) { jobs.push(fetch(u, { cache: "reload" }).catch(function () {})); });
    jobs.push(fetch("/", { cache: "reload" }).catch(function () {}));
    return Promise.all(jobs).then(function () { location.reload(); });
  }
  // The app also calls this when a page of the app fails to load after an update (src/lib/pwa.ts).
  window.__taadiRepair = function () {
    var last = 0;
    try { last = Number(localStorage.getItem(KEY) || 0); } catch (e) { /* ignore */ }
    if (!navigator.onLine || Date.now() - last < 2 * 60 * 1000) return false;
    repair();
    return true;
  };

  function showMessage() {
    if (document.getElementById("taadi-repair-box")) return;
    var box = document.createElement("div");
    box.id = "taadi-repair-box";
    box.setAttribute("style", "position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:#0B1F33;font-family:system-ui,Segoe UI,Arial,sans-serif;padding:24px");
    var offline = !navigator.onLine;
    box.innerHTML =
      '<div style="max-width:420px;background:#fff;border-radius:20px;padding:28px;text-align:center;color:#0B1F33">' +
      '<div style="font-size:22px;font-weight:800;margin-bottom:8px">TaadiPOS didn\u2019t open</div>' +
      '<div style="font-size:15px;line-height:1.5;color:#475569">' +
      (offline ? "There is no internet and this device has no saved copy yet. Turn on data or Wi-Fi, then press Try again."
               : "Press Try again. TaadiPOS will download a fresh copy. Your sales and products are safe.") +
      "</div>" +
      '<button type="button" id="taadi-repair-btn" style="margin-top:20px;width:100%;height:52px;border:0;border-radius:14px;background:#14a394;color:#fff;font-size:17px;font-weight:700;cursor:pointer">Try again</button>' +
      '<div id="taadi-repair-err" style="margin-top:14px;font-size:11px;color:#94a3b8;word-break:break-all"></div>' +
      "</div>";
    document.body.appendChild(box);
    document.getElementById("taadi-repair-err").textContent = errors.slice(0, 2).join(" \u00b7 ");
    document.getElementById("taadi-repair-btn").onclick = function () {
      this.textContent = "Downloading\u2026";
      this.disabled = true;
      repair();
    };
    // The app started after all (slow phone): remove the message
    var timer = setInterval(function () { if (started()) { clearInterval(timer); box.remove(); } }, 500);
  }

  function check() {
    if (started()) return;
    if (window.__taadiRepair()) return; // repairs and reloads (at most once every 2 minutes)
    showMessage();
  }
  // Program files run before "load"; give slow phones a few extra seconds after that.
  window.addEventListener("load", function () { setTimeout(check, 4000); });
})();
