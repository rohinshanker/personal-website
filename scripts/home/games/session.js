(() => {
  const window = globalThis.window || globalThis;
  const {
    RESULT_PROTOCOL,
    RULES_VERSION,
    REPLAY_VERSION,
    GENERATOR_VERSION,
    SOLITAIRE_HISTORY_LIMIT,
    SOLITAIRE_LAYOUT_COUNT,
    GAME_RULE_LIMITS,
    GameRuleError,
    assertInteger,
    canonicalJson,
    cloneState,
  } = window.homeGameRules;

  const replayHash = async (inputs) => {
    const bytes = new TextEncoder().encode(canonicalJson(inputs));
    const digest = await (window.crypto || globalThis.crypto).subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(
      "",
    );
  };

  const normalizeIssuedTiming = (timing) => {
    if (!timing || !["ready", "running", "paused", "finished"].includes(timing.phase)) {
      throw new GameRuleError("invalid-response", "Invalid game timing acknowledgment");
    }
    return {
      revision: assertInteger(timing.revision, 0, 1_000_000, "timing revision"),
      phase: timing.phase,
      elapsedMs: assertInteger(timing.elapsedMs, 0, 6 * 60 * 60 * 1000, "elapsed time"),
    };
  };

  const normalizeIssuedGame = (raw, game, config) => {
    const descriptor = cloneState(raw);
    if (
      !descriptor ||
      descriptor.game !== game ||
      !/^[a-z0-9-]{8,80}$/.test(descriptor.id || "") ||
      descriptor.gameId !== descriptor.id ||
      typeof descriptor.token !== "string" ||
      !descriptor.token ||
      descriptor.resultProtocol !== RESULT_PROTOCOL ||
      descriptor.rulesVersion !== RULES_VERSION ||
      descriptor.replayVersion !== REPLAY_VERSION ||
      descriptor.generatorVersion !== GENERATOR_VERSION ||
      !/^[a-f0-9]{64}$/.test(descriptor.initialCommitment || "") ||
      !Number.isFinite(Date.parse(descriptor.expiresAt)) ||
      canonicalJson(descriptor.config) !== canonicalJson(config) ||
      !descriptor.initial ||
      typeof descriptor.initial !== "object"
    ) {
      throw new GameRuleError("invalid-response", "Invalid server-issued game");
    }
    descriptor.timing = normalizeIssuedTiming(descriptor.timing);
    const limits = descriptor.limits || {};
    descriptor.limits = {
      inputs: assertInteger(limits.inputs, 1, GAME_RULE_LIMITS[game].inputs, "input limit"),
      work: assertInteger(limits.work, 1, GAME_RULE_LIMITS[game].work, "work limit"),
      ticks: assertInteger(limits.ticks, 0, GAME_RULE_LIMITS[game].ticks, "tick limit"),
      bytes: assertInteger(limits.bytes, 1, GAME_RULE_LIMITS[game].bytes, "body limit"),
      continuations:
        limits.continuations === undefined
          ? 1
          : assertInteger(limits.continuations, 1, 8192, "continuation limit"),
    };
    return descriptor;
  };

  // A lost connection, a timeout, a server error, or 408/425/429 may succeed
  // on an identical retry. The Worker makes exact timing and finish retries
  // idempotent; every other refusal is final.
  const TRANSIENT_HTTP_STATUSES = Object.freeze([408, 425, 429]);

  const isTransientRequestFailure = (error) => {
    if (!error || error instanceof GameRuleError) return false;
    if (["unconfigured", "offline"].includes(error.code)) return false;
    const status = Number(error.status) || 0;
    return status === 0 || status >= 500 || TRANSIENT_HTTP_STATUSES.includes(status);
  };

  // The Worker freezes a finish time when /finish first arrives, so the first
  // retries are quick; later ones back off. No retry starts after the budget.
  const REQUEST_RETRY_DELAYS_MS = Object.freeze([250, 1000, 3000, 8000]);

  const REQUEST_RETRY_BUDGET_MS = 30_000;

  // The Worker starts or restarts a clock when a resume arrives, and play made
  // before it arrives goes uncharged. So no send of a resume, first or retried,
  // starts later than this after play resumed; pause, finish and continuation
  // only ever charge more.
  const RESUME_RETRY_BUDGET_MS = 2_000;

  // A board start may take this long to connect, preflight and retry before
  // the board plays local-only: past the three seconds a slow mobile
  // connection needs, and within the ten seconds a waiting player tolerates.
  const ISSUE_BUDGET_MS = 10_000;

  // Elapsed-time limits run on the page's monotonic clock, which a change to
  // the system time cannot move; session expiry stays on wall time.
  const monotonicNow = () => (window.performance || globalThis.performance).now();

  const waitFor = (delayMs, signal) =>
    new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        signal?.removeEventListener?.("abort", done);
        resolve();
      };
      const timer = setTimeout(done, delayMs);
      signal?.addEventListener?.("abort", done, { once: true });
    });

  /**
   * Sends one request until it succeeds or fails for good. A retry waits at
   * least the Worker's `retryAfterMs`; a wait that would end past the budget,
   * an aborted signal or a false `canContinue()` ends the attempts with the
   * last error. No send starts after `sendBy` (a `monotonicNow()` time),
   * checked before every send, however late a retry timer runs.
   */
  const sendWithRetries = async (
    send,
    {
      signal = null,
      canContinue = () => true,
      budgetMs = REQUEST_RETRY_BUDGET_MS,
      spentMs,
      sendBy = Number.POSITIVE_INFINITY,
    } = {},
  ) => {
    const startedAt = monotonicNow();
    const spent = spentMs || (() => monotonicNow() - startedAt);
    let lastError = null;
    for (let attempt = 0; ; attempt += 1) {
      if (monotonicNow() > sendBy) {
        throw lastError || new GameRuleError("request-timeout", "The request was not sent in time");
      }
      try {
        return await send();
      } catch (error) {
        const delay = Math.max(
          REQUEST_RETRY_DELAYS_MS[attempt] ?? Number.POSITIVE_INFINITY,
          Number(error?.retryAfterMs) || 0,
        );
        if (
          !isTransientRequestFailure(error) ||
          signal?.aborted ||
          !canContinue() ||
          spent() + delay > budgetMs ||
          monotonicNow() + delay > sendBy
        ) {
          throw error;
        }
        await waitFor(delay, signal);
        if (signal?.aborted || !canContinue()) throw error;
        lastError = error;
      }
    }
  };

  const assertProgressReceipt = (progress) => {
    if (
      !/^[a-z0-9-]{8,80}$/.test(progress.id || "") ||
      typeof progress.token !== "string" ||
      !progress.token ||
      progress.token.length > 2048
    ) {
      throw new GameRuleError("invalid-response", "Invalid verification progress receipt");
    }
  };

  // Browsers cap the bodies of all in-flight keepalive requests at 64 KiB;
  // this leaves room for a small timing request beside a finish.
  const KEEPALIVE_BODY_LIMIT_BYTES = 60 * 1024;

  /**
   * Sends a built finish payload through its continuations to the receipt.
   * Takes only what a stored verification keeps, so a later page can resume it.
   * The Worker binds a job to the exact body text, so the body is sent in
   * canonical key order: the same content always sends the same bytes, from
   * the live page or from storage. The finish is sent with keepalive when it
   * fits, so it can still arrive, and freeze the finish time, after the page
   * closes. `onAcknowledged()` runs once the Worker has answered the finish.
   */
  const finishIssuedGame = async ({
    game,
    request,
    sessionId,
    expiresAt,
    continuationLimit,
    payload,
    onAcknowledged,
  }) => {
    const canContinue = () => Date.parse(expiresAt) > Date.now();
    const send = (path, body, options) =>
      sendWithRetries(() => request(path, body, options), { canContinue });
    const body = cloneState(payload);
    const keepalive =
      new TextEncoder().encode(JSON.stringify(body)).byteLength <= KEEPALIVE_BODY_LIMIT_BYTES;
    let response = await send(`/sessions/${sessionId}/finish`, body, { keepalive });
    onAcknowledged?.();
    let continuations = 0;
    while (response.progress) {
      const progress = response.progress;
      assertProgressReceipt(progress);
      if (++continuations > continuationLimit) {
        throw new GameRuleError("replay-limit", "Game verification continuation limit exceeded");
      }
      response = await send(`/sessions/${sessionId}/finish/continue`, {
        session: body.session,
        progress: { id: progress.id, token: progress.token },
      });
    }
    const completion = cloneState(response.completion);
    if (
      !completion ||
      typeof completion.id !== "string" ||
      typeof completion.token !== "string" ||
      !completion.id ||
      !completion.token ||
      completion.expiresAt !== expiresAt ||
      completion.event?.id !== body.eventId ||
      completion.event?.game !== game ||
      !Number.isSafeInteger(completion.event.metric) ||
      completion.event.metric < 0
    ) {
      throw new GameRuleError("invalid-response", "Invalid game completion receipt");
    }
    assertInteger(completion.elapsedMs, 0, 6 * 60 * 60 * 1000, "finished time");
    return completion;
  };

  /**
   * One controller's issued game. Explicit request injection keeps authentication,
   * HTTP errors and local recording with Game Stats; this owner keeps the replay.
   */
  const createGameSession = ({
    game,
    getState,
    request,
    buildVersion,
    reportFailure,
    readLayouts,
    writeLayouts,
    reportReservationUsed,
  }) => {
    if (
      !GAME_RULE_LIMITS[game] ||
      typeof getState !== "function" ||
      typeof request !== "function"
    ) {
      throw new TypeError("Game sessions require a game, state getter and request adapter");
    }
    let current = null;
    let sequence = 0;
    let nextDeal = null;
    let history = [];
    let memoryOnly = false;

    const validLayout = (id) => Number.isInteger(id) && id >= 0 && id < SOLITAIRE_LAYOUT_COUNT;
    const recentLayouts = () => {
      const saved = memoryOnly ? null : readLayouts?.();
      if (Array.isArray(saved)) {
        history = [...new Set(saved.slice(-SOLITAIRE_HISTORY_LIMIT).filter(validLayout))];
      }
      return history;
    };
    const rememberLayout = (entry) => {
      const id = entry.descriptor?.solitaireLayout;
      if (game !== "solitaire" || entry.remembered || !validLayout(id)) return;
      entry.remembered = true;
      history = [...recentLayouts().filter((other) => other !== id), id].slice(
        -SOLITAIRE_HISTORY_LIMIT,
      );
      if (!writeLayouts?.(history)) memoryOnly = true;
    };

    const active = (entry) => current === entry && getState()?.statsSession === entry.key;
    const proof = (entry) => ({ id: entry.descriptor.id, token: entry.descriptor.token });
    const expired = (entry) => Date.parse(entry.descriptor.expiresAt) <= Date.now();
    /** `stage` tells the reporter whether the game ever started verified. */
    const fail = (entry, error, stage = "") => {
      entry.eligible = false;
      entry.error = error;
      if (active(entry)) reportFailure?.(error, { stage });
    };
    const detach = () => {
      nextDeal?.controller.abort();
      nextDeal = null;
      if (current) current.controller.abort();
      current = null;
      const state = getState();
      if (state) state.statsSession = "";
    };
    const makeEntry = () => {
      const state = getState();
      if (!state || typeof state !== "object") throw new TypeError("Game state is unavailable");
      const entry = {
        key: `${game}-issued-${++sequence}`,
        descriptor: null,
        inputs: [],
        bufferedInputs: [],
        eligible: true,
        controller: new AbortController(),
        pending: null,
        timingQueue: Promise.resolve(),
        error: null,
        claimed: false,
        pausedInputCount: null,
        // Each requested pause holds later inputs out of the prefix it
        // describes: {epoch, index} marks where its held inputs begin.
        pauseEpoch: 0,
        pauseMarks: [],
      };
      current = entry;
      state.statsSession = entry.key;
      return entry;
    };
    const append = (entry, action) => {
      const maximum = entry.descriptor.limits.inputs;
      if (entry.inputs.length >= maximum) {
        fail(entry, new GameRuleError("replay-limit", "Game replay input limit exceeded"));
        return false;
      }
      entry.inputs.push({ ...action, seq: entry.inputs.length + 1 });
      return true;
    };

    /** Appends held inputs up to the next unreleased pause, once timing runs. */
    const releaseHeldInputs = (entry) => {
      if (entry.descriptor?.timing.phase !== "running") return;
      const count = entry.pauseMarks.length
        ? entry.pauseMarks[0].index
        : entry.bufferedInputs.length;
      for (const mark of entry.pauseMarks) mark.index -= count;
      for (const input of entry.bufferedInputs.splice(0, count)) if (!append(entry, input)) break;
    };

    /**
     * Asks for the issued game, retrying transient failures. A board waits for
     * its deal, so the start is bounded by ISSUE_BUDGET_MS of connecting and
     * retrying; time the Worker spends asking the page to wait for a release
     * (the adapter's `onReleaseWait`) is not charged. Snake keeps only the
     * retry bound, as before. A `prefetch` reserves the next deal behind the
     * game in play, so it is one quiet attempt: no retry, no release wait.
     */
    const requestInitial = async (controller, payload, prefetch = false) => {
      const signal = controller.signal;
      const bounded = game !== "snake";
      let charged = 0;
      let since = monotonicNow();
      let waiting = false;
      let timer = null;
      let expire = null;
      const spentMs = () => charged + (waiting ? 0 : monotonicNow() - since);
      const deadline = new Promise((_, reject) => {
        expire = () => {
          controller.abort();
          reject(new GameRuleError("request-timeout", "The board request timed out"));
        };
      });
      const arm = () => {
        if (bounded) timer = setTimeout(expire, Math.max(0, ISSUE_BUDGET_MS - spentMs()));
      };
      const onReleaseWait = (isWaiting) => {
        if (isWaiting === waiting) return;
        if (isWaiting) {
          charged = spentMs();
          clearTimeout(timer);
        } else {
          since = monotonicNow();
          arm();
        }
        waiting = isWaiting;
      };
      arm();
      try {
        const send = () => request("/sessions", payload, { signal, onReleaseWait, prefetch });
        const response = prefetch
          ? send()
          : sendWithRetries(send, { signal, budgetMs: ISSUE_BUDGET_MS, spentMs });
        return await (bounded ? Promise.race([response, deadline]) : response);
      } finally {
        clearTimeout(timer);
      }
    };

    const fetchDescriptor = async (controller, config, firstCell, prefetch = false) => {
      const recent = game === "solitaire" ? recentLayouts() : [];
      const payload = {
        game,
        config,
        buildVersion,
        resultProtocol: RESULT_PROTOCOL,
        rulesVersion: RULES_VERSION,
        replayVersion: REPLAY_VERSION,
        generatorVersion: GENERATOR_VERSION,
        ...(firstCell === undefined ? {} : { firstCell }),
        ...(recent.length ? { recentSolitaireLayouts: recent } : {}),
      };
      const response = await requestInitial(controller, payload, prefetch);
      const descriptor = normalizeIssuedGame(response, game, config);
      if ((await replayHash(descriptor.initial)) !== descriptor.initialCommitment) {
        throw new GameRuleError("invalid-response", "Issued game commitment does not match");
      }
      if (descriptor.timing.phase !== "ready" || descriptor.timing.revision !== 0) {
        throw new GameRuleError("invalid-response", "Issued game has already started");
      }
      return descriptor;
    };

    // A reservation has no session key, replay or running clock. Only a displayed
    // deal with a catalog ID can request one, once, after its first legal input.
    const prepareNextDeal = (entry) => {
      if (game !== "solitaire" || !entry.remembered || entry.prefetched) return;
      entry.prefetched = true;
      const controller = new AbortController();
      const pending = fetchDescriptor(controller, entry.descriptor.config, undefined, true);
      nextDeal = { controller, pending };
      pending.catch(() => {
        if (nextDeal?.pending === pending) nextDeal = null;
      });
    };

    const issueGame = async (config, { firstCell } = {}) => {
      const prepared = nextDeal;
      nextDeal = null;
      detach();
      const entry = makeEntry();
      const normalizedConfig = cloneState(config);
      entry.pending = (async () => {
        try {
          let descriptor;
          if (prepared) {
            entry.controller = prepared.controller;
            descriptor = await prepared.pending;
            if (!active(entry)) return null;
            // Another tab may have played this layout since we reserved it.
            if (
              Date.parse(descriptor.expiresAt) <= Date.now() + 60_000 ||
              recentLayouts().includes(descriptor.solitaireLayout) ||
              canonicalJson(descriptor.config) !== canonicalJson(normalizedConfig)
            ) {
              descriptor = null;
            }
          }
          const reserved = Boolean(descriptor);
          descriptor ??= await fetchDescriptor(entry.controller, normalizedConfig, firstCell);
          if (!active(entry) && !entry.claimed) return null;
          if (expired({ descriptor }))
            throw new GameRuleError("session-expired", "Game session expired");
          entry.descriptor = descriptor;
          if (entry.bufferedInputs.length > descriptor.limits.inputs) {
            throw new GameRuleError("replay-limit", "Game replay input limit exceeded");
          }
          // A reserved deal starts verified without a request of its own to say so.
          if (reserved) reportReservationUsed?.();
          return cloneState({ ...descriptor, sessionKey: entry.key });
        } catch (error) {
          if (active(entry) || entry.claimed) fail(entry, error, "issue");
          return null;
        }
      })();
      return entry.pending;
    };

    const recordInput = (action) => {
      const entry = current;
      if (!entry || !entry.eligible) return false;
      if (!active(entry)) {
        fail(entry, new GameRuleError("session-unavailable", "Game state lost its issued session"));
        return false;
      }
      const input = cloneState(action);
      if (!input || Array.isArray(input) || typeof input.op !== "string" || "seq" in input) {
        throw new GameRuleError(
          "invalid-input",
          "Replay actions require an operation without a sequence",
        );
      }
      if (
        entry.descriptor?.timing.phase !== "running" ||
        entry.pauseMarks.length ||
        entry.bufferedInputs.length
      ) {
        const maximum = entry.descriptor?.limits.inputs || GAME_RULE_LIMITS[game].inputs;
        if (entry.inputs.length + entry.bufferedInputs.length >= maximum) {
          fail(entry, new GameRuleError("replay-limit", "Game replay input limit exceeded"));
          return false;
        }
        entry.bufferedInputs.push(input);
        prepareNextDeal(entry);
        return true;
      }
      if (!append(entry, input)) return false;
      prepareNextDeal(entry);
      return true;
    };

    /**
     * Sends one timing boundary for an entry. A pause runs with the epoch it
     * was requested at; a resume releases every pause requested before it and
     * is not sent once RESUME_RETRY_BUDGET_MS has passed since `requestedAt`,
     * the `monotonicNow()` reading taken when it was requested, however long
     * the issue, the queue or a retry took.
     */
    const runTiming = async (entry, operation, epoch, requestedAt = monotonicNow()) => {
      await entry.pending;
      if (!entry.descriptor || !entry.eligible || (!active(entry) && !entry.claimed)) return null;
      const skipPause = () => {
        entry.pauseMarks = entry.pauseMarks.filter((mark) => mark.epoch !== epoch);
        releaseHeldInputs(entry);
      };
      // A completion owns the terminal prefix; an unsent pause must not replace it.
      if (operation === "pause" && entry.claimed) {
        skipPause();
        return null;
      }
      try {
        if (expired(entry)) throw new GameRuleError("session-expired", "Game session expired");
        const timing = entry.descriptor.timing;
        if (operation === "pause" && timing.phase !== "running") {
          skipPause();
          return cloneState(timing);
        }
        if (operation === "resume" && timing.phase === "running") {
          entry.pauseMarks = entry.pauseMarks.filter((mark) => mark.epoch > epoch);
          releaseHeldInputs(entry);
          return cloneState(timing);
        }
        const inputCount = entry.inputs.length;
        const body = {
          session: proof(entry),
          operation,
          expectedRevision: timing.revision,
          inputCount,
          inputHash: await replayHash(entry.inputs),
        };
        const signal = entry.controller.signal;
        const response = await sendWithRetries(
          () =>
            request(`/sessions/${entry.descriptor.id}/timing`, body, {
              signal,
              keepalive: operation === "pause",
            }),
          {
            signal,
            canContinue: () => entry.eligible && !expired(entry),
            sendBy:
              operation === "resume"
                ? requestedAt + RESUME_RETRY_BUDGET_MS
                : Number.POSITIVE_INFINITY,
          },
        );
        const next = normalizeIssuedTiming(response.timing);
        if (
          next.revision <= timing.revision ||
          next.phase !== (operation === "pause" ? "paused" : "running")
        ) {
          throw new GameRuleError("invalid-response", "Game timing acknowledgment is out of order");
        }
        entry.descriptor.timing = next;
        entry.pausedInputCount = operation === "pause" ? inputCount : null;
        if (operation === "resume") {
          entry.pauseMarks = entry.pauseMarks.filter((mark) => mark.epoch > epoch);
          releaseHeldInputs(entry);
        }
        return cloneState(next);
      } catch (error) {
        fail(entry, error, "timing");
        return null;
      }
    };

    const changeTiming = (operation) => {
      const entry = current;
      if (!entry || !active(entry) || !entry.eligible) return Promise.resolve(null);
      if (operation === "resume") rememberLayout(entry);
      // Marked now, not when the request leaves: an input recorded while this
      // pause waits in the queue or is in flight must not join its prefix.
      if (operation === "pause") {
        entry.pauseEpoch += 1;
        entry.pauseMarks.push({ epoch: entry.pauseEpoch, index: entry.bufferedInputs.length });
      }
      const epoch = entry.pauseEpoch;
      const requestedAt = monotonicNow();
      entry.timingQueue = entry.timingQueue.then(() =>
        runTiming(entry, operation, epoch, requestedAt),
      );
      return entry.timingQueue;
    };

    const exportGame = () => {
      if (!current?.descriptor || !active(current) || !current.eligible) return null;
      return cloneState({
        descriptor: current.descriptor,
        inputs: current.inputs,
        bufferedInputs: current.bufferedInputs,
        eligible: current.eligible,
      });
    };

    /**
     * Sends one request of a restore, retrying a transient failure until the
     * saved game is replaced, dropped or expired. Neither request can gain the
     * player time: a restore changes nothing on the server.
     */
    const sendRestoreRequest = (entry, candidate, action, body) => {
      const signal = entry.controller.signal;
      return sendWithRetries(
        () => request(`/sessions/${candidate.id}/${action}`, body, { signal }),
        { signal, canContinue: () => active(entry) && !expired({ descriptor: candidate }) },
      );
    };

    /**
     * A save written while the clock ran says the server never acknowledged the
     * leaving pause: the page crashed, was force-quit or lost its network. The
     * pause is sent now, with the saved revision and prefix, so the server charges
     * everything since its last acknowledgment, the time away included. The
     * browser claims no time of its own. A leaving pause that did arrive carried
     * the same evidence, so the server answers this one by replaying it.
     *
     * Another live page may still be playing that save, and a pause from here
     * would end its run. So the pause waits for `saved.claimSession`, the caller's
     * proof that no other page owns the session; without one it is never sent and
     * the restore is refused as before.
     *
     * Retried like any pause: the server replays an exact repeat, and one that
     * arrives later only charges more.
     */
    const sendLatePause = async (entry, candidate, inputs, inputHash) => {
      const body = {
        session: { id: candidate.id, token: candidate.token },
        operation: "pause",
        expectedRevision: candidate.timing.revision,
        inputCount: inputs.length,
        inputHash,
      };
      const response = await sendRestoreRequest(entry, candidate, "timing", body);
      const timing = normalizeIssuedTiming(response?.timing);
      if (timing.phase !== "paused" || timing.revision <= candidate.timing.revision) {
        throw new GameRuleError("invalid-response", "Late pause acknowledgment is out of order");
      }
    };

    const restoreGame = async (saved) => {
      detach();
      if (saved?.eligible !== true || !saved.descriptor || !Array.isArray(saved.inputs))
        return null;
      const entry = makeEntry();
      entry.pending = (async () => {
        try {
          const candidate = normalizeIssuedGame(saved.descriptor, game, saved.descriptor.config);
          if (saved.inputs.length > candidate.limits.inputs || expired({ descriptor: candidate })) {
            throw new GameRuleError("session-expired", "Saved game is no longer eligible");
          }
          const inputs = cloneState(saved.inputs);
          inputs.forEach((input, index) => {
            if (input.seq !== index + 1 || typeof input.op !== "string") {
              throw new GameRuleError("invalid-input", "Saved replay is out of order");
            }
          });
          const inputHash = await replayHash(inputs);
          if (
            candidate.timing.phase === "running" &&
            typeof saved.claimSession === "function" &&
            (await saved.claimSession()) === true
          ) {
            await sendLatePause(entry, candidate, inputs, inputHash);
          }
          const response = await sendRestoreRequest(entry, candidate, "restore", {
            session: { id: candidate.id, token: candidate.token },
            inputCount: inputs.length,
            inputHash,
          });
          if (!active(entry)) return null;
          const descriptor = normalizeIssuedGame(response, game, candidate.config);
          if (
            descriptor.id !== candidate.id ||
            descriptor.token !== candidate.token ||
            descriptor.expiresAt !== candidate.expiresAt ||
            descriptor.initialCommitment !== candidate.initialCommitment ||
            (await replayHash(descriptor.initial)) !== descriptor.initialCommitment ||
            !["ready", "paused"].includes(descriptor.timing.phase)
          ) {
            throw new GameRuleError("invalid-response", "Saved game timing cannot be restored");
          }
          entry.descriptor = descriptor;
          entry.inputs = inputs;
          entry.pausedInputCount = descriptor.timing.phase === "paused" ? inputs.length : null;
          const bufferedInputs = saved.bufferedInputs || [];
          if (
            !Array.isArray(bufferedInputs) ||
            bufferedInputs.some(
              (input) =>
                !input || Array.isArray(input) || typeof input.op !== "string" || "seq" in input,
            )
          )
            throw new GameRuleError("invalid-input", "Saved buffered inputs are invalid");
          entry.bufferedInputs = cloneState(bufferedInputs);
          if (entry.inputs.length + entry.bufferedInputs.length > descriptor.limits.inputs) {
            throw new GameRuleError("replay-limit", "Saved replay input limit exceeded");
          }
          return cloneState({ ...descriptor, inputs, sessionKey: entry.key });
        } catch (error) {
          if (active(entry)) fail(entry, error);
          return null;
        }
      })();
      return entry.pending;
    };

    /** Removes ownership immediately; resets cannot abort the claimed finish. */
    const claimCompletion = () => {
      const entry = current;
      if (!entry || !active(entry)) return null;
      current = null;
      entry.claimed = true;
      getState().statsSession = "";
      let finishPromise = null;
      let finishIdentity = null;
      return Object.freeze({
        descriptor: entry.descriptor ? cloneState(entry.descriptor) : null,
        /**
         * `onRequest(verification)` receives what finishIssuedGame needs to
         * resume this finish, just before the first request leaves, and
         * `onAcknowledged()` runs once the Worker has answered it.
         */
        finish(eventId, { terminalTick, onRequest, onAcknowledged } = {}) {
          const identity = canonicalJson({
            eventId,
            ...(terminalTick === undefined ? {} : { terminalTick }),
          });
          if (finishPromise) {
            if (identity !== finishIdentity) {
              throw new GameRuleError(
                "completion-conflict",
                "A claimed game cannot record a different result",
              );
            }
            return finishPromise;
          }
          finishIdentity = identity;
          const resumeRequestedAt = monotonicNow();
          finishPromise = (async () => {
            await entry.pending;
            await entry.timingQueue;
            // Inputs held behind an acknowledged pause need the resume the
            // player's next move would have sent before they can finish.
            if (
              entry.descriptor?.timing.phase === "paused" &&
              entry.bufferedInputs.length &&
              entry.eligible
            ) {
              await runTiming(entry, "resume", entry.pauseEpoch, resumeRequestedAt);
            }
            if (!entry.descriptor || !entry.eligible || entry.error) {
              throw (
                entry.error ||
                new GameRuleError("session-unavailable", "No issued game is available")
              );
            }
            if (expired(entry)) throw new GameRuleError("session-expired", "Game session expired");
            const timingPhase = entry.descriptor.timing.phase;
            const terminalPause =
              timingPhase === "paused" && entry.pausedInputCount === entry.inputs.length;
            if ((timingPhase !== "running" && !terminalPause) || entry.bufferedInputs.length) {
              throw new GameRuleError("timing-unavailable", "Game timing was not acknowledged");
            }
            const payload = {
              eventId,
              session: proof(entry),
              gameId: entry.descriptor.gameId,
              rulesVersion: RULES_VERSION,
              replayVersion: REPLAY_VERSION,
              inputs: cloneState(entry.inputs),
              timingRevision: entry.descriptor.timing.revision,
              ...(terminalTick === undefined ? {} : { terminalTick }),
            };
            if (
              new TextEncoder().encode(canonicalJson(payload)).byteLength >
              entry.descriptor.limits.bytes
            ) {
              throw new GameRuleError("replay-limit", "Game replay body limit exceeded");
            }
            const verification = cloneState({
              sessionId: entry.descriptor.id,
              expiresAt: entry.descriptor.expiresAt,
              continuationLimit: entry.descriptor.limits.continuations,
              payload,
            });
            onRequest?.(cloneState(verification));
            return finishIssuedGame({ game, request, ...verification, onAcknowledged });
          })();
          return finishPromise;
        },
      });
    };

    return Object.freeze({
      issueGame,
      recordInput,
      pauseGame: () => changeTiming("pause"),
      resumeGame: () => changeTiming("resume"),
      exportGame,
      restoreGame,
      claimCompletion,
      dropSession: detach,
      hasIssuedGame: () => Boolean(current?.descriptor && current.eligible && active(current)),
    });
  };

  window.homeGameSession = Object.freeze({
    isTransientRequestFailure,
    finishIssuedGame,
    replayHash,
    normalizeIssuedTiming,
    normalizeIssuedGame,
    createGameSession,
  });
})();
