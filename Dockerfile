FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts && mkdir /data && chown node:node /data
COPY *.html *.mjs *.css ./
USER node
ENV DB_PATH=/data/pulse.sqlite BIND=0.0.0.0
EXPOSE 8080
CMD ["node","server.mjs"]
