// Record Collector: the whole page. No framework and no build step.
// Every call goes to this site's own /api, which holds the Anthropic key
// server-side; nothing secret is ever in the browser.
"use strict";

(() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const state = { records: [], wishlist: [] };

  // ---------- API ----------

  async function api(path, { method = "GET", body } = {}) {
    const res = await fetch(`/api/${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      credentials: "same-origin",
    });
    if (res.status === 401) {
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

  // Fills a review form into `container`. `initial` holds the fields, plus
  // coverData (a data: URL) or coverUrl (Cover Art Archive) for the preview.
  // `mode` is "new" (save / wish list buttons) or "edit" (save / delete).
  function reviewForm(container, initial, { mode = "new", record = null, duplicates = [], onDone } = {}) {
    container.replaceChildren($("#review-template").content.cloneNode(true));
    const form = $("form", container);
    const status = $(".status", form);
    const img = $("img.cover", form);
    let cover = { coverData: initial.coverData || null, coverUrl: initial.coverUrl || null };
    let coverChanged = mode === "new";

    for (const f of ["artist", "album", "year", "genre", "notes"]) form.elements[f].value = initial[f] || "";

    const preview = cover.coverData || cover.coverUrl || (record && coverSrc(record));
    if (preview) {
      img.src = preview;
      img.hidden = false;
      img.onerror = () => {
        img.hidden = true;
        if (cover.coverUrl) cover.coverUrl = null; // no art in the archive
      };
    }

    if (duplicates.length) {
      const dup = $(".dup", form);
      dup.hidden = false;
      dup.textContent = `You already own ${duplicates.length === 1 ? "a copy" : duplicates.length + " copies"} of this record.`;
    }

    form.elements.coverFile.addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        cover = { coverData: await resizeImage(file, 600), coverUrl: null };
        coverChanged = true;
        img.src = cover.coverData;
        img.hidden = false;
      } catch (err) {
        setStatus(status, err.message, true);
      }
    });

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

    const coverFields = () => (coverChanged ? (cover.coverData ? { coverData: cover.coverData } : cover.coverUrl ? { coverUrl: cover.coverUrl } : {}) : {});

    async function saveRecord(allowDuplicate = false) {
      try {
        const item = await api("records", { method: "POST", body: { ...values(), ...coverFields(), allowDuplicate } });
        state.records.push(item);
        renderAll();
        setStatus(status, `Saved “${item.album}” to your collection.`);
        onDone && onDone("saved", item);
      } catch (err) {
        if (err.status === 409 && !allowDuplicate) {
          if (confirm(`${err.message} Add another copy?`)) return saveRecord(true);
          return setStatus(status, "Not added.");
        }
        throw err;
      }
    }

    async function saveWish(allowDuplicate = false) {
      const { artist, album, notes } = values();
      try {
        const item = await api("wishlist", { method: "POST", body: { artist, album, notes, allowDuplicate } });
        state.wishlist.push(item);
        renderAll();
        setStatus(status, `Added “${item.album}” to your wish list.`);
        onDone && onDone("wished", item);
      } catch (err) {
        if (err.status === 409 && !allowDuplicate) {
          if (confirm(`${err.message} Add it anyway?`)) return saveWish(true);
          return setStatus(status, "Not added.");
        }
        throw err;
      }
    }

    if (mode === "new") {
      addButton("Save to collection", "", () => saveRecord());
      addButton("Add to wish list", "secondary", () => saveWish());
    } else {
      addButton("Save changes", "", async () => {
        const body = { ...values(), ...coverFields() };
        const item = await api(`records/${encodeURIComponent(record.id)}`, { method: "PATCH", body });
        state.records = state.records.map((r) => (r.id === item.id ? item : r));
        renderAll();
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
      // Prefer clean archive art over the snapshot when MusicBrainz knows it.
      let coverUrl = null;
      try {
        const look = await api(`lookup?artist=${encodeURIComponent(result.artist)}&album=${encodeURIComponent(result.album)}`);
        if (look.found) coverUrl = look.coverUrl;
        if (!result.year && look.year) result.year = look.year;
      } catch {
        /* the photo still works as the cover */
      }
      const conf = result.confidence === "high" ? "" : ` (${result.confidence} confidence, check it)`;
      setStatus(statusEl, `Found: ${result.artist}, “${result.album}”${conf}.`);
      reviewForm(review, { ...result, coverUrl, coverData: coverUrl ? null : image }, {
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
      if (look.found) setStatus(statusEl, "Found it. Check the details, then save.");
      else setStatus(statusEl, "No match on MusicBrainz. You can still fill in the details and save.");
      const initial = look.found ? look : { artist, album };
      reviewForm($("#manual-review"), initial, {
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
    const by = (k) => (a, b) => (a[k] || "").localeCompare(b[k] || "", undefined, { sensitivity: "base" });
    const cmp = {
      artist: (a, b) => by("artist")(a, b) || by("album")(a, b),
      album: by("album"),
      year: (a, b) => (a.year || "9999").localeCompare(b.year || "9999") || by("artist")(a, b),
      added: (a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""),
    }[sort];
    items = items.sort(cmp);

    const list = $("#collection");
    list.replaceChildren(
      ...items.map((r) => {
        const li = document.createElement("li");
        const b = document.createElement("button");
        b.type = "button";
        b.setAttribute("aria-label", `${r.album} by ${r.artist}. Edit.`);
        const art = r.hasCover ? Object.assign(document.createElement("img"), { src: coverSrc(r), alt: "", loading: "lazy" }) : Object.assign(document.createElement("div"), { className: "noart", textContent: "♪" });
        const meta = document.createElement("div");
        meta.className = "meta";
        meta.append(
          Object.assign(document.createElement("div"), { className: "album", textContent: r.album }),
          Object.assign(document.createElement("div"), { className: "artist", textContent: r.artist }),
          Object.assign(document.createElement("div"), { className: "sub", textContent: [r.year, r.genre].filter(Boolean).join(" · ") })
        );
        b.append(art, meta);
        b.addEventListener("click", () => openEdit(r));
        li.append(b);
        return li;
      })
    );
    $("#collection-empty").hidden = state.records.length > 0;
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
        const text = document.createElement("div");
        text.className = "text";
        text.append(
          Object.assign(document.createElement("div"), { textContent: `${w.artist} – ${w.album}` }),
          Object.assign(document.createElement("div"), { className: "sub", textContent: w.notes || "" })
        );
        const got = Object.assign(document.createElement("button"), { type: "button", className: "secondary", textContent: "Got it" });
        got.setAttribute("aria-label", `Got ${w.album}: move it to your collection`);
        got.addEventListener("click", () => gotIt(w, got));
        const del = Object.assign(document.createElement("button"), { type: "button", className: "danger", textContent: "Remove" });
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
        li.append(text, got, del);
        return li;
      })
    );
    $("#wish-empty").hidden = items.length > 0;
    $("#share").hidden = items.length === 0;
  }

  // Bought it: look it up for the cover and year, then open it in Add.
  async function gotIt(w, btn) {
    btn.disabled = true;
    showTab("manual");
    const statusEl = $("#manual-status");
    setStatus(statusEl, "Looking it up on MusicBrainz…");
    let initial = { artist: w.artist, album: w.album, notes: w.notes };
    try {
      const look = await api(`lookup?artist=${encodeURIComponent(w.artist)}&album=${encodeURIComponent(w.album)}`);
      if (look.found) initial = { ...look, notes: w.notes };
    } catch {
      /* fill by hand */
    }
    setStatus(statusEl, "Check the details, then save. It will come off your wish list.");
    reviewForm($("#manual-review"), initial, {
      onDone: async (what) => {
        if (what !== "saved") return;
        try {
          await api(`wishlist/${encodeURIComponent(w.id)}`, { method: "DELETE" });
          state.wishlist = state.wishlist.filter((x) => x.id !== w.id);
          renderAll();
        } catch {
          /* still on the list; can be removed by hand */
        }
      },
    });
    btn.disabled = false;
  }

  $("#wish-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const body = { artist: form.elements.artist.value, album: form.elements.album.value, notes: form.elements.notes.value };
    const statusEl = $("#wish-status");
    const add = async (allowDuplicate) => {
      const item = await api("wishlist", { method: "POST", body: { ...body, allowDuplicate } });
      state.wishlist.push(item);
      form.reset();
      renderAll();
      setStatus(statusEl, `Added “${item.album}”.`);
    };
    try {
      await add(false);
    } catch (err) {
      if (err.status === 409) {
        if (confirm(`${err.message} Add it anyway?`)) return add(true).catch((e2) => setStatus(statusEl, e2.message, true));
        return setStatus(statusEl, "Not added.");
      }
      setStatus(statusEl, err.message, true);
    }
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
      add.addEventListener("click", () => {
        reviewForm(review, { ...result, coverData: image }, { duplicates: owned });
        add.remove();
      });
      actions.append(again, add);
      box.append(actions, review);
      out.append(box);
    } catch (err) {
      setStatus(statusEl, err.message, true);
    }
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
