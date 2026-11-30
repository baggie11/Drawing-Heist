FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
COPY client/package.json client/package.json
COPY server/package.json server/package.json
COPY shared/package.json shared/package.json
RUN npm install
COPY shared shared
COPY server server
WORKDIR /app/server
EXPOSE 3001
CMD ["npm", "run", "dev"]
