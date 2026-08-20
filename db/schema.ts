import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const songs = sqliteTable(
  "songs",
  {
    id: text("id").primaryKey(),
    ownerEmail: text("owner_email").notNull(),
    title: text("title").notNull(),
    artist: text("artist").notNull(),
    stage: text("stage", { enum: ["L1", "L2", "L3", "RAM"] }).notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("songs_owner_stage_idx").on(table.ownerEmail, table.stage),
  ],
);

export const dailyStates = sqliteTable(
  "daily_states",
  {
    ownerEmail: text("owner_email").notNull(),
    date: text("date").notNull(),
    memorySongId: text("memory_song_id"),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.ownerEmail, table.date] }),
  ],
);

export const practiceLogs = sqliteTable(
  "practice_logs",
  {
    ownerEmail: text("owner_email").notNull(),
    songId: text("song_id").notNull(),
    date: text("date").notNull(),
    completedAt: integer("completed_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.ownerEmail, table.songId, table.date] }),
    index("practice_owner_date_idx").on(table.ownerEmail, table.date),
  ],
);
