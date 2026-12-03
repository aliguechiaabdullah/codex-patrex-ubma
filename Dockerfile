FROM node:22-alpine AS base
RUN apk add --no-cache openssl
WORKDIR /app

COPY package*.json ./
RUN npm ci --legacy-peer-deps

COPY prisma ./prisma
RUN npx prisma generate

COPY . .
RUN npm run build

ENV HOSTNAME="0.0.0.0"
EXPOSE 3000
CMD ["sh", "-c", "npx prisma migrate deploy && npx tsx prisma/seed-if-empty.ts && npx next start -H 0.0.0.0 -p ${PORT:-3000}"]
