FROM node:18-alpine

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm ci --only=production

# Copy source code
COPY server.js .

# Create storage directory
RUN mkdir -p storage/buckets

# Expose port
EXPOSE 4569

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD curl -f http://localhost:4569/health || exit 1

# Run the application
CMD ["node", "server.js"]
