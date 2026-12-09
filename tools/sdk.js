// lumzel:html-deck#sdk lumzel:html-deck#sdk-ctx lumzel:html-deck#msg-wire
// Deck 2.0 SDK. Runs inside the sandboxed Deck iframe, which has no Tauri access: every call is a
// JSON-RPC 2.0 request {jsonrpc:'2.0', id, method, params} to the host bridge with one reply
// {jsonrpc:'2.0', id, result | error}, plus host push notifications {jsonrpc:'2.0', method, params}.
(function (window) {
  'use strict';
  var pending = {};
  var seq = 0;
  var lastKnownTheme = null;
  var inflightRuns = {};
  var tokenButtons = {};
  var stateListeners = [];
  var defaultsListeners = [];
  var paramsListeners = [];
  var themeListeners = [];
  var mcpHostContextListeners = [];
  var eventSubscribers = {};
  var workflowSubscribers = {};
  var UPLOAD_CHUNK_BYTES = 512 * 1024;

  function normalizeTheme(raw) {
    return raw === 'dark' ? 'dark' : raw === 'light' ? 'light' : null;
  }

  function applyTheme(raw) {
    var theme = normalizeTheme(raw);
    if (!theme) return null;
    var root = window.document && window.document.documentElement;
    if (root) {
      if (typeof root.setAttribute === 'function') root.setAttribute('data-theme', theme);
      if (root.style) root.style.colorScheme = theme;
    }
    return theme;
  }

  function applyThemeTokens(tokens, presetId) {
    var root = window.document && window.document.documentElement;
    if (!root) return;
    if (presetId && typeof root.setAttribute === 'function') {
      root.setAttribute('data-theme-preset', String(presetId));
    }
    if (tokens && root.style && typeof root.style.setProperty === 'function') {
      var keys = Object.keys(tokens);
      for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        root.style.setProperty(key, String(tokens[key]));
      }
    }
  }

  function emitDomEvent(el, name, detail) {
    if (!el || typeof el.dispatchEvent !== 'function' || typeof window.CustomEvent !== 'function') return;
    try {
      el.dispatchEvent(new window.CustomEvent(name, { bubbles: true, detail: detail }));
    } catch {
      // Ignore synthetic event errors in minimal/headless DOM hosts.
    }
  }

  function applyHostContext(params) {
    if (!params || typeof params !== 'object') return null;
    var nextTheme = params.theme ? applyTheme(params.theme) : null;
    var variables = params.styles && typeof params.styles === 'object' ? params.styles.variables : null;
    if (variables && typeof variables === 'object') {
      var filtered = {};
      var keys = Object.keys(variables);
      for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        if (key.indexOf('--') === 0 && typeof variables[key] === 'string') {
          filtered[key] = variables[key];
        }
      }
      applyThemeTokens(filtered, params.presetId);
    } else if (params.presetId) {
      applyThemeTokens(null, params.presetId);
    }
    return nextTheme;
  }

  function handleNotification(method, params) {
    var payload = params && typeof params === 'object' ? params : {};
    if (method === 'ui/notifications/host-context-changed') {
      var nextTheme = applyHostContext(payload);
      if (nextTheme && nextTheme !== lastKnownTheme) {
        lastKnownTheme = nextTheme;
        for (var t = 0; t < themeListeners.length; t++) {
          try {
            themeListeners[t](nextTheme);
          } catch (errTheme) {
            report(errTheme && errTheme.message ? errTheme.message : errTheme, errTheme && errTheme.stack);
          }
        }
      }
      for (var m = 0; m < mcpHostContextListeners.length; m++) {
        try {
          mcpHostContextListeners[m](payload);
        } catch (errMcp) {
          report(errMcp && errMcp.message ? errMcp.message : errMcp, errMcp && errMcp.stack);
        }
      }
      return;
    }
    if (method === 'deck/notifications/agent.state') {
      if (payload.runToken && tokenButtons[payload.runToken]) {
        var btn = tokenButtons[payload.runToken];
        if (payload.sessionId) btn.setAttribute('data-deck-session-id', String(payload.sessionId));
        if (payload.state) btn.setAttribute('data-deck-state', String(payload.state));
        emitDomEvent(btn, 'deck:state', payload);
      }
      for (var i = 0; i < stateListeners.length; i++) {
        try {
          stateListeners[i](payload);
        } catch (err) {
          report(err && err.message ? err.message : err, err && err.stack);
        }
      }
      return;
    }
    if (method === 'deck/notifications/agent.defaults') {
      for (var d = 0; d < defaultsListeners.length; d++) {
        try {
          defaultsListeners[d](payload);
        } catch (err4) {
          report(err4 && err4.message ? err4.message : err4, err4 && err4.stack);
        }
      }
      return;
    }
    if (method === 'deck/notifications/params.changed') {
      for (var p = 0; p < paramsListeners.length; p++) {
        try {
          paramsListeners[p](payload.state || payload);
        } catch (err5) {
          report(err5 && err5.message ? err5.message : err5, err5 && err5.stack);
        }
      }
      return;
    }
    if (method === 'deck/notifications/agent.event') {
      var sid = payload.sessionId ? String(payload.sessionId) : '';
      var targets = [];
      if (sid && eventSubscribers[sid]) targets = targets.concat(eventSubscribers[sid]);
      if (eventSubscribers['*']) targets = targets.concat(eventSubscribers['*']);
      for (var j = 0; j < targets.length; j++) {
        try {
          targets[j](payload);
        } catch (err2) {
          report(err2 && err2.message ? err2.message : err2, err2 && err2.stack);
        }
      }
      return;
    }
    if (method === 'deck/notifications/host.edit') {
      var action = payload.action === 'redo' ? 'redo' : payload.action === 'selectAll' ? 'selectAll' : 'undo';
      var useCtrl =
        payload.primaryModifier === 'ctrl'
          ? true
          : payload.primaryModifier === 'meta'
            ? false
            : !(
                typeof navigator !== 'undefined' &&
                /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '')
              );
      var activeEl = window.document && window.document.activeElement;
      if (action === 'selectAll') {
        if (
          activeEl &&
          (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA') &&
          typeof activeEl.select === 'function'
        ) {
          try {
            activeEl.select();
          } catch {
            // Ignore selection failures.
          }
          return;
        }
        try {
          if (window.document && typeof window.document.execCommand === 'function') {
            window.document.execCommand('selectAll');
            return;
          }
        } catch {
          // Ignore execCommand failures.
        }
        var selectTarget = activeEl || (window.document && window.document.body) || window;
        if (
          selectTarget &&
          typeof selectTarget.dispatchEvent === 'function' &&
          typeof window.KeyboardEvent === 'function'
        ) {
          selectTarget.dispatchEvent(
            new window.KeyboardEvent('keydown', {
              key: 'a',
              code: 'KeyA',
              keyCode: 65,
              which: 65,
              metaKey: !useCtrl,
              ctrlKey: useCtrl,
              bubbles: true,
              cancelable: true,
            }),
          );
        }
        return;
      }
      if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.isContentEditable)) {
        try {
          window.document.execCommand(action);
        } catch {
          // Ignore execCommand failures in non-editable contexts.
        }
        return;
      }
      var target = activeEl || (window.document && window.document.body) || window;
      if (target && typeof target.dispatchEvent === 'function' && typeof window.KeyboardEvent === 'function') {
        target.dispatchEvent(
          new window.KeyboardEvent('keydown', {
            key: 'z',
            code: 'KeyZ',
            keyCode: 90,
            which: 90,
            metaKey: !useCtrl,
            ctrlKey: useCtrl,
            shiftKey: action === 'redo',
            bubbles: true,
            cancelable: true,
          }),
        );
      }
      return;
    }
    if (method === 'deck/notifications/workflow.event') {
      var rid = payload.runId ? String(payload.runId) : '';
      var wfTargets = [];
      if (rid && workflowSubscribers[rid]) wfTargets = wfTargets.concat(workflowSubscribers[rid]);
      if (workflowSubscribers['*']) wfTargets = wfTargets.concat(workflowSubscribers['*']);
      for (var k = 0; k < wfTargets.length; k++) {
        try {
          wfTargets[k](payload);
        } catch (err3) {
          report(err3 && err3.message ? err3.message : err3, err3 && err3.stack);
        }
      }
    }
  }

  window.addEventListener('message', function (event) {
    var reply = event.data;
    if (event.source !== window.parent || !reply || typeof reply !== 'object' || reply.jsonrpc !== '2.0') return;
    if (typeof reply.method === 'string') {
      handleNotification(reply.method, reply.params);
      return;
    }
    if (reply.id === undefined || reply.id === null) return;
    var key = String(reply.id);
    var waiting = pending[key];
    if (!waiting) return;
    delete pending[key];
    if (reply.error && typeof reply.error === 'object') {
      waiting.reject(new Error(typeof reply.error.message === 'string' ? reply.error.message : 'Deck call failed'));
    } else {
      waiting.resolve(reply.result);
    }
  });

  function rpcCall(method, params) {
    return new Promise(function (resolve, reject) {
      var id = 'c' + ++seq;
      pending[id] = { resolve: resolve, reject: reject };
      window.parent.postMessage({ jsonrpc: '2.0', id: id, method: method, params: params || {} }, '*');
    });
  }

  function rpcNotify(method, params) {
    window.parent.postMessage({ jsonrpc: '2.0', method: method, params: params || {} }, '*');
  }

  function subscribeMcpHostContextChanged(cb) {
    if (typeof cb !== 'function') throw new Error('mcp.onHostContextChanged expects a callback');
    mcpHostContextListeners.push(cb);
    return function unsubscribe() {
      var idx = mcpHostContextListeners.indexOf(cb);
      if (idx >= 0) mcpHostContextListeners.splice(idx, 1);
    };
  }

  function call(op, args) {
    return rpcCall('deck/' + op, args);
  }

  function report(message, stack) {
    rpcNotify('deck/notifications/error', {
      message: String(message),
      stack: stack ? String(stack) : '',
    });
  }

  window.addEventListener('error', function (event) {
    report(event.message || 'Script error', event.error && event.error.stack);
  });
  window.addEventListener('unhandledrejection', function (event) {
    var reason = event.reason;
    report(reason && reason.message ? reason.message : reason, reason && reason.stack);
  });

  function parseBoolAttr(raw) {
    if (raw === 'true' || raw === '') return true;
    if (raw === 'false') return false;
    return undefined;
  }

  function isPermissionTier(raw) {
    return raw === 'ask' || raw === 'auto-edit' || raw === 'auto' || raw === 'bypass';
  }

  function normalizeRunArgs(request) {
    var req = typeof request === 'string' ? { prompt: request } : request || {};
    var args = {
      prompt: req.prompt ? String(req.prompt) : '',
      skill: req.skill ? String(req.skill) : '',
      actionId: req.actionId ? String(req.actionId) : '',
    };
    if (typeof req.sessionId === 'string' && req.sessionId.trim()) args.sessionId = req.sessionId.trim();
    if (typeof req.focus === 'boolean') args.focus = req.focus;
    if (typeof req.closeDeck === 'boolean') args.closeDeck = req.closeDeck;
    if (typeof req.wait === 'boolean') args.wait = req.wait;
    if (req.dedupe === 'running' || req.dedupe === 'session' || req.dedupe === 'none') {
      args.dedupe = req.dedupe;
    } else if (req.dedupe === false) {
      args.dedupe = 'none';
    }
    if (typeof req.dedupeKey === 'string' && req.dedupeKey) args.dedupeKey = req.dedupeKey;
    if (typeof req.provider === 'string' && req.provider.trim()) args.provider = req.provider.trim();
    if (typeof req.model === 'string' && req.model.trim()) args.model = req.model.trim();
    if (typeof req.effort === 'string' && req.effort.trim()) args.effort = req.effort.trim();
    if (isPermissionTier(req.permissions)) args.permissions = req.permissions;
    if (typeof req.loadout === 'string' && req.loadout.trim()) args.loadout = req.loadout.trim();
    if (typeof req.plan === 'boolean') args.plan = req.plan;
    if (typeof req.runToken === 'string' && req.runToken) args.runToken = req.runToken;
    return args;
  }

  function runAgent(request) {
    var args = normalizeRunArgs(request);
    if (args.dedupe === 'none') return call('agent.run', args);
    var prefix = args.sessionId ? 'sid:' + args.sessionId + '::' : '';
    var key = args.dedupeKey
      ? 'key:' + args.dedupeKey
      : prefix + (args.actionId || '') + '::' + (args.skill || '') + '::' + args.prompt;
    if (inflightRuns[key]) return inflightRuns[key];
    var promise = call('agent.run', args).then(
      function (result) {
        delete inflightRuns[key];
        return result;
      },
      function (error) {
        delete inflightRuns[key];
        throw error;
      },
    );
    inflightRuns[key] = promise;
    return promise;
  }

  function bytesToBase64(bytes) {
    var binary = '';
    var step = 0x8000;
    for (var i = 0; i < bytes.length; i += step) {
      var slice = bytes.subarray(i, Math.min(i + step, bytes.length));
      binary += String.fromCharCode.apply(null, slice);
    }
    if (typeof window.btoa === 'function') return window.btoa(binary);
    if (typeof btoa === 'function') return btoa(binary);
    if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
    throw new Error('No base64 encoder available');
  }

  function toUint8Array(source) {
    if (!source) return Promise.resolve(new Uint8Array(0));
    if (source instanceof Uint8Array) return Promise.resolve(source);
    if (typeof ArrayBuffer !== 'undefined' && source instanceof ArrayBuffer) {
      return Promise.resolve(new Uint8Array(source));
    }
    if (typeof source.arrayBuffer === 'function') {
      return source.arrayBuffer().then(function (buf) {
        return new Uint8Array(buf);
      });
    }
    return Promise.resolve(null);
  }

  function uploadFile(path, source, options) {
    var opts = options || {};
    var targetPath = path ? String(path) : '';
    var overwrite = opts.overwrite !== false;
    if (typeof source === 'string') {
      return call('files.upload', {
        path: targetPath,
        dataBase64: source,
        append: Boolean(opts.append),
        overwrite: overwrite,
      });
    }
    return toUint8Array(source).then(function (bytes) {
      if (!bytes) throw new Error('files.upload expects a File, Blob, Uint8Array, ArrayBuffer, or base64 string');
      if (bytes.length === 0) {
        return call('files.upload', {
          path: targetPath,
          dataBase64: '',
          append: false,
          overwrite: overwrite,
        });
      }
      var total = bytes.length;
      var offset = 0;
      var chunkIndex = 0;
      var lastResult = null;
      function nextChunk() {
        if (offset >= total) return Promise.resolve(lastResult);
        var end = Math.min(offset + UPLOAD_CHUNK_BYTES, total);
        var slice = bytes.subarray(offset, end);
        var b64 = bytesToBase64(slice);
        var req = {
          path: targetPath,
          dataBase64: b64,
          append: chunkIndex > 0,
          overwrite: chunkIndex === 0 ? overwrite : true,
        };
        offset = end;
        chunkIndex += 1;
        return call('files.upload', req).then(function (res) {
          lastResult = res;
          if (typeof opts.onProgress === 'function') {
            opts.onProgress({ loaded: offset, total: total });
          }
          return nextChunk();
        });
      }
      return nextChunk();
    });
  }

  function subscribeAgentEvents(sessionIdOrCb, maybeCb) {
    var sid = typeof sessionIdOrCb === 'function' ? '*' : String(sessionIdOrCb || '*');
    var cb = typeof sessionIdOrCb === 'function' ? sessionIdOrCb : maybeCb;
    if (typeof cb !== 'function') throw new Error('agent.onEvent expects a callback');
    var list = eventSubscribers[sid];
    if (!list) {
      list = [];
      eventSubscribers[sid] = list;
      call('agent.subscribe', { sessionId: sid }).catch(function () {});
    }
    list.push(cb);
    var active = true;
    return function unsubscribe() {
      if (!active) return;
      active = false;
      var current = eventSubscribers[sid];
      if (!current) return;
      var idx = current.indexOf(cb);
      if (idx >= 0) current.splice(idx, 1);
      if (current.length === 0) {
        delete eventSubscribers[sid];
        call('agent.unsubscribe', { sessionId: sid }).catch(function () {});
      }
    };
  }

  function subscribeAgentState(cb) {
    if (typeof cb !== 'function') throw new Error('agent.onState expects a callback');
    stateListeners.push(cb);
    return function unsubscribe() {
      var idx = stateListeners.indexOf(cb);
      if (idx >= 0) stateListeners.splice(idx, 1);
    };
  }

  function subscribeAgentDefaults(cb) {
    if (typeof cb !== 'function') throw new Error('agent.onDefaults expects a callback');
    defaultsListeners.push(cb);
    return function unsubscribe() {
      var idx = defaultsListeners.indexOf(cb);
      if (idx >= 0) defaultsListeners.splice(idx, 1);
    };
  }

  function subscribeParamsChanged(cb) {
    if (typeof cb !== 'function') throw new Error('params.onChange expects a callback');
    paramsListeners.push(cb);
    return function unsubscribe() {
      var idx = paramsListeners.indexOf(cb);
      if (idx >= 0) paramsListeners.splice(idx, 1);
    };
  }

  function subscribeThemeChanged(cb) {
    if (typeof cb !== 'function') throw new Error('ui.onThemeChange expects a callback');
    themeListeners.push(cb);
    return function unsubscribe() {
      var idx = themeListeners.indexOf(cb);
      if (idx >= 0) themeListeners.splice(idx, 1);
    };
  }

  function subscribeWorkflowEvents(runIdOrCb, maybeCb) {
    var rid = typeof runIdOrCb === 'function' ? '*' : String(runIdOrCb || '*');
    var cb = typeof runIdOrCb === 'function' ? runIdOrCb : maybeCb;
    if (typeof cb !== 'function') throw new Error('workflow.subscribe expects a callback');
    var list = workflowSubscribers[rid];
    if (!list) {
      list = [];
      workflowSubscribers[rid] = list;
      call('workflow.subscribe', { runId: rid }).catch(function () {});
    }
    list.push(cb);
    var active = true;
    return function unsubscribe() {
      if (!active) return;
      active = false;
      var current = workflowSubscribers[rid];
      if (!current) return;
      var idx = current.indexOf(cb);
      if (idx >= 0) current.splice(idx, 1);
      if (current.length === 0) {
        delete workflowSubscribers[rid];
        call('workflow.unsubscribe', { runId: rid }).catch(function () {});
      }
    };
  }

  window.deck = {
    context: function () {
      return call('ui.context').then(function (ctx) {
        if (ctx && ctx.theme) {
          var applied = applyTheme(ctx.theme);
          if (applied) lastKnownTheme = applied;
        }
        if (ctx && (ctx.themeTokens || ctx.themePreset)) {
          applyThemeTokens(ctx.themeTokens, ctx.themePreset);
        }
        return ctx;
      });
    },
    // Agent execution, logs, live events, stop, and Session context/draft composition.
    // Defaults: `focus: false` (runs in background, visible in Session list), `wait: true` (returns Turn output),
    // `dedupe: 'running'` (prevents duplicate concurrent execution).
    agent: {
      catalog: function () {
        return call('agent.catalog');
      },
      setDefaults: function (defaults) {
        return call('agent.setDefaults', defaults || {});
      },
      resetDefaults: function () {
        return call('agent.resetDefaults');
      },
      run: runAgent,
      send: function (prompt, options) {
        var req = {};
        if (options && typeof options === 'object') {
          for (var key in options) {
            if (Object.prototype.hasOwnProperty.call(options, key)) req[key] = options[key];
          }
        }
        req.prompt = typeof prompt === 'string' ? prompt : '';
        return runAgent(req);
      },
      open: function (sessionId, options) {
        var args = { sessionId: sessionId ? String(sessionId) : '' };
        if (options && typeof options.closeDeck === 'boolean') args.closeDeck = options.closeDeck;
        return call('agent.open', args);
      },
      stop: function (sessionId) {
        return call('agent.stop', { sessionId: sessionId ? String(sessionId) : '' });
      },
      compose: function (request) {
        var req = typeof request === 'string' ? { draft: request } : request || {};
        return call('agent.compose', req);
      },
      logs: function (sessionId, options) {
        var args = { sessionId: sessionId ? String(sessionId) : '' };
        if (options && typeof options.afterSeq === 'number') args.afterSeq = options.afterSeq;
        return call('agent.logs', args);
      },
      onEvent: subscribeAgentEvents,
      onState: subscribeAgentState,
      onDefaults: subscribeAgentDefaults,
    },
    // Project-scoped Deck configuration parameters declared in `deck.json` `params`.
    params: {
      schema: function () {
        return call('params.schema');
      },
      get: function () {
        return call('params.get');
      },
      set: function (patch) {
        return call('params.set', { patch: patch && typeof patch === 'object' ? patch : {} });
      },
      reset: function () {
        return call('params.reset');
      },
      onChange: subscribeParamsChanged,
    },
    // Local SQLite database (`deck.json` `permissions: ["db"]`).
    db: {
      query: function (sql, params) {
        var args = { sql: sql ? String(sql) : '' };
        if (Array.isArray(params)) args.params = params;
        return call('db.query', args);
      },
      exec: function (sql, params) {
        var args = { sql: sql ? String(sql) : '' };
        if (Array.isArray(params)) args.params = params;
        return call('db.exec', args);
      },
    },
    // Zero-SQL JSON KV document store backed by the Deck's SQLite DB (`permissions: ["db"]`).
    store: {
      get: function (collectionOrKey, keyOrOptions) {
        var args =
          typeof keyOrOptions === 'string'
            ? { collection: String(collectionOrKey || ''), key: keyOrOptions }
            : {
                key: String(collectionOrKey || ''),
                collection: keyOrOptions && keyOrOptions.collection ? String(keyOrOptions.collection) : undefined,
              };
        return call('store.get', args).then(function (res) {
          return res && res.entry ? res.entry.value : null;
        });
      },
      getEntry: function (collectionOrKey, keyOrOptions) {
        var args =
          typeof keyOrOptions === 'string'
            ? { collection: String(collectionOrKey || ''), key: keyOrOptions }
            : {
                key: String(collectionOrKey || ''),
                collection: keyOrOptions && keyOrOptions.collection ? String(keyOrOptions.collection) : undefined,
              };
        return call('store.get', args).then(function (res) {
          return res && res.entry ? res.entry : null;
        });
      },
      put: function (a, b, c) {
        var hasCollectionArg = arguments.length >= 3 && typeof a === 'string' && typeof b === 'string';
        var args = hasCollectionArg
          ? { collection: a, key: b, value: c }
          : {
              key: String(a || ''),
              value: b,
              collection: c && c.collection ? String(c.collection) : undefined,
            };
        return call('store.put', args);
      },
      list: function (options) {
        var opts = typeof options === 'string' ? { collection: options } : options || {};
        return call('store.list', opts).then(function (res) {
          return res && Array.isArray(res.entries) ? res.entries : [];
        });
      },
      delete: function (collectionOrKey, keyOrOptions) {
        var args =
          typeof keyOrOptions === 'string'
            ? { collection: String(collectionOrKey || ''), key: keyOrOptions }
            : {
                key: String(collectionOrKey || ''),
                collection: keyOrOptions && keyOrOptions.collection ? String(keyOrOptions.collection) : undefined,
              };
        return call('store.delete', args);
      },
    },
    // Scoped Worktree file access (`permissions: ["files"]`) and file upload/picker (`permissions: ["upload"]`).
    files: {
      list: function (dir) {
        var args = typeof dir === 'string' && dir ? { dir: dir } : {};
        return call('files.list', args).then(function (res) {
          return res && Array.isArray(res.entries) ? res.entries : [];
        });
      },
      read: function (path, options) {
        var args = { path: path ? String(path) : '' };
        if (options && (options.encoding === 'utf8' || options.encoding === 'base64')) {
          args.encoding = options.encoding;
        }
        if (options && typeof options.maxBytes === 'number') args.maxBytes = options.maxBytes;
        return call('files.read', args);
      },
      write: function (path, content, options) {
        var args = {
          path: path ? String(path) : '',
          content: content == null ? '' : String(content),
        };
        if (options && (options.encoding === 'utf8' || options.encoding === 'base64')) {
          args.encoding = options.encoding;
        }
        if (options && typeof options.append === 'boolean') args.append = options.append;
        return call('files.write', args);
      },
      upload: uploadFile,
      uploadFile: uploadFile,
      pick: function (options) {
        return call('files.pick', options || {}).then(function (res) {
          return res && Array.isArray(res.files) ? res.files : [];
        });
      },
      delete: function (path) {
        return call('files.delete', { path: path ? String(path) : '' });
      },
      rename: function (from, to, options) {
        var args = {
          from: from ? String(from) : '',
          to: to ? String(to) : '',
        };
        if (options && typeof options.overwrite === 'boolean') args.overwrite = options.overwrite;
        return call('files.rename', args);
      },
      saveAs: function (filename, sourceOrOptions, options) {
        var opts = {};
        var source = sourceOrOptions;
        if (
          sourceOrOptions &&
          typeof sourceOrOptions === 'object' &&
          !(sourceOrOptions instanceof Uint8Array) &&
          !(typeof ArrayBuffer !== 'undefined' && sourceOrOptions instanceof ArrayBuffer) &&
          typeof sourceOrOptions.arrayBuffer !== 'function'
        ) {
          opts = sourceOrOptions;
          source = opts.content;
        } else if (options && typeof options === 'object') {
          opts = options;
        }
        var baseArgs = {};
        if (filename) baseArgs.filename = String(filename);
        if (Array.isArray(opts.accept)) baseArgs.accept = opts.accept;
        if (typeof opts.fromPath === 'string' && opts.fromPath.trim()) {
          baseArgs.fromPath = opts.fromPath.trim();
          return call('files.saveAs', baseArgs);
        }
        if (source === undefined || source === null) {
          return Promise.reject(new Error('files.saveAs expects content or fromPath'));
        }
        if (typeof source === 'string') {
          baseArgs.content = source;
          if (opts.encoding === 'utf8' || opts.encoding === 'base64') baseArgs.encoding = opts.encoding;
          return call('files.saveAs', baseArgs);
        }
        return toUint8Array(source).then(function (bytes) {
          if (!bytes) {
            throw new Error('files.saveAs expects a string, Blob, Uint8Array, ArrayBuffer, or { fromPath }');
          }
          baseArgs.content = bytesToBase64(bytes);
          baseArgs.encoding = 'base64';
          return call('files.saveAs', baseArgs);
        });
      },
    },
    // Scoped local command execution (`permissions: ["exec"]` + `capabilities.exec` allowlist).
    exec: {
      run: function (program, args, options) {
        var payload = {
          program: program ? String(program) : '',
          args: Array.isArray(args) ? args.map(String) : [],
        };
        if (options && typeof options.cwd === 'string' && options.cwd) payload.cwd = options.cwd;
        if (options && typeof options.stdin === 'string') payload.stdin = options.stdin;
        if (options && typeof options.timeoutMs === 'number') payload.timeoutMs = options.timeoutMs;
        return call('exec.run', payload);
      },
    },
    // Allowlisted Lumzel workbench control tools (`permissions: ["lumzel"]` + `capabilities.lumzel`).
    lumzel: {
      call: function (tool, args) {
        return call('lumzel.call', {
          tool: tool ? String(tool) : '',
          args: args && typeof args === 'object' ? args : {},
        });
      },
    },
    // Convenience Worktree helpers backed by `lumzel.call` (`capabilities.lumzel`: worktree_list / worktree_create).
    worktree: {
      list: function (args) {
        return call('lumzel.call', { tool: 'worktree_list', args: args && typeof args === 'object' ? args : {} });
      },
      create: function (args) {
        return call('lumzel.call', { tool: 'worktree_create', args: args && typeof args === 'object' ? args : {} });
      },
    },
    // Convenience Terminal helper backed by `lumzel.call` (`capabilities.lumzel`: terminal_run).
    // Opens Lumzel's built-in terminal after user confirmation, runs `command`, and closes the Deck by default.
    terminal: {
      run: function (command, options) {
        var opts = options && typeof options === 'object' ? options : {};
        var payload = {
          command: command ? String(command) : '',
          appendEnter: opts.appendEnter !== false,
          autoClose: opts.autoClose === true,
          closeDeck: opts.closeDeck !== false,
        };
        if (typeof opts.label === 'string' && opts.label.trim()) payload.label = opts.label.trim();
        return call('lumzel.call', { tool: 'terminal_run', args: payload });
      },
    },
    // Read-only index of the open Worktree's docs: { features, docs }. Needs the files permission.
    docs: {
      index: function () {
        return call('docs.index');
      },
    },
    // HTTP/HTTPS request proxy. Allows http://127.0.0.1 & http://localhost by default, plus `capabilities.fetch`.
    fetch: function (url, init) {
      init = init || {};
      var payload = { url: url, method: init.method || 'GET', body: init.body || '' };
      if (init.headers && typeof init.headers === 'object') payload.headers = init.headers;
      if (typeof init.timeoutMs === 'number') payload.timeoutMs = init.timeoutMs;
      return call('fetch', payload);
    },
    // Opens a Session, Worktree file preview, allowlisted external URL (`permissions: ["open"]`), or Deck Settings.
    ui: {
      open: function (target, options) {
        var payload = {};
        if (typeof target === 'string') {
          if (/^https?:\/\//i.test(target)) payload.url = target;
          else payload.path = target;
          if (options && typeof options.closeDeck === 'boolean') payload.closeDeck = options.closeDeck;
        } else if (target && typeof target === 'object') {
          if (typeof target.url === 'string') payload.url = target.url;
          if (typeof target.path === 'string') payload.path = target.path;
          if (typeof target.sessionId === 'string') payload.sessionId = target.sessionId;
          if (typeof target.closeDeck === 'boolean') payload.closeDeck = target.closeDeck;
        }
        return call('ui.open', payload);
      },
      openSettings: function () {
        return call('ui.openSettings');
      },
      onThemeChange: subscribeThemeChanged,
    },
    // Built-in Deck workflows (`permissions: ["workflow"]`).
    workflow: {
      list: function () {
        return call('workflow.list');
      },
      get: function (workflowId) {
        return call('workflow.get', { workflowId: workflowId ? String(workflowId) : '' });
      },
      run: function (workflowId, inputs, options) {
        var opts = options && typeof options === 'object' ? options : {};
        var payload = {
          workflowId: workflowId ? String(workflowId) : '',
        };
        if (inputs !== undefined && inputs !== null) payload.inputs = inputs;
        if (typeof opts.worktreeId === 'string' && opts.worktreeId.trim()) payload.worktreeId = opts.worktreeId.trim();
        if (typeof opts.provider === 'string' && opts.provider.trim()) payload.provider = opts.provider.trim();
        if (typeof opts.model === 'string' && opts.model.trim()) payload.model = opts.model.trim();
        if (typeof opts.effort === 'string' && opts.effort.trim()) payload.effort = opts.effort.trim();
        if (isPermissionTier(opts.permissions)) payload.permissions = opts.permissions;
        if (typeof opts.loadout === 'string' && opts.loadout.trim()) payload.loadout = opts.loadout.trim();
        return call('workflow.run', payload);
      },
      stop: function (runId) {
        return call('workflow.stop', { runId: runId ? String(runId) : '' });
      },
      getRun: function (runId) {
        return call('workflow.getRun', { runId: runId ? String(runId) : '' });
      },
      retry: function (runId, nodeId) {
        var args = { runId: runId ? String(runId) : '' };
        if (typeof nodeId === 'string' && nodeId.trim()) args.nodeId = nodeId.trim();
        return call('workflow.retry', args);
      },
      retryNode: function (runId, nodeId) {
        return call('workflow.retryNode', {
          runId: runId ? String(runId) : '',
          nodeId: nodeId ? String(nodeId) : '',
        });
      },
      resumeGate: function (runId, nodeId, decision, payload) {
        var args = {
          runId: runId ? String(runId) : '',
          nodeId: nodeId ? String(nodeId) : '',
          decision: decision ? String(decision) : '',
        };
        if (payload !== undefined) args.payload = payload;
        return call('workflow.resumeGate', args);
      },
      subscribe: subscribeWorkflowEvents,
      onEvent: subscribeWorkflowEvents,
    },
    // Standard MCP Apps (JSON-RPC 2.0 `ui/*`) client adapter sharing the unified JSON-RPC 2.0 wire.
    mcp: {
      initialize: function (params) {
        var req = params && typeof params === 'object' ? params : {};
        return rpcCall('ui/initialize', {
          protocolVersion: typeof req.protocolVersion === 'string' ? req.protocolVersion : '2025-11-25',
          appInfo:
            req.appInfo && typeof req.appInfo === 'object' ? req.appInfo : { name: 'Lumzel Deck', version: '1.0.0' },
          appCapabilities: req.appCapabilities && typeof req.appCapabilities === 'object' ? req.appCapabilities : {},
        }).then(function (result) {
          if (result && result.hostContext) {
            var applied = applyHostContext(result.hostContext);
            if (applied) lastKnownTheme = applied;
          }
          return result;
        });
      },
      sendMessage: function (text) {
        var body = text == null ? '' : String(text);
        return rpcCall('ui/message', {
          role: 'user',
          content: [{ type: 'text', text: body }],
        });
      },
      openLink: function (url) {
        return rpcCall('ui/open-link', { url: url == null ? '' : String(url) });
      },
      notifySizeChanged: function (size) {
        var payload = {};
        if (size && typeof size === 'object') {
          if (typeof size.width === 'number' && isFinite(size.width)) payload.width = size.width;
          if (typeof size.height === 'number' && isFinite(size.height)) payload.height = size.height;
        }
        rpcNotify('ui/notifications/size-changed', payload);
      },
      onHostContextChanged: subscribeMcpHostContextChanged,
    },
  };

  function applyCommonSessionAttrs(el, out) {
    var focus = el.hasAttribute('data-deck-focus') ? parseBoolAttr(el.getAttribute('data-deck-focus')) : undefined;
    if (typeof focus === 'boolean') out.focus = focus;
    var closeDeck = el.hasAttribute('data-deck-close-deck')
      ? parseBoolAttr(el.getAttribute('data-deck-close-deck'))
      : undefined;
    if (typeof closeDeck === 'boolean') out.closeDeck = closeDeck;
    var provider = el.getAttribute('data-deck-provider');
    if (provider && provider.trim()) out.provider = provider.trim();
    var model = el.getAttribute('data-deck-model');
    if (model && model.trim()) out.model = model.trim();
    var effort = el.getAttribute('data-deck-effort');
    if (effort && effort.trim()) out.effort = effort.trim();
    var permissions = el.getAttribute('data-deck-permissions');
    if (isPermissionTier(permissions)) out.permissions = permissions;
    var loadout = el.getAttribute('data-deck-loadout');
    if (loadout && loadout.trim()) out.loadout = loadout.trim();
    var plan = el.hasAttribute('data-deck-plan') ? parseBoolAttr(el.getAttribute('data-deck-plan')) : undefined;
    if (typeof plan === 'boolean') out.plan = plan;
  }

  // Declarative Deck action & compose buttons.
  if (window.document && typeof window.document.addEventListener === 'function') {
    window.document.addEventListener('click', function (event) {
      var target = event && event.target;
      if (!target || typeof target.closest !== 'function') return;

      var el = target.closest('[data-deck-prompt], [data-deck-skill], [data-deck-compose]');
      if (!el) return;
      if (el.disabled || el.getAttribute('aria-disabled') === 'true' || el.getAttribute('data-deck-busy') === 'true') {
        return;
      }

      if (typeof el.hasAttribute === 'function' && el.hasAttribute('data-deck-compose')) {
        var rawTarget = el.getAttribute('data-deck-compose');
        var composeReq = {
          target: !rawTarget || rawTarget === 'true' ? 'new' : rawTarget,
        };
        var draft = el.getAttribute('data-deck-draft');
        if (draft !== null && draft !== undefined) composeReq.draft = draft;
        var title = el.getAttribute('data-deck-title');
        if (title && title.trim()) composeReq.title = title.trim();
        var items = [];
        var filePath = el.getAttribute('data-deck-file');
        if (filePath && filePath.trim()) items.push({ kind: 'file', path: filePath.trim() });
        var contextBody = el.getAttribute('data-deck-context');
        if (contextBody) items.push({ kind: 'text', body: contextBody });
        if (items.length) composeReq.items = items;
        applyCommonSessionAttrs(el, composeReq);

        el.setAttribute('data-deck-busy', 'true');
        var wasComposeBtn = 'disabled' in el;
        if (wasComposeBtn) el.disabled = true;
        window.deck.agent.compose(composeReq).then(
          function (res) {
            el.removeAttribute('data-deck-busy');
            if (wasComposeBtn) el.disabled = false;
            if (res && res.sessionId) el.setAttribute('data-deck-session-id', res.sessionId);
            emitDomEvent(el, 'deck:compose', res);
          },
          function (err) {
            el.removeAttribute('data-deck-busy');
            if (wasComposeBtn) el.disabled = false;
            report(err && err.message ? err.message : err, err && err.stack);
          },
        );
        return;
      }

      var token = 'rt' + ++seq;
      var req = {
        prompt: el.getAttribute('data-deck-prompt') || '',
        skill: el.getAttribute('data-deck-skill') || '',
        actionId: el.getAttribute('data-deck-action') || '',
        runToken: token,
      };
      var sessionAttr = el.getAttribute('data-deck-session');
      if (sessionAttr && sessionAttr.trim()) req.sessionId = sessionAttr.trim();
      var waitAttr = el.hasAttribute('data-deck-wait') ? parseBoolAttr(el.getAttribute('data-deck-wait')) : undefined;
      if (typeof waitAttr === 'boolean') req.wait = waitAttr;
      var dedupe = el.getAttribute('data-deck-dedupe');
      if (dedupe === 'running' || dedupe === 'session' || dedupe === 'none') req.dedupe = dedupe;
      var dedupeKey = el.getAttribute('data-deck-dedupe-key');
      if (dedupeKey) req.dedupeKey = dedupeKey;
      applyCommonSessionAttrs(el, req);

      tokenButtons[token] = el;
      el.setAttribute('data-deck-busy', 'true');
      el.setAttribute('data-deck-state', 'running');
      var wasButton = 'disabled' in el;
      if (wasButton) el.disabled = true;
      emitDomEvent(el, 'deck:start', req);

      runAgent(req).then(
        function (result) {
          delete tokenButtons[token];
          el.removeAttribute('data-deck-busy');
          if (wasButton) el.disabled = false;
          var finalState = result && result.status ? String(result.status) : 'done';
          el.setAttribute('data-deck-state', finalState);
          if (result && result.sessionId) el.setAttribute('data-deck-session-id', result.sessionId);
          emitDomEvent(el, finalState === 'error' ? 'deck:error' : 'deck:done', result);
        },
        function (error) {
          delete tokenButtons[token];
          el.removeAttribute('data-deck-busy');
          if (wasButton) el.disabled = false;
          el.setAttribute('data-deck-state', 'error');
          emitDomEvent(el, 'deck:error', { error: error && error.message ? error.message : String(error) });
          report(error && error.message ? error.message : error, error && error.stack);
        },
      );
    });
  }

  // Guard every input/textarea inside Deck iframes against macOS WKWebView PUA function/arrow keys (\uF700-\uF8FF).
  (function installPuaInputGuard() {
    var doc = window.document;
    if (!doc || typeof doc.addEventListener !== 'function') return;
    var puaTest = /[\uF700-\uF8FF]/;
    var puaStrip = /[\uF700-\uF8FF]/g;

    function isTextControl(target) {
      if (!target || !target.tagName) return false;
      var tag = target.tagName.toUpperCase();
      return tag === 'INPUT' || tag === 'TEXTAREA';
    }

    function moveCaret(target, data) {
      if (typeof target.selectionStart !== 'number' || typeof target.selectionEnd !== 'number') return;
      var start = target.selectionStart;
      var end = target.selectionEnd;
      var val = target.value || '';
      var next;
      if (data === '\uF702') {
        next = Math.max(0, start - 1);
      } else if (data === '\uF703') {
        next = Math.min(val.length, end + 1);
      } else if (data === '\uF700') {
        var prevNl = val.lastIndexOf('\n', Math.max(0, start - 1));
        next = prevNl === -1 ? 0 : prevNl;
      } else if (data === '\uF701') {
        var nextNl = val.indexOf('\n', end);
        next = nextNl === -1 ? val.length : nextNl + 1;
      } else if (data === '\uF729') {
        var lineStart = val.lastIndexOf('\n', Math.max(0, start - 1));
        next = lineStart === -1 ? 0 : lineStart + 1;
      } else if (data === '\uF72B') {
        var lineEnd = val.indexOf('\n', end);
        next = lineEnd === -1 ? val.length : lineEnd;
      } else {
        return;
      }
      target.setSelectionRange(next, next);
    }

    function sanitizeValue(target) {
      var raw = target.value;
      if (!raw || !puaTest.test(raw)) return;
      var start = target.selectionStart;
      var end = target.selectionEnd;
      var clean = raw.replace(puaStrip, '');
      if (clean === raw) return;
      target.value = clean;
      if (typeof start === 'number' && typeof end === 'number') {
        var nextStart = raw.slice(0, start).replace(puaStrip, '').length;
        var nextEnd = raw.slice(0, end).replace(puaStrip, '').length;
        target.setSelectionRange(nextStart, nextEnd);
      }
    }

    doc.addEventListener(
      'keydown',
      function (event) {
        if (event.defaultPrevented || !isTextControl(event.target)) return;
        if (event.key && event.key.length === 1 && puaTest.test(event.key)) {
          event.preventDefault();
          moveCaret(event.target, event.key);
        }
      },
      true,
    );
    doc.addEventListener(
      'beforeinput',
      function (event) {
        if (event.defaultPrevented || !isTextControl(event.target)) return;
        var data = event.data;
        if (!data || !puaTest.test(data)) return;
        if (event.cancelable) event.preventDefault();
        moveCaret(event.target, data);
      },
      true,
    );
    doc.addEventListener(
      'input',
      function (event) {
        if (!isTextControl(event.target) || event.isComposing) return;
        sanitizeValue(event.target);
      },
      true,
    );
    doc.addEventListener(
      'compositionend',
      function (event) {
        if (!isTextControl(event.target)) return;
        sanitizeValue(event.target);
      },
      true,
    );
  })();
})(window);
