"use client";

import { type FormEvent, useEffect, useMemo, useState } from "react";
import PracticeTools from "./practice-tools";

type Stage = "L1" | "L2" | "L3" | "RAM";

type Song = {
  id: string;
  title: string;
  artist: string;
  stage: Stage;
  createdAt: number;
};

type DailyState = {
  date: string;
  completedIds: string[];
  memorySongId: string | null;
};

type StoredState = {
  songs: Song[];
  daily: DailyState;
};

type SyncStatus = "loading" | "saving" | "saved" | "offline";

const STORAGE_KEY = "fret-cache-v1";
const LEGACY_STORAGE_KEY = "guitar-ram-v1";

const levelMeta: Record<Exclude<Stage, "RAM">, { label: string; description: string }> = {
  L1: {
    label: "Learning",
    description: "New material. Slow, deliberate, slightly humbling.",
  },
  L2: {
    label: "Developing",
    description: "The shape is there. The transitions are still plotting against you.",
  },
  L3: {
    label: "Drilling",
    description: "You know it. Now make your hands believe you.",
  },
};

const stages: Array<Exclude<Stage, "RAM">> = ["L1", "L2", "L3"];

function todayKey() {
  return new Date().toLocaleDateString("en-CA");
}

function pickRandomMemory(songs: Song[], excludeId?: string | null) {
  const memory = songs.filter((song) => song.stage === "RAM");
  const pool = memory.length > 1 ? memory.filter((song) => song.id !== excludeId) : memory;
  return pool.length ? pool[Math.floor(Math.random() * pool.length)].id : null;
}

function freshDaily(songs: Song[], previous?: DailyState): DailyState {
  const today = todayKey();
  const validPreviousPick = previous?.date === today
    && songs.some((song) => song.id === previous.memorySongId && song.stage === "RAM");

  return {
    date: today,
    completedIds: previous?.date === today ? previous.completedIds : [],
    memorySongId: validPreviousPick
      ? previous.memorySongId
      : pickRandomMemory(songs),
  };
}

