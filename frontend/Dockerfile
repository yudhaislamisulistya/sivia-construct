# Sivia Construct — frontend (Vite dev server)
# Runs the React + Vite development server inside the container on port 5173.
FROM node:22-alpine

WORKDIR /app

# Install dependencies first for better layer caching.
# (node_modules is NOT copied from the host — see .dockerignore — so the
#  correct Linux/alpine native binaries for esbuild/rollup are installed here.)
COPY package.json package-lock.json ./
RUN npm ci

# Copy the application source (incl. .env with VITE_* vars).
COPY . .

# Vite dev server port (mapped to host 7000 in docker-compose.yml).
EXPOSE 5173

# --host 0.0.0.0 makes the dev server reachable from outside the container.
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--port", "5173"]
