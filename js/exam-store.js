(function (root) {
  const DB_NAME = "hsk-exam-recordings";
  const STORE = "clips";

  function progressKey(level, set) {
    return "hsk-exam-progress-" + level + "-" + set;
  }

  function resultKey(level, set) {
    return "hsk-exam-result-" + level + "-" + set;
  }

  function oralProgressKey(level, set) {
    return "hsk-oral-progress-" + level + "-" + set;
  }

  function oralResultKey(level, set) {
    return "hsk-oral-result-" + level + "-" + set;
  }

  function saveProgress(level, set, data) {
    localStorage.setItem(progressKey(level, set), JSON.stringify(data));
  }

  function loadProgress(level, set) {
    try {
      return JSON.parse(localStorage.getItem(progressKey(level, set)) || "null");
    } catch (err) {
      return null;
    }
  }

  function clearProgress(level, set) {
    localStorage.removeItem(progressKey(level, set));
  }

  function saveResult(level, set, data) {
    localStorage.setItem(resultKey(level, set), JSON.stringify(data));
  }

  function loadResult(level, set) {
    try {
      return JSON.parse(localStorage.getItem(resultKey(level, set)) || "null");
    } catch (err) {
      return null;
    }
  }

  function openDb() {
    return new Promise(function (resolve, reject) {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function clipKey(level, set, number, kind) {
    return (kind || "exam") + "-" + level + "-" + set + "-" + number;
  }

  async function saveRecording(level, set, number, blob, kind) {
    const db = await openDb();
    return new Promise(function (resolve, reject) {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(blob, clipKey(level, set, number, kind));
      tx.oncomplete = function () { resolve(); };
      tx.onerror = function () { reject(tx.error); };
    });
  }

  async function loadRecording(level, set, number, kind) {
    const db = await openDb();
    return new Promise(function (resolve, reject) {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).get(clipKey(level, set, number, kind));
      req.onsuccess = function () { resolve(req.result || null); };
      req.onerror = function () { reject(req.error); };
    });
  }

  async function clearRecordings(level, set, kind) {
    const prefix = (kind || "exam") + "-" + level + "-" + set + "-";
    const db = await openDb();
    return new Promise(function (resolve, reject) {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const req = store.getAllKeys();
      req.onsuccess = function () {
        (req.result || []).forEach(function (key) {
          if (String(key).indexOf(prefix) === 0) store.delete(key);
        });
      };
      tx.oncomplete = function () { resolve(); };
      tx.onerror = function () { reject(tx.error); };
    });
  }

  function saveOralProgress(level, set, data) {
    localStorage.setItem(oralProgressKey(level, set), JSON.stringify(data));
  }

  function loadOralProgress(level, set) {
    try {
      return JSON.parse(localStorage.getItem(oralProgressKey(level, set)) || "null");
    } catch (err) {
      return null;
    }
  }

  function clearOralProgress(level, set) {
    localStorage.removeItem(oralProgressKey(level, set));
  }

  function saveOralResult(level, set, data) {
    localStorage.setItem(oralResultKey(level, set), JSON.stringify(data));
  }

  function loadOralResult(level, set) {
    try {
      return JSON.parse(localStorage.getItem(oralResultKey(level, set)) || "null");
    } catch (err) {
      return null;
    }
  }

  root.HskExamStore = {
    saveProgress: saveProgress,
    loadProgress: loadProgress,
    clearProgress: clearProgress,
    saveResult: saveResult,
    loadResult: loadResult,
    saveOralProgress: saveOralProgress,
    loadOralProgress: loadOralProgress,
    clearOralProgress: clearOralProgress,
    saveOralResult: saveOralResult,
    loadOralResult: loadOralResult,
    saveRecording: saveRecording,
    loadRecording: loadRecording,
    clearRecordings: clearRecordings
  };
})(window);
