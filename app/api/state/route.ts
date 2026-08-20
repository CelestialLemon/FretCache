import { env } from "cloudflare:workers";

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

const stages = new Set<Stage>(["L1", "L2", "L3", "RAM"]);
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

function getOwnerEmail(request: Request) {
  return request.headers.get("oai-authenticated-user-email")?.trim().toLowerCase() ?? "";
}

function getDatabase() {
  if (!env.DB) throw new Error("Database binding is unavailable");
  return env.DB;
}

function error(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

export async function GET(request: Request) {
  const ownerEmail = getOwnerEmail(request);
  if (!ownerEmail) return error("Authentication required", 401);

  const date = new URL(request.url).searchParams.get("date") ?? "";
  if (!datePattern.test(date)) return error("A valid date is required", 400);

  try {
    const db = getDatabase();
    const [songResult, dailyRow, practiceResult] = await Promise.all([
      db.prepare(
        `SELECT id, title, artist, stage, created_at
         FROM songs
         WHERE owner_email = ?
         ORDER BY created_at ASC`,
      ).bind(ownerEmail).all<{
        id: string;
        title: string;
        artist: string;
        stage: Stage;
        created_at: number;
      }>(),
      db.prepare(
        `SELECT memory_song_id
         FROM daily_states
         WHERE owner_email = ? AND date = ?`,
      ).bind(ownerEmail, date).first<{ memory_song_id: string | null }>(),
      db.prepare(
        `SELECT song_id
         FROM practice_logs
         WHERE owner_email = ? AND date = ?`,
      ).bind(ownerEmail, date).all<{ song_id: string }>(),
    ]);

    return Response.json({
      songs: songResult.results.map((row) => ({
        id: row.id,
        title: row.title,
        artist: row.artist,
        stage: row.stage,
        createdAt: row.created_at,
      })),
      daily: {
        date,
        completedIds: practiceResult.results.map((row) => row.song_id),
        memorySongId: dailyRow?.memory_song_id ?? null,
      },
    });
  } catch (cause) {
    console.error("Failed to load FretCache state", cause);
    return error("Could not load saved practice data", 500);
  }
}

export async function POST(request: Request) {
  const ownerEmail = getOwnerEmail(request);
  if (!ownerEmail) return error("Authentication required", 401);

  let payload: { songs?: Song[]; daily?: DailyState };
  try {
    payload = await request.json() as { songs?: Song[]; daily?: DailyState };
  } catch {
    return error("Invalid JSON body", 400);
  }

  const songs = payload.songs;
  const daily = payload.daily;
  if (!Array.isArray(songs) || !daily || !datePattern.test(daily.date)) {
    return error("Invalid practice state", 400);
  }
  if (songs.length > 1000) return error("Song library is too large", 400);

  const seenIds = new Set<string>();
  const occupiedStages = new Set<string>();
  for (const song of songs) {
    if (
      typeof song.id !== "string"
      || !song.id
      || seenIds.has(song.id)
      || typeof song.title !== "string"
      || !song.title.trim()
      || song.title.length > 100
      || typeof song.artist !== "string"
      || song.artist.length > 100
      || !stages.has(song.stage)
      || !Number.isFinite(song.createdAt)
    ) {
      return error("One or more songs are invalid", 400);
    }
    if (song.stage !== "RAM" && occupiedStages.has(song.stage)) {
      return error(`${song.stage} may only contain one song`, 400);
    }
    seenIds.add(song.id);
    occupiedStages.add(song.stage);
  }

  const completedIds = Array.isArray(daily.completedIds)
    ? [...new Set(daily.completedIds.filter((id): id is string => typeof id === "string"))]
    : [];
  if (completedIds.some((id) => !seenIds.has(id))) {
    return error("Practice log references an unknown song", 400);
  }
  if (
    daily.memorySongId !== null
    && !songs.some((song) => song.id === daily.memorySongId && song.stage === "RAM")
  ) {
    return error("RAM selection is invalid", 400);
  }

  try {
    const db = getDatabase();
    const now = Date.now();
    const statements = [
      db.prepare("DELETE FROM practice_logs WHERE owner_email = ? AND date = ?")
        .bind(ownerEmail, daily.date),
      db.prepare("DELETE FROM daily_states WHERE owner_email = ? AND date = ?")
        .bind(ownerEmail, daily.date),
      db.prepare("DELETE FROM songs WHERE owner_email = ?")
        .bind(ownerEmail),
      db.prepare(
        `INSERT INTO daily_states (owner_email, date, memory_song_id, updated_at)
         VALUES (?, ?, ?, ?)`,
      ).bind(ownerEmail, daily.date, daily.memorySongId, now),
    ];

    for (const song of songs) {
      statements.push(
        db.prepare(
          `INSERT INTO songs
           (id, owner_email, title, artist, stage, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          song.id,
          ownerEmail,
          song.title.trim(),
          song.artist.trim() || "Unknown artist",
          song.stage,
          Math.trunc(song.createdAt),
          now,
        ),
      );
    }

    for (const songId of completedIds) {
      statements.push(
        db.prepare(
          `INSERT INTO practice_logs (owner_email, song_id, date, completed_at)
           VALUES (?, ?, ?, ?)`,
        ).bind(ownerEmail, songId, daily.date, now),
      );
    }

    await db.batch(statements);
    return Response.json({ saved: true, updatedAt: now });
  } catch (cause) {
    console.error("Failed to save FretCache state", cause);
    return error("Could not save practice data", 500);
  }
}
