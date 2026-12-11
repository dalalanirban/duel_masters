# syntax=docker/dockerfile:1
#
# Builds the Ktor backend as a Docker image for Render.
# Render links this repo, builds the image from the Dockerfile on each deploy,
# and runs the container. The backend reads SERVER_PORT from the environment,
# so it is aligned with Render's default public port (10000) below.

# ---- Build stage ----
FROM gradle:8.9-jdk17 AS build
WORKDIR /build

# Copy only what is needed to build the backend (wrapper, settings, backend module).
COPY gradle/ ./gradle/
COPY gradlew.bat ./
COPY settings.gradle.kts ./
COPY backend/ ./backend/

# Build the installable distribution.
# Produces backend/build/install/backend/backend.jar (a self-contained jar).
RUN gradle :backend:installDist --no-daemon

# ---- Runtime stage ----
FROM eclipse-temurin:17-jre
WORKDIR /app

# Copy the installed distribution from the build stage.
# installDist produces: bin/backend (launcher script) + lib/*.jar (app + deps).
COPY --from=build /build/backend/build/install/backend ./

# Render forwards public traffic to the port in $PORT (default 10000).
# The backend reads SERVER_PORT, so align it with Render's default.
ENV SERVER_PORT=10000
EXPOSE 10000

# The launcher script sets up the full classpath (app jar + dependencies).
CMD ["/app/bin/backend"]
