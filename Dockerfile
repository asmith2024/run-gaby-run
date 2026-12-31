# Same steps as .github/workflows/deploy.yml, so a passing image build means a deployable site.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm test
RUN npm run build

FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
