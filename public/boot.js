// Plain (non-module) startup guard: if the app's scripts fail to load (stale cached page after a new deploy,
      // blocked network/extension, unsupported browser) or never render, show a message instead of a blank page.
      (function () {
        var failed = [], tries = 0;
        function root() { return document.getElementById('root'); }
        function started() { var r = root(); return !!r && r.childElementCount > 0; }
        function msg(title, detail, allowRetry) {
          if (started()) return;
          root().innerHTML = '<div id="boot"><div class="box"><h1>SMART CROWD AI</h1><p>' + title + '</p><p style="font-size:13px;color:#94a3b8;word-break:break-word">' + detail + '</p><div style="margin-top:16px">' +
            (allowRetry ? '<button class="p" id="boot-reload">Reload</button>' : '') + '<button class="g" id="boot-reset">Clear cache &amp; reload</button></div></div></div>';
          var rl = document.getElementById('boot-reload'); if (rl) rl.onclick = function () { location.reload(); };
          document.getElementById('boot-reset').onclick = function () {
            try { localStorage.removeItem('sca-state-v1'); localStorage.removeItem('sca-session'); } catch (e) {}
            var done = function () { location.replace(location.pathname + '?fresh=' + Date.now() + '#/login'); };
            try { if (window.caches) caches.keys().then(function (k) { return Promise.all(k.map(function (n) { return caches.delete(n); })); }).then(done, done); else done(); } catch (e) { done(); }
          };
        }
        function check() {
          if (started()) return;
          // A script 404 after a new deploy usually means this page came from an old cache: reload once, bypassing the cache.
          var bad = failed.some(function (f) { return /assets\//.test(f); });
          if (bad && !sessionStorage.getItem('sca-boot-retry')) { try { sessionStorage.setItem('sca-boot-retry', '1'); } catch (e) {} location.replace(location.pathname + '?fresh=' + Date.now() + location.hash); return; }
          if (!('noModule' in document.createElement('script'))) { msg('This browser is too old to run the app.', 'Please use a current version of Chrome, Edge, Firefox or Safari.', false); return; }
          msg('The app could not load.', failed.length ? 'Could not load: ' + failed.join(', ') : 'The page did not finish loading (slow or blocked network).', true);
        }
        window.addEventListener('error', function (e) {
          var t = e.target; if (t && (t.tagName === 'SCRIPT' || t.tagName === 'LINK')) { failed.push((t.src || t.href || '').replace(location.origin + '/', '')); if (t.tagName === 'SCRIPT') setTimeout(check, 500); }
        }, true);
        window.addEventListener('load', function () { setTimeout(check, 15000); });
        setTimeout(check, 25000);
        window.addEventListener('load', function () { if (started()) { try { sessionStorage.removeItem('sca-boot-retry'); } catch (e) {} } });
      })();
