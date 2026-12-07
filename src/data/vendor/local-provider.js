/* Arsip Keluarga — local-provider.js
 * LocalProvider: implementasi penuh Tahap A (lokal).
 * Keadaan dimuat dari localStorage kunci "arsip-keluarga-index-v1"
 * bila ada & valid, selain itu dari salinan window.ARSIP_SEED.
 * Setiap mutasi menulis ulang localStorage.
 *
 * Album Tahap A: pohon album (children/years/months) baca-saja dari
 * seed. Foto album dibaca dari keadaan lokal yang diinisialisasi dari
 * seed.album.photos, sehingga foto yang ditambahkan lewat
 * saveAlbumPhoto() ikut terhitung di getAlbumPhotos() dan
 * checkAlbumDuplicate(). checkAlbumDuplicate() memeriksa hash dari
 * photos seed + foto tambahan lokal tersebut (keduanya ada di
 * state.album.photos, karena state awal adalah salinan seed).
 */
(function () {
  "use strict";

  if (typeof window === "undefined") {
    return;
  }

  var STORAGE_KEY = "arsip-keluarga-index-v1";

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function seedState() {
    var seed = window.ARSIP_SEED || {};
    return {
      version: seed.version || 1,
      updatedAt: seed.updatedAt || nowIso(),
      categories: clone(seed.categories || []),
      people: clone(seed.people || []),
      documents: clone(seed.documents || []),
      album: clone(seed.album || { children: [], photos: [] })
    };
  }

  function loadState() {
    try {
      var raw = null;
      if (typeof localStorage !== "undefined" && localStorage) {
        raw = localStorage.getItem(STORAGE_KEY);
      }
      if (raw) {
        var parsed = JSON.parse(raw);
        if (
          parsed &&
          Array.isArray(parsed.categories) &&
          Array.isArray(parsed.people) &&
          Array.isArray(parsed.documents)
        ) {
          if (!parsed.album) {
            parsed.album = clone(
              (window.ARSIP_SEED && window.ARSIP_SEED.album) || {
                children: [],
                photos: []
              }
            );
          }
          if (!Array.isArray(parsed.album.photos)) {
            parsed.album.photos = clone(
              (window.ARSIP_SEED &&
                window.ARSIP_SEED.album &&
                window.ARSIP_SEED.album.photos) ||
                []
            );
          }
          return parsed;
        }
      }
    } catch (err) {
      // localStorage rusak / JSON tidak valid -> jatuh ke seed.
    }
    return seedState();
  }

  var state = loadState();

  function persist() {
    state.updatedAt = nowIso();
    try {
      if (typeof localStorage !== "undefined" && localStorage) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      }
    } catch (err) {
      // Penyimpanan tidak tersedia (mode privat dsb.): keadaan tetap
      // hidup di memori untuk sesi ini; jangan gagalkan mutasi.
    }
  }

  function findDocument(id) {
    for (var i = 0; i < state.documents.length; i++) {
      if (state.documents[i].id === id) {
        return state.documents[i];
      }
    }
    return null;
  }

  window.LocalProvider = {
    getIndex: async function () {
      return {
        version: state.version,
        updatedAt: state.updatedAt,
        categories: clone(state.categories),
        people: clone(state.people),
        documents: clone(state.documents)
      };
    },

    getDocument: async function (id) {
      var doc = findDocument(id);
      return doc ? clone(doc) : null;
    },

    saveDocument: async function (doc) {
      var input = clone(doc || {});
      var saved;
      if (!input.id) {
        input.id = "doc-" + Date.now();
        input.updatedAt = nowIso();
        if (!Array.isArray(input.history)) {
          input.history = [];
        }
        state.documents.push(input);
        saved = input;
      } else {
        var existing = findDocument(input.id);
        input.updatedAt = nowIso();
        if (existing) {
          var idx = state.documents.indexOf(existing);
          state.documents[idx] = input;
          saved = input;
        } else {
          if (!Array.isArray(input.history)) {
            input.history = [];
          }
          state.documents.push(input);
          saved = input;
        }
      }
      persist();
      return clone(saved);
    },

    updateDocument: async function (id, changes) {
      var doc = findDocument(id);
      if (!doc) {
        return null;
      }
      var patch = clone(changes || {});
      Object.keys(patch).forEach(function (key) {
        doc[key] = patch[key];
      });
      doc.id = id;
      doc.updatedAt = nowIso();
      persist();
      return clone(doc);
    },

    addCategory: async function (name) {
      var trimmed = String(name || "").trim();
      if (trimmed && state.categories.indexOf(trimmed) === -1) {
        state.categories.push(trimmed);
        persist();
      }
      return clone(state.categories);
    },

    addPerson: async function (name) {
      var trimmed = String(name || "").trim();
      if (trimmed && state.people.indexOf(trimmed) === -1) {
        state.people.push(trimmed);
        persist();
      }
      return clone(state.people);
    },

    getAlbumTree: async function () {
      var album = state.album || { children: [] };
      return { children: clone(album.children || []) };
    },

    getAlbumPhotos: async function (child, year, month) {
      var photos =
        (state.album && state.album.photos) ||
        (window.ARSIP_SEED &&
          window.ARSIP_SEED.album &&
          window.ARSIP_SEED.album.photos) ||
        [];
      var result = photos.filter(function (photo) {
        return (
          photo.child === child &&
          Number(photo.year) === Number(year) &&
          Number(photo.month) === Number(month)
        );
      });
      return clone(result);
    },

    checkAlbumDuplicate: async function (hash) {
      if (!hash) {
        return false;
      }
      var photos =
        (state.album && state.album.photos) ||
        (window.ARSIP_SEED &&
          window.ARSIP_SEED.album &&
          window.ARSIP_SEED.album.photos) ||
        [];
      return photos.some(function (photo) {
        return photo.hash === hash;
      });
    },

    /* Ekstra Tahap A (di luar interface beku): catat foto album lokal
     * supaya getAlbumPhotos/checkAlbumDuplicate ikut memeriksanya.
     * Di Tahap B operasi ini menjadi upload Drive + tulis
     * album-indeks.json (lihat google-provider.js). */
    saveAlbumPhoto: async function (photo) {
      var input = clone(photo || {});
      if (!input.id) {
        input.id = "foto-" + Date.now();
      }
      if (!state.album) {
        state.album = { children: [], photos: [] };
      }
      if (!Array.isArray(state.album.photos)) {
        state.album.photos = [];
      }
      state.album.photos.push(input);
      persist();
      return clone(input);
    }
  };
})();
