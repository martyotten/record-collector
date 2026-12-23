// Record Collector: the whole page. No framework and no build step.
// Every call goes to this site's own /api, which holds the Anthropic key
// server-side; nothing secret is ever in the browser.
"use strict";

(() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const state = { records: [], wishlist: [] };
  const openArtists = new Set(); // artist rows the collector has opened

  let version = 0; // raised by every change and reload, so an older reload is ignored
  let saving = 0; // changes under way

  // ---------- API ----------

  async function api(path, options = {}) {
    if (!options.method || !/^(records|wishlist)\b/.test(path)) return request(path, options);
    saving++;
    try {
      return await request(path, options);
    } finally {
      saving--;
      version++;
    }
  }

  // signIn: false reports a lost sign-in as an error instead of leaving the page.
  async function request(path, { method = "GET", body, signIn = true } = {}) {
    const res = await fetch(`/api/${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      credentials: "same-origin",
    });
    if (res.status === 401 && signIn) {
      location.href = "/.auth/login/aad?post_login_redirect_uri=" + encodeURIComponent(location.pathname);
      throw new Error("Please sign in.");
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* empty body */
    }
    if (!res.ok) {
      const err = new Error((data && data.error) || `Request failed (${res.status}).`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function setStatus(el, text, isError = false) {
    el.textContent = text || "";
    el.classList.toggle("error", !!isError);
  }

  // ---------- Images ----------

  // Shrinks a photo in the browser before upload: faster on a phone
  // connection, cheaper for Claude, and small enough to store.
  function resizeImage(file, maxSide) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("That file couldn't be read as a photo."));
      };
      img.src = url;
    });
  }

  const coverSrc = (r) => (r.hasCover ? `/api/covers/${encodeURIComponent(r.id)}?v=${encodeURIComponent(r.updatedAt || "")}` : "");

  // ---------- Tabs ----------

  function showTab(name) {
    for (const b of $$(".tabs [role=tab]")) b.setAttribute("aria-selected", String(b.dataset.tab === name));
    for (const s of $$(".tab")) s.hidden = s.id !== `tab-${name}`;
    if (name === "shop") $("#shop-empty-warning").hidden = state.records.length > 0;
    history.replaceState(null, "", `#${name}`);
  }

  // ---------- Review form (Scan, Add, Shop and Edit all use it) ----------

  // Fills a review form into `container`. `initial` holds the text fields.
  // Cover choices: `photo` (a data: URL from the camera, offered first),
  // `covers` (found online: [{ source, label, url }]) and, when editing, the
  // record's current cover. The collector picks one, or "No cover".
  // `primary: "wish"` makes "Add to wish list" the main button (Wish List tab).
  function reviewForm(container, initial, { mode = "new", record = null, photo = null, covers = [], duplicates = [], primary = "record", onDone } = {}) {
    container.replaceChildren($("#review-template").content.cloneNode(true));
    const form = $("form", container);
    const status = $(".form-status", form);
    const optionsEl = $(".cover-options", form);
    const coverStatus = $(".cover-status", form);
    const groupName = `cover-${Math.random().toString(36).slice(2)}`;
    const options = [];
    let seq = 0;
    // Once saved, the form is no longer in use until something is changed again.
    form.addEventListener("input", () => form.classList.remove("saved"));

    for (const f of ["artist", "album", "year", "genre", "notes"]) form.elements[f].value = initial[f] || "";

    // One radio per choice: { kind: keep | none | data | url, value, src, caption }
    function addOption(opt, { select = false, before = null } = {}) {
      if (opt.kind === "url" && options.some((o) => o.kind === "url" && o.value === opt.value)) return null;
      opt.id = `${groupName}-${seq++}`;
      const label = document.createElement("label");
      label.className = "cover-option";
      const radio = Object.assign(document.createElement("input"), { type: "radio", name: groupName, value: opt.id });
      label.append(radio);
      if (opt.src) {
        const img = Object.assign(document.createElement("img"), { src: opt.src, alt: "", loading: "lazy" });
        // An online cover that won't load (no art in the archive, dead link)
        // is dropped rather than offered.
        if (opt.kind === "url") img.addEventListener("error", () => removeOption(opt));
        label.append(img);
      } else {
        label.append(Object.assign(document.createElement("span"), { className: "noart", textContent: "None", ariaHidden: "true" }));
      }
      label.append(Object.assign(document.createElement("span"), { className: "caption", textContent: opt.caption }));
      opt.label = label;
      opt.radio = radio;
      const anchor = before ? options.find((o) => o.kind === before) : null;
      if (anchor) {
        optionsEl.insertBefore(label, anchor.label);
        options.splice(options.indexOf(anchor), 0, opt);
      } else {
        optionsEl.append(label);
        options.push(opt);
      }
      if (select) radio.checked = true;
      return opt;
    }

    function removeOption(opt) {
      const wasChecked = opt.radio.checked;
      opt.label.remove();
      options.splice(options.indexOf(opt), 1);
      if (wasChecked && options[0]) options[0].radio.checked = true;
    }

    const selected = () => options.find((o) => o.radio.checked) || null;
    const onlineOption = (c) => ({ kind: "url", value: c.url, src: c.url, caption: c.source });

    if (mode === "edit" && record && record.hasCover) addOption({ kind: "keep", src: coverSrc(record), caption: "Current cover" });
    if (photo) addOption({ kind: "data", value: photo, src: photo, caption: "Your photo" });
    for (const c of covers) addOption(onlineOption(c));
    addOption({ kind: "none", caption: "No cover" });
    options[0].radio.checked = true;

    $("input[name=coverFile]", form).addEventListener("change", async (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      try {
        const data = await resizeImage(file, 600);
        addOption({ kind: "data", value: data, src: data, caption: "Your upload" }, { select: true, before: "none" });
      } catch (err) {
        setStatus(coverStatus, err.message, true);
      }
    });

    $("[data-action=find-covers]", form).addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      const { artist, album } = values();
      if (!artist || !album) return setStatus(coverStatus, "Enter the artist and album first.", true);
      btn.disabled = true;
      setStatus(coverStatus, "Searching Cover Art Archive, iTunes and Deezer…");
      try {
        const look = await api(`lookup?artist=${encodeURIComponent(artist)}&album=${encodeURIComponent(album)}`);
        const added = (look.covers || []).map((c) => addOption(onlineOption(c), { before: "none" })).filter(Boolean);
        setStatus(coverStatus, added.length ? "Found covers online. Pick one above." : "No other covers found online.");
      } catch (err) {
        setStatus(coverStatus, err.message, true);
      } finally {
        btn.disabled = false;
      }
    });

    if (duplicates.length) {
      const dup = $(".dup", form);
      dup.hidden = false;
      dup.textContent = `You already own ${duplicates.length === 1 ? "a copy" : duplicates.length + " copies"} of this record.`;
    }

    $("[data-action=notes]", form).addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      const { artist, album, year } = values();
      if (!artist || !album) return setStatus(status, "Enter the artist and album first.", true);
      btn.disabled = true;
      setStatus(status, "Asking Claude…");
      try {
        const r = await api("notes", { method: "POST", body: { artist, album, year } });
        if (r.genre) form.elements.genre.value = r.genre;
        form.elements.notes.value = r.notes || "";
        setStatus(status, "Notes added. Edit them if you like.");
      } catch (err) {
        setStatus(status, err.message, true);
      } finally {
        btn.disabled = false;
      }
    });

    function values() {
      const v = {};
      for (const f of ["artist", "album", "year", "genre", "notes"]) v[f] = form.elements[f].value.trim();
      return v;
    }

    function coverFields() {
      const c = selected();
      if (!c) return {};
      if (c.kind === "data") return { coverData: c.value };
      if (c.kind === "url") return { coverUrl: c.value };
      if (c.kind === "none" && record && record.hasCover) return { removeCover: true };
      return {};
    }

    function addButton(label, cls, handler) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      if (cls) b.className = cls;
      b.addEventListener("click", async () => {
        if (!form.reportValidity()) return;
        b.disabled = true;
        try {
          await handler();
        } catch (err) {
          setStatus(status, err.message, true);
        } finally {
          b.disabled = false;
        }
      });
      $(".actions", form).append(b);
      return b;
    }

    async function saveRecord(allowDuplicate = false) {
      try {
        const { warning, ...item } = await api("records", { method: "POST", body: { ...values(), ...coverFields(), allowDuplicate } });
        state.records.push(item);
        renderAll();
        form.classList.add("saved");
        setStatus(status, warning || `Saved “${item.album}” to your collection.`, !!warning);
        onDone && onDone("saved", item, warning);
      } catch (err) {
        if (err.status === 409 && !allowDuplicate) {
          if (confirm(`${err.message} Add another copy?`)) return saveRecord(true);
          return setStatus(status, "Not added.");
        }
        throw err;
      }
    }

    async function saveWish(allowDuplicate = false) {
      try {
        const { warning, ...item } = await api("wishlist", { method: "POST", body: { ...values(), ...coverFields(), allowDuplicate } });
        state.wishlist.push(item);
        renderAll();
        form.classList.add("saved");
        setStatus(status, warning || `Added “${item.album}” to your wish list.`, !!warning);
        onDone && onDone("wished", item, warning);
      } catch (err) {
        if (err.status === 409 && !allowDuplicate) {
          if (confirm(`${err.message} Add it anyway?`)) return saveWish(true);
          return setStatus(status, "Not added.");
        }
        throw err;
      }
    }

    if (mode === "new" && primary === "wish") {
      addButton("Add to wish list", "", () => saveWish());
      addButton("Save to collection", "secondary", () => saveRecord());
    } else if (mode === "new") {
      addButton("Save to collection", "", () => saveRecord());
      addButton("Add to wish list", "secondary", () => saveWish());
    } else {
      addButton("Save changes", "", async () => {
        const { warning, ...item } = await api(`records/${encodeURIComponent(record.id)}`, { method: "PATCH", body: { ...values(), ...coverFields() } });
        state.records = state.records.map((r) => (r.id === item.id ? item : r));
        renderAll();
        if (warning) return setStatus(status, warning, true);
        onDone && onDone("updated", item);
      });
      addButton("Delete", "danger", async () => {
        if (!confirm(`Delete “${record.album}” from your collection?`)) return;
        await api(`records/${encodeURIComponent(record.id)}`, { method: "DELETE" });
        state.records = state.records.filter((r) => r.id !== record.id);
        renderAll();
        onDone && onDone("deleted", record);
      });
    }
    return form;
  }

  // Album lookup that never throws: MusicBrainz details plus cover choices.
  async function lookup(artist, album) {
    try {
      return await api(`lookup?artist=${encodeURIComponent(artist)}&album=${encodeURIComponent(album)}`);
    } catch {
      return { found: false, covers: [] };
    }
  }

  // ---------- Scan ----------

  async function identify(file, statusEl) {
    setStatus(statusEl, "Shrinking the photo…");
    const image = await resizeImage(file, 1024);
    setStatus(statusEl, "Claude is looking at the cover…");
    const result = await api("identify", { method: "POST", body: { image } });
    return { image, result };
  }

  $("#scan-photo").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const statusEl = $("#scan-status");
    const review = $("#scan-review");
    review.replaceChildren();
    try {
      const { image, result } = await identify(file, statusEl);
      if (!result.found) {
        setStatus(statusEl, "Claude couldn't tell which album this is. Try a straighter photo with less glare, or add it by name.", true);
        return;
      }
      // Keep the photo and offer covers found online beside it.
      setStatus(statusEl, "Finding cover art…");
      const look = await lookup(result.artist, result.album);
      if (!result.year && look.year) result.year = look.year;
      const conf = result.confidence === "high" ? "" : ` (${result.confidence} confidence, check it)`;
      setStatus(statusEl, `Found: ${result.artist}, “${result.album}”${conf}. Choose a cover below.`);
      reviewForm(review, result, {
        photo: image,
        covers: look.covers || [],
        duplicates: result.owned || [],
        onDone: (what) => {
          if (what === "saved" || what === "wished") setStatus(statusEl, "Done. Scan another?");
        },
      });
    } catch (err) {
      setStatus(statusEl, err.message, true);
    }
  });

  // ---------- Manual ----------

  $("#manual-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const artist = form.elements.artist.value.trim();
    const album = form.elements.album.value.trim();
    const statusEl = $("#manual-status");
    const btn = $("button", form);
    btn.disabled = true;
    setStatus(statusEl, "Looking it up on MusicBrainz…");
    try {
      const look = await api(`lookup?artist=${encodeURIComponent(artist)}&album=${encodeURIComponent(album)}`);
      const n = (look.covers || []).length;
      const coverNote = n ? ` Pick one of the ${n} cover${n === 1 ? "" : "s"} found online, or upload your own.` : " No covers found online; you can upload one.";
      if (look.found) setStatus(statusEl, "Found it. Check the details, then save." + coverNote);
      else setStatus(statusEl, "No match on MusicBrainz. Fill in the details and save." + coverNote);
      const initial = look.found ? look : { artist, album };
      reviewForm($("#manual-review"), initial, {
        covers: look.covers || [],
        duplicates: look.owned || [],
        onDone: () => {
          form.reset();
          setStatus(statusEl, "Saved. Add another?");
        },
      });
    } catch (err) {
      setStatus(statusEl, err.message, true);
      reviewForm($("#manual-review"), { artist, album });
    } finally {
      btn.disabled = false;
    }
  });

  // ---------- Collection ----------

  function renderGenres() {
    const sel = $("#genre-filter");
    const current = sel.value;
    const genres = [...new Set(state.records.map((r) => r.genre).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    sel.replaceChildren(new Option("All", ""), ...genres.map((g) => new Option(g, g)));
    sel.value = genres.includes(current) ? current : "";
  }

  function renderCollection() {
    const q = $("#search").value.trim().toLowerCase();
    const genre = $("#genre-filter").value;
    const sort = $("#sort").value;
    let items = state.records.filter((r) => {
      if (genre && r.genre !== genre) return false;
      if (!q) return true;
      return [r.artist, r.album, r.genre, r.notes, r.year].some((v) => (v || "").toLowerCase().includes(q));
    });
    const list = $("#collection");
    const artistCount = window.RecordCollection.groupByArtist(state.records).length;
    $("#collection-summary").textContent = state.records.length
      ? `${state.records.length} record${state.records.length === 1 ? "" : "s"} · ${artistCount} artist${artistCount === 1 ? "" : "s"}`
      : "";
    if (sort === "artist") {
      // One collapsible row per artist (A-Z); open it to see the albums (A-Z).
      // While searching, every matching artist is open.
      list.replaceChildren(
        ...window.RecordCollection.groupByArtist(items).map((g) => {
          const details = Object.assign(document.createElement("details"), { className: "artist-row" });
          details.open = !!q || genre !== "" ? true : openArtists.has(g.key);
          details.addEventListener("toggle", () => {
            if (q || genre) return;
            if (details.open) openArtists.add(g.key);
            else openArtists.delete(g.key);
          });
          const summary = document.createElement("summary");
          summary.dataset.key = `artist ${g.key}`;
          const badge = Object.assign(document.createElement("span"), { className: "badge", textContent: initial(g.key), ariaHidden: "true" });
          const text = Object.assign(document.createElement("span"), { className: "artist-text" });
          text.append(
            Object.assign(document.createElement("span"), { className: "artist-name", textContent: g.artist }),
            Object.assign(document.createElement("span"), { className: "artist-count", textContent: `${g.records.length} album${g.records.length === 1 ? "" : "s"}` })
          );
          summary.append(badge, text, Object.assign(document.createElement("span"), { className: "chevron", ariaHidden: "true" }));
          const ul = Object.assign(document.createElement("ul"), { className: "album-list" });
          ul.append(...g.records.map((r) => albumRow(r, { showArtist: false })));
          details.append(summary, ul);
          return details;
        })
      );
    } else {
      const by = (k) => (a, b) => (a[k] || "").localeCompare(b[k] || "", undefined, { sensitivity: "base", numeric: true });
      const cmp = {
        album: (a, b) => by("album")(a, b) || by("artist")(a, b),
        year: (a, b) => (a.year || "9999").localeCompare(b.year || "9999") || by("artist")(a, b),
        added: (a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""),
      }[sort];
      const ul = Object.assign(document.createElement("ul"), { className: "album-list flat" });
      ul.append(...items.sort(cmp).map((r) => albumRow(r, { showArtist: true })));
      list.replaceChildren(ul);
    }
    $("#collection-empty").hidden = state.records.length > 0;
    $("#collection-none").hidden = !(state.records.length > 0 && items.length === 0);
  }

  // First letter for an artist's badge; "#" for names starting with a digit or symbol.
  const initial = (key) => (/^[a-z]/.test(key) ? key[0].toUpperCase() : "#");

  // An album row: thumbnail, title, year and genre tag. Opens the editor.
  function albumRow(r, { showArtist }) {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.className = "album-row";
    b.dataset.key = `album ${r.id}`;
    b.setAttribute("aria-label", `${r.album} by ${r.artist}${r.year ? `, ${r.year}` : ""}. Edit.`);
    const art = r.hasCover
      ? Object.assign(document.createElement("img"), { className: "thumb", src: coverSrc(r), alt: "", loading: "lazy", width: 56, height: 56 })
      : Object.assign(document.createElement("span"), { className: "thumb noart", textContent: "♪" });
    const text = Object.assign(document.createElement("span"), { className: "album-text" });
    text.append(Object.assign(document.createElement("span"), { className: "album-title", textContent: r.album }));
    if (showArtist) text.append(Object.assign(document.createElement("span"), { className: "album-artist", textContent: r.artist }));
    const tags = Object.assign(document.createElement("span"), { className: "album-tags" });
    if (r.year) tags.append(Object.assign(document.createElement("span"), { className: "year", textContent: r.year }));
    tags.append(Object.assign(document.createElement("span"), { className: "tag", textContent: r.genre || "No genre" }));
    text.append(tags);
    b.append(art, text);
    b.addEventListener("click", () => openEdit(r));
    li.append(b);
    return li;
  }

  function openEdit(record) {
    const dialog = $("#edit-dialog");
    reviewForm($("#edit-body"), record, { mode: "edit", record, onDone: () => dialog.close() });
    dialog.showModal();
  }

  // ---------- Wish list ----------

  function renderWishlist() {
    const list = $("#wishlist");
    const items = state.wishlist.slice().sort((a, b) => a.artist.localeCompare(b.artist) || a.album.localeCompare(b.album));
    list.replaceChildren(
      ...items.map((w) => {
        const li = document.createElement("li");
        const art = w.hasCover
          ? Object.assign(document.createElement("img"), { className: "thumb", src: coverSrc(w), alt: "", loading: "lazy", width: 56, height: 56 })
          : Object.assign(document.createElement("span"), { className: "thumb noart", textContent: "♪", ariaHidden: "true" });
        const text = document.createElement("div");
        text.className = "text";
        text.append(Object.assign(document.createElement("div"), { className: "album-title", textContent: `${w.artist} – ${w.album}` }));
        if (w.year || w.genre) {
          const tags = Object.assign(document.createElement("div"), { className: "album-tags" });
          if (w.year) tags.append(Object.assign(document.createElement("span"), { className: "year", textContent: w.year }));
          if (w.genre) tags.append(Object.assign(document.createElement("span"), { className: "tag", textContent: w.genre }));
          text.append(tags);
        }
        if (w.notes) text.append(Object.assign(document.createElement("div"), { className: "sub", textContent: w.notes }));
        const got = Object.assign(document.createElement("button"), { type: "button", className: "secondary", textContent: "Got it" });
        got.dataset.key = `got ${w.id}`;
        got.setAttribute("aria-label", `Got ${w.album}: move it to your collection`);
        got.addEventListener("click", () => gotIt(w, got));
        const del = Object.assign(document.createElement("button"), { type: "button", className: "danger", textContent: "Remove" });
        del.dataset.key = `off ${w.id}`;
        del.setAttribute("aria-label", `Remove ${w.album} from the wish list`);
        del.addEventListener("click", async () => {
          del.disabled = true;
          try {
            await api(`wishlist/${encodeURIComponent(w.id)}`, { method: "DELETE" });
            state.wishlist = state.wishlist.filter((x) => x.id !== w.id);
            renderAll();
          } catch (err) {
            setStatus($("#wish-status"), err.message, true);
            del.disabled = false;
          }
        });
        const buttons = Object.assign(document.createElement("div"), { className: "row-actions" });
        buttons.append(got, del);
        li.append(art, text, buttons);
        return li;
      })
    );
    $("#wish-empty").hidden = items.length > 0;
    $("#share").hidden = items.length === 0;
  }

  // Bought it: one tap moves the item, details and cover, into the
  // collection. Asks first if a copy is already owned.
  async function gotIt(w, btn) {
    const statusEl = $("#wish-status");
    const index = state.wishlist.findIndex((x) => x.id === w.id);
    const move = (allowDuplicate) => api(`wishlist/${encodeURIComponent(w.id)}/got`, { method: "POST", body: { allowDuplicate } });
    btn.disabled = true;
    try {
      let res;
      try {
        res = await move(false);
      } catch (err) {
        if (err.status !== 409) throw err;
        if (!confirm(`${err.message} Add another copy?`)) {
          btn.disabled = false;
          return setStatus(statusEl, "Not moved.");
        }
        res = await move(true);
      }
      state.records.push(res.record);
      if (res.removed) state.wishlist = state.wishlist.filter((x) => x.id !== res.removed);
      renderAll();
      setStatus(statusEl, res.warning || `Moved “${res.record.album}” to your collection.`, !!res.warning);
      // The row is gone; keep focus in the list rather than losing it.
      const next = $$("#wishlist li button:first-of-type")[Math.min(index, state.wishlist.length - 1)];
      (next || $("#wish-form").elements.artist).focus();
    } catch (err) {
      setStatus(statusEl, err.message, true);
      btn.disabled = false;
    }
  }

  // Add to the wish list: the same lookup and review form as Add.
  $("#wish-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const artist = form.elements.artist.value.trim();
    const album = form.elements.album.value.trim();
    const statusEl = $("#wish-status");
    const review = $("#wish-review");
    const btn = $("button", form);
    btn.disabled = true;
    setStatus(statusEl, "Looking it up on MusicBrainz…");
    const look = await lookup(artist, album);
    setStatus(statusEl, look.found ? "Found it. Check the details and pick a cover, then add it." : "No match on MusicBrainz. Fill in the details, then add it.");
    reviewForm(review, look.found ? look : { artist, album }, {
      primary: "wish",
      covers: look.covers || [],
      duplicates: look.owned || [],
      onDone: (what, item, warning) => {
        form.reset();
        review.replaceChildren();
        const done = what === "wished" ? `Added “${item.album}” to your wish list.` : `Saved “${item.album}” to your collection.`;
        setStatus(statusEl, warning || done, !!warning);
        form.elements.artist.focus();
      },
    });
    btn.disabled = false;
  });

  function wishText() {
    const lines = state.wishlist
      .slice()
      .sort((a, b) => a.artist.localeCompare(b.artist))
      .map((w) => `• ${w.artist} – ${w.album}${w.notes ? ` (${w.notes})` : ""}`);
    return `My record wish list:\n${lines.join("\n")}`;
  }

  if (navigator.share) $("[data-share=native]").hidden = false;
  $("#share").addEventListener("click", async (e) => {
    const how = e.target.dataset && e.target.dataset.share;
    if (!how) return;
    const text = wishText();
    const statusEl = $("#wish-status");
    if (how === "native") {
      try {
        await navigator.share({ title: "My record wish list", text });
      } catch {
        /* cancelled */
      }
    } else if (how === "sms") {
      location.href = `sms:?&body=${encodeURIComponent(text)}`;
    } else if (how === "email") {
      location.href = `mailto:?subject=${encodeURIComponent("My record wish list")}&body=${encodeURIComponent(text)}`;
    } else if (how === "copy") {
      try {
        await navigator.clipboard.writeText(text);
        setStatus(statusEl, "Copied to the clipboard.");
      } catch {
        setStatus(statusEl, "Couldn't copy. Your browser blocked the clipboard.", true);
      }
    }
  });

  // ---------- Shop ----------

  $("#shop-photo").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const statusEl = $("#shop-status");
    const out = $("#shop-result");
    out.replaceChildren();
    try {
      const { image, result } = await identify(file, statusEl);
      setStatus(statusEl, "");
      if (!result.found) {
        setStatus(statusEl, "Claude couldn't tell which album this is. Try again with less glare.", true);
        return;
      }
      const owned = result.owned || [];
      const box = document.createElement("div");
      box.className = `verdict ${owned.length ? "owned" : "new"}`;
      box.append(
        Object.assign(document.createElement("p"), { className: "big", textContent: owned.length ? (owned.length > 1 ? `You own ${owned.length} copies` : "You own this") : "Not in your collection" }),
        Object.assign(document.createElement("p"), { textContent: `${result.artist} – “${result.album}”${result.year ? ` (${result.year})` : ""}` })
      );
      if (result.wished && result.wished.length) box.append(Object.assign(document.createElement("p"), { textContent: "It's on your wish list!" }));
      if (result.confidence !== "high") box.append(Object.assign(document.createElement("p"), { className: "hint", textContent: `Claude's confidence is ${result.confidence}; check the label.` }));
      const actions = document.createElement("div");
      actions.className = "actions";
      const again = Object.assign(document.createElement("button"), { type: "button", className: "secondary", textContent: "Scan another" });
      again.addEventListener("click", () => $("#shop-photo").click());
      const add = Object.assign(document.createElement("button"), { type: "button", textContent: owned.length ? "Add another copy" : "Add to collection" });
      const review = document.createElement("div");
      add.addEventListener("click", async () => {
        add.disabled = true;
        const look = await lookup(result.artist, result.album);
        if (!result.year && look.year) result.year = look.year;
        reviewForm(review, result, { photo: image, covers: look.covers || [], duplicates: owned });
        add.remove();
      });
      actions.append(again, add);
      box.append(actions, review);
      out.append(box);
    } catch (err) {
      setStatus(statusEl, err.message, true);
    }
  });

  // ---------- Reload on return ----------
  // Shows what changed elsewhere, such as an album added from the Claude app,
  // when the collector comes back to this tab.

  // Only the tab being looked at counts: a form left in another one is never
  // redrawn, and would otherwise stop every reload.
  const formInUse = () =>
    saving > 0 ||
    $("#edit-dialog").open ||
    !!$(".tab:not([hidden]) form.review:not(.saved)") ||
    $$(".tab:not([hidden]) form.stack:not(.review) input").some((input) => input.value.trim());

  async function reloadLists() {
    if (formInUse()) return;
    const mine = ++version;
    let lists;
    try {
      lists = await Promise.all([api("records", { signIn: false }), api("wishlist", { signIn: false })]);
    } catch {
      return; // keep what is shown; the next return tries again
    }
    if (mine !== version || formInUse()) return;
    const [records, wishlist] = lists.map((l) => l.items);
    const inOrder = (items) => JSON.stringify(items.slice().sort((a, b) => (a.id < b.id ? -1 : 1)));
    if (inOrder(records) === inOrder(state.records) && inOrder(wishlist) === inOrder(state.wishlist)) return;
    Object.assign(state, { records, wishlist });
    // The rows are drawn again, so put keyboard focus back on the same one.
    const { key } = document.activeElement.dataset;
    renderAll();
    if (key) $$("[data-key]").find((el) => el.dataset.key === key)?.focus({ preventScroll: true });
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") reloadLists();
  });

  // ---------- Startup ----------

  function renderAll() {
    $("#count").textContent = `${state.records.length} record${state.records.length === 1 ? "" : "s"}`;
    renderGenres();
    renderCollection();
    renderWishlist();
  }

  for (const b of $$(".tabs [role=tab]")) b.addEventListener("click", () => showTab(b.dataset.tab));
  for (const id of ["#search", "#genre-filter", "#sort"]) $(id).addEventListener("input", renderCollection);

  async function start() {
    const tab = location.hash.slice(1);
    showTab(["scan", "manual", "collection", "wishlist", "shop"].includes(tab) ? tab : "scan");
    try {
      const [records, wishlist] = await Promise.all([api("records"), api("wishlist")]);
      state.records = records.items;
      state.wishlist = wishlist.items;
      renderAll();
      if (!tab && state.records.length) showTab("collection");
    } catch (err) {
      $("#count").textContent = "";
      setStatus($("#scan-status"), `Couldn't load your collection: ${err.message}`, true);
    }
  }
  start();
})();
