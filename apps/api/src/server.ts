import { readConfig } from "./config.js";
import { connect } from "./db/database.js";
import { deleteExpired } from "./db/sessions.js";
import { createApp } from "./http/app.js";
import { consoleLog as log } from "./http/log.js";
import { createFakeMaps } from "./maps/fake.js";
import { createGoogleMaps } from "./maps/google.js";

const HOUR_MS = 60 * 60 * 1000;

const config = readConfig(process.env);
const db = connect(config.DATABASE_URL, () => {
  log("database_connection_lost", {});
});
const maps =
  config.MAPS_PROVIDER === "google" && config.GOOGLE_MAPS_API_KEY !== undefined
    ? createGoogleMaps(config.GOOGLE_MAPS_API_KEY)
    : createFakeMaps();

const app = createApp({
  db,
  maps,
  log,
  now: () => new Date(),
  secureCookies: config.NODE_ENV === "production",
});

const cleanUp = (): void => {
  deleteExpired(db, new Date()).catch(() => {
    log("clean_up_failed", {});
  });
};
cleanUp();
const timer = setInterval(cleanUp, HOUR_MS);

const server = app.listen(config.PORT, (error) => {
  if (error) throw error;
  log("listening", { port: config.PORT, maps: maps.source });
});

const stop = (): void => {
  clearInterval(timer);
  server.close(() => void db.close());
};
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