export default function Home() {
  const [songs, setSongs] = useState<Song[]>([]);
  const [daily, setDaily] = useState<DailyState>(() => freshDaily([]));
  const [hydrated, setHydrated] = useState(false);
  const [remoteReady, setRemoteReady] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("loading");
  const [showAdd, setShowAdd] = useState(false);
  const [showLibrary, setShowLibrary] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadState() {
      let localState: StoredState | null = null;
      try {
        const raw = localStorage.getItem(STORAGE_KEY)
          ?? localStorage.getItem(LEGACY_STORAGE_KEY);
        if (raw) {
          const stored = JSON.parse(raw) as StoredState;
          const storedSongs = Array.isArray(stored.songs) ? stored.songs : [];
          localState = {
            songs: storedSongs,
            daily: freshDaily(storedSongs, stored.daily),
          };
        }
      } catch {
        localState = null;
      }

      try {
        const response = await fetch(`/api/state?date=${encodeURIComponent(todayKey())}`, {
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Remote state unavailable");

        const remote = await response.json() as StoredState;
        const remoteSongs = Array.isArray(remote.songs) ? remote.songs : [];
        const remoteState: StoredState = {
          songs: remoteSongs,
          daily: freshDaily(remoteSongs, remote.daily),
        };
        const shouldMigrate = remoteSongs.length === 0 && (localState?.songs.length ?? 0) > 0;
        const selected = shouldMigrate && localState ? localState : remoteState;

        if (cancelled) return;
        setSongs(selected.songs);
        setDaily(selected.daily);
        setRemoteReady(true);
        setSyncStatus(shouldMigrate ? "saving" : "saved");
        if (shouldMigrate) {
          setNotice("Moving your browser data into the private database…");
        }
      } catch {
        if (cancelled) return;
        if (localState) {
          setSongs(localState.songs);
          setDaily(localState.daily);
        }
        setSyncStatus("offline");
        setNotice("Cloud sync is unavailable. Using the browser cache for now.");
      } finally {
        if (!cancelled) setHydrated(true);
      }
    }

    void loadState();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ songs, daily } satisfies StoredState));
    localStorage.removeItem(LEGACY_STORAGE_KEY);

    if (!remoteReady) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSyncStatus("saving");
      try {
        const response = await fetch("/api/state", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ songs, daily } satisfies StoredState),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Save failed");
        setSyncStatus("saved");
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setSyncStatus("offline");
      }
    }, 450);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [songs, daily, hydrated, remoteReady]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const byStage = useMemo<Record<Exclude<Stage, "RAM">, Song | undefined>>(
    () => ({
      L1: songs.find((song) => song.stage === "L1"),
      L2: songs.find((song) => song.stage === "L2"),
      L3: songs.find((song) => song.stage === "L3"),
    }),
    [songs],
  );

  const memorySongs = useMemo(() => songs.filter((song) => song.stage === "RAM"), [songs]);
  const memorySong = memorySongs.find((song) => song.id === daily.memorySongId) ?? null;
  const activeSongs = stages
    .map((stage) => byStage[stage])
    .filter((song): song is Song => song !== undefined);
  const todaysSongs = memorySong ? [...activeSongs, memorySong] : activeSongs;
  const completedCount = todaysSongs.filter((song) => daily.completedIds.includes(song.id)).length;
  const sessionTotal = todaysSongs.length;
  const sessionComplete = sessionTotal > 0 && completedCount === sessionTotal;
  const progressPercent = sessionTotal > 0 ? Math.round((completedCount / sessionTotal) * 100) : 0;

  function addSong(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (byStage.L1) {
      setNotice("L1 is occupied. Promote that song before loading another.");
      return;
    }
    const data = new FormData(event.currentTarget);
    const title = String(data.get("title") ?? "").trim();
    const artist = String(data.get("artist") ?? "").trim();
    if (!title) return;

    const song: Song = {
      id: crypto.randomUUID(),
      title,
      artist: artist || "Unknown artist",
      stage: "L1",
      createdAt: Date.now(),
    };
    setSongs((current) => [...current, song]);
    setShowAdd(false);
    setNotice(`${title} loaded into L1.`);
  }

  function moveSong(song: Song, direction: "forward" | "back") {
    const order: Stage[] = ["L1", "L2", "L3", "RAM"];
    const currentIndex = order.indexOf(song.stage);
    const nextIndex = direction === "forward" ? currentIndex + 1 : currentIndex - 1;
    if (nextIndex < 0 || nextIndex >= order.length) return;
    const nextStage = order[nextIndex];

    if (nextStage !== "RAM" && songs.some((item) => item.stage === nextStage)) {
      setNotice(`${nextStage} is occupied. Move that song first—tiny pipeline, tiny rules.`);
      return;
    }

    const updated = songs.map((item) => item.id === song.id ? { ...item, stage: nextStage } : item);
    setSongs(updated);
    if (nextStage === "RAM" && !daily.memorySongId) {
      setDaily((current) => ({ ...current, memorySongId: song.id }));
    }
    if (song.stage === "RAM" && daily.memorySongId === song.id) {
      setDaily((current) => ({ ...current, memorySongId: pickRandomMemory(updated, song.id) }));
    }
    setNotice(nextStage === "RAM" ? `${song.title} committed to RAM.` : `${song.title} moved to ${nextStage}.`);
  }

  function togglePracticed(song: Song) {
    setDaily((current) => {
      const done = current.completedIds.includes(song.id);
      return {
        ...current,
        completedIds: done
          ? current.completedIds.filter((id) => id !== song.id)
          : [...current.completedIds, song.id],
      };
    });
  }

  function shuffleMemory() {
    const nextId = pickRandomMemory(songs, daily.memorySongId);
    setDaily((current) => ({ ...current, memorySongId: nextId }));
    setNotice(memorySongs.length > 1 ? "Pulled a different song from RAM." : "RAM has one song. Randomness did its best.");
  }

  function removeSong(song: Song) {
    if (!window.confirm(`Remove “${song.title}” from FretCache?`)) return;
    const updated = songs.filter((item) => item.id !== song.id);
    setSongs(updated);
    setDaily((current) => ({
      ...current,
      completedIds: current.completedIds.filter((id) => id !== song.id),
      memorySongId: current.memorySongId === song.id ? pickRandomMemory(updated) : current.memorySongId,
    }));
  }

  function resetAll() {
    if (!window.confirm("Clear every song and practice checkmark? This cannot be undone.")) return;
    setSongs([]);
    setDaily(freshDaily([]));
    setShowMenu(false);
    setNotice("FretCache cleared.");
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="FretCache home">
          <span className="brand-mark">FC</span>
          <span>FretCache</span>
          <span className="version">v1.4</span>
        </a>
        <div className="menu-wrap">
          <button className="icon-button" type="button" aria-label="Open settings" onClick={() => setShowMenu((open) => !open)}>
            <span aria-hidden="true">•••</span>
          </button>
          {showMenu && (
            <div className="menu-panel">
              <strong>
                {syncStatus === "saved"
                  ? "Database synced"
                  : syncStatus === "saving" || syncStatus === "loading"
                    ? "Syncing database"
                    : "Offline cache"}
              </strong>
              <p>
                {syncStatus === "offline"
                  ? "Changes are safe in this browser and will sync when storage is available."
                  : "Your songs are stored privately and follow you across devices."}
              </p>
              <button type="button" onClick={resetAll}>Clear all data</button>
            </div>
          )}
        </div>
      </header>

      <section className="hero">
        <div className="hero-copy-wrap">
          <p className="eyebrow"><span className="pulse" /> Daily practice pipeline</p>
          <h1>Today&apos;s<br className="mobile-break" /> practice.</h1>
          <p className="hero-copy">
            One song from each level, plus one from RAM. Pick up the guitar and
            let the system remember the rest.
          </p>
        </div>
        <div className={`session-status ${sessionComplete ? "complete" : ""}`} aria-label="Today's session status">
          <div className="session-count">
            <span>{sessionComplete ? "Session complete" : "Today"}</span>
            <strong>{completedCount} <small>/ {sessionTotal || 0}</small></strong>
          </div>
          <div className="progress-track" aria-hidden="true">
            <span style={{ width: `${progressPercent}%` }} />
          </div>
          <p>{sessionComplete ? "Nice work. Cache warmed." : sessionTotal ? `${sessionTotal - completedCount} left in today's rotation` : "Add an L1 song to begin"}</p>
        </div>
      </section>

      <PracticeTools />

      <section className="pipeline" aria-labelledby="pipeline-title">
        <div className="section-heading">
          <div>
            <p className="section-kicker">ACTIVE PIPELINE</p>
            <h2 id="pipeline-title">Current rotation</h2>
          </div>
          <div className="heading-actions">
            <p>One song per level. No hoarding, champ.</p>
            <button type="button" onClick={() => byStage.L1 ? setNotice("L1 is full. Promote it first.") : setShowAdd(true)}>+ Add song</button>
          </div>
        </div>

        <div className="level-grid">
          {stages.map((stage, index) => {
            const song = byStage[stage];
            const isDone = song ? daily.completedIds.includes(song.id) : false;
            return (
              <article className={`level-card ${song ? "occupied" : ""} ${isDone ? "practiced" : ""}`} key={stage}>
                <div className="level-topline">
                  <span className="level-index">0{index + 1}</span>
                  <span className="level-id">{stage}</span>
                </div>

                {song ? (
                  <>
                    <div className="song-state"><span /> {levelMeta[stage].label}</div>
                    <h3 className="song-title">{song.title}</h3>
                    <p className="artist">{song.artist}</p>
                    <button className={`practice-button ${isDone ? "done" : ""}`} type="button" onClick={() => togglePracticed(song)}>
                      <span className="check">{isDone ? "✓" : ""}</span>
                      {isDone ? "Practiced today" : "Mark as practiced"}
                    </button>
                    <div className="song-actions">
                      <button type="button" className="text-action danger" onClick={() => removeSong(song)} aria-label={`Remove ${song.title}`}>Remove</button>
                      <div>
                        {stage !== "L1" && <button type="button" className="square-action" onClick={() => moveSong(song, "back")} aria-label={`Move ${song.title} back`}>←</button>}
                        <button type="button" className="advance-button" onClick={() => moveSong(song, "forward")}>
                          {stage === "L3" ? "Commit to RAM" : `Move to ${stage === "L1" ? "L2" : "L3"}`} <span>→</span>
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="empty-icon" aria-hidden="true">+</div>
                    <h3>{levelMeta[stage].label}</h3>
                    <p>{levelMeta[stage].description}</p>
                    {stage === "L1" ? (
                      <button className="slot-button primary" type="button" onClick={() => setShowAdd(true)}>Add your first song</button>
                    ) : (
                      <button className="slot-button" type="button" disabled>Waiting for {stage === "L2" ? "L1" : "L2"}</button>
                    )}
                  </>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <section className={`memory-card ${memorySong ? "has-memory" : ""}`} aria-labelledby="memory-title">
        {memorySong ? (
          <>
            <div className="memory-copy">
              <p className="section-kicker">TODAY&apos;S RAM PULL</p>
              <h2 id="memory-title">{memorySong.title}</h2>
              <p>{memorySong.artist} · Randomly selected from your repertoire.</p>
              <div className="memory-actions">
                <button className={`practice-button ${daily.completedIds.includes(memorySong.id) ? "done" : ""}`} type="button" onClick={() => togglePracticed(memorySong)}>
                  <span className="check">{daily.completedIds.includes(memorySong.id) ? "✓" : ""}</span>
                  {daily.completedIds.includes(memorySong.id) ? "Practiced today" : "Mark as practiced"}
                </button>
                <button className="shuffle-button" type="button" onClick={shuffleMemory}>Shuffle pull</button>
                <button className="shuffle-button" type="button" onClick={() => setShowLibrary(true)}>View library</button>
              </div>
            </div>
            <div className="memory-stat">
              <span>LIBRARY</span>
              <strong>{String(memorySongs.length).padStart(2, "0")}</strong>
              <small>SONGS</small>
            </div>
          </>
        ) : (
          <>
            <div className="memory-copy">
              <p className="section-kicker">RAM / REPERTOIRE</p>
              <h2 id="memory-title">Nothing cached yet.</h2>
              <p>Finish an L3 song and it lands here. Each day, one comes back for a health check.</p>
            </div>
            <div className="memory-stat">
              <span>LIBRARY</span>
              <strong>00</strong>
              <small>SONGS</small>
            </div>
          </>
        )}
      </section>

      <footer>
        <span>Built for practice, not perfection.</span>
        <span>
          {syncStatus === "saved"
            ? "Private database synced."
            : syncStatus === "saving" || syncStatus === "loading"
              ? "Syncing practice data…"
              : "Offline cache active."}
        </span>
      </footer>

      <nav className="mobile-dock" aria-label="Quick actions">
        <button type="button" onClick={() => byStage.L1 ? setNotice("L1 is full. Promote it first.") : setShowAdd(true)}>
          <span aria-hidden="true">＋</span>
          Add song
        </button>
        <button type="button" onClick={() => setShowLibrary(true)}>
          <span aria-hidden="true">▤</span>
          RAM library
        </button>
      </nav>

      {showAdd && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setShowAdd(false)}>
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="add-song-title">
            <div className="modal-top">
              <div>
                <p className="section-kicker">LOAD INTO L1</p>
                <h2 id="add-song-title">Add a new song</h2>
              </div>
              <button type="button" onClick={() => setShowAdd(false)} aria-label="Close">×</button>
            </div>
            <form onSubmit={addSong}>
              <label>
                Song title
                <input name="title" required autoFocus placeholder="e.g. Wish You Were Here" maxLength={100} />
              </label>
              <label>
                Artist <span>optional</span>
                <input name="artist" placeholder="e.g. Pink Floyd" maxLength={100} />
              </label>
              <div className="form-actions">
                <button type="button" className="cancel-button" onClick={() => setShowAdd(false)}>Cancel</button>
                <button type="submit" className="submit-button">Load into L1 →</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {showLibrary && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setShowLibrary(false)}>
          <section className="modal library-modal" role="dialog" aria-modal="true" aria-labelledby="library-title">
            <div className="modal-top">
              <div>
                <p className="section-kicker">RAM / REPERTOIRE</p>
                <h2 id="library-title">Your song library</h2>
              </div>
              <button type="button" onClick={() => setShowLibrary(false)} aria-label="Close">×</button>
            </div>
            <div className="library-list">
              {memorySongs.map((song) => (
                <article className="library-row" key={song.id}>
                  <div>
                    <strong>{song.title}</strong>
                    <span>{song.artist}</span>
                  </div>
                  <div>
                    <button type="button" onClick={() => moveSong(song, "back")}>Move to L3</button>
                    <button type="button" className="remove-library" onClick={() => removeSong(song)}>Remove</button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        </div>
      )}

      {notice && <div className="toast" role="status">{notice}</div>}
    </main>
  );
}
