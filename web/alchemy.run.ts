// Prisma deployment stack for the Duel Masters web frontend.
//
// Deploys the Vite SPA to Prisma Compute and provisions a Prisma Postgres
// database. The frontend is a static single-page app; the Render-hosted Ktor
// backend connects to the Prisma Postgres database over JDBC (Flyway runs the
// migrations on boot).
//
// The frontend calls the Render backend, so its base URL is injected at build
// time via the FRONTEND_API_BASE_URL environment variable (set as a GitHub
// Actions secret). Without it, the build falls back to a placeholder origin.
// The Ktor backend mounts every route under `/api`, so the injected origin is
// normalized to append that prefix (see `apiBaseUrl` below).
//
// Alchemy's local state (which holds database credentials) is git-ignored via
// ".alchemy/" in the repo root — never commit it.

import * as Alchemy from "alchemy";
import * as Prisma from "@alchemy.run/prisma";
import * as Effect from "effect/Effect";

export default Alchemy.Stack(
  "DuelMasters",
  {
    providers: Prisma.providers(),
    state: Alchemy.localState(),
  },
  Effect.gen(function* () {
    const project = yield* Prisma.Project("duel-masters", {
      createDatabase: false,
      region: "us-east-1",
    });

    // Prisma Postgres database. The Render backend reaches it via JDBC using
    // the connection string printed by `alchemy deploy` (see README).
    const db = yield* Prisma.Postgres("database", {
      project,
      region: "us-east-1",
    });

    // The Ktor backend mounts every route under `/api`, so the injected
    // origin must carry that prefix. Normalize the configured base URL (strip
    // trailing slashes, append `/api` only when it isn't already present).
    const apiBaseUrl = (
      process.env.FRONTEND_API_BASE_URL ?? "https://placeholder.onrender.com"
    ).replace(/\/+$/, "");
    const injectedApiBaseUrl = apiBaseUrl.endsWith("/api")
      ? apiBaseUrl
      : `${apiBaseUrl}/api`;

    // Vite single-page app on Prisma Compute.
    const site = yield* Prisma.Website.Vite("frontend", {
      project,
      env: {
        VITE_API_BASE_URL: injectedApiBaseUrl,
      },
    });

    return { url: site.url, databaseUrl: db.privateConnectionString };
  }),
);
