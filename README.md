# S3 Local Node Server

A lightweight, S3-compatible server built with Node.js for local development and testing.

## 🚀 Features

- ✅ **S3 API Compatible** - Works with AWS SDK out of the box
- ✅ **Persistent Storage** - Files saved to local filesystem
- ✅ **Buckets Support** - Full bucket management
- ✅ **Multipart Uploads** - Handle file uploads via forms
- ✅ **CORS Enabled** - Works with web applications
- ✅ **ETag Support** - Proper object versioning
- ✅ **Health Check** - Monitor server status

## 📦 Installation

```bash
cd sbyte-local-node-s3
npm install

# Copy environment configuration
cp .env.example .env

# Edit .env file with your configuration
nano .env
```

## 🏃‍♂️ Quick Start

```bash
# Start server
npm start

# Development mode (auto-restart)
npm run dev
```

Server will start on `http://localhost:4569` (or as configured in .env)

## 🔧 Configuration

### Environment Variables

Copy `.env.example` to `.env` and configure as needed:

```bash
# Server Configuration
PORT=4569                    # Server port (default: 4569)
HOST=localhost               # Server host (default: localhost)

# CORS Configuration
CORS_ORIGINS=http://localhost:3000,http://localhost:3001,http://192.168.1.31:3001
CORS_CREDENTIALS=true        # Enable CORS credentials

# Storage Configuration
STORAGE_DIR=./storage        # Storage directory (default: ./storage)
BUCKETS_DIR=./storage/buckets # Buckets directory (default: ./storage/buckets)

# File Upload Limits
MAX_FILE_SIZE=50mb          # Max file size (default: 50mb)
MAX_BODY_SIZE=50mb          # Max body size (default: 50mb)
```

### CORS Origins

By default, allows origins specified in `CORS_ORIGINS` environment variable.

## 📁 Storage Structure

```
sbyte-local-node-s3/
├── storage/
│   └── buckets/
│       ├── uploads/
│       │   ├── photos/
│       │   │   ├── APP001.jpg
│       │   │   └── APP002.jpg
│       │   └── signatures/
│       │       └── APP001.jpg
│       └── candidates/
└── server.js
```

## 🔌 S3 API Endpoints

### Buckets

| Method | Endpoint | Description |
|---------|-----------|-------------|
| GET | `/` | List all buckets |
| PUT | `/:bucket` | Create bucket |

### Objects

| Method | Endpoint | Description |
|---------|-----------|-------------|
| GET | `/:bucket` | List objects in bucket |
| GET | `/:bucket/:key` | Get object |
| PUT | `/:bucket/:key` | Put/upload object |
| HEAD | `/:bucket/:key` | Get object metadata |
| DELETE | `/:bucket/:key` | Delete object |

### Utility

| Method | Endpoint | Description |
|---------|-----------|-------------|
| GET | `/health` | Server health check |

## 💻 Usage Examples

### With AWS SDK

```javascript
const AWS = require('aws-sdk');

const s3 = new AWS.S3({
  endpoint: 'http://localhost:4569',
  accessKeyId: 'any-key',
  secretAccessKey: 'any-secret',
  region: 'us-east-1',
  s3ForcePathStyle: true,
  signatureVersion: 'v4'
});

// List buckets
await s3.listBuckets().promise();

// Upload file
await s3.putObject({
  Bucket: 'uploads',
  Key: 'photos/APP001.jpg',
  Body: fileBuffer
}).promise();

// Get file
const result = await s3.getObject({
  Bucket: 'uploads',
  Key: 'photos/APP001.jpg'
}).promise();
```

### With cURL

```bash
# List buckets
curl http://localhost:4569/

# Create bucket
curl -X PUT http://localhost:4569/uploads

# Upload file
curl -X PUT http://localhost:4569/uploads/photos/APP001.jpg \
  -H "Content-Type: image/jpeg" \
  --data-binary @APP001.jpg

# Get file
curl http://localhost:4569/uploads/photos/APP001.jpg

# Health check
curl http://localhost:4569/health
```

## 🔧 Integration with Weshine Project

### 1. Update Environment Variables

```bash
# In your exam platform .env
S3_ENDPOINT=http://localhost:4569
AWS_ACCESS_KEY_ID=local-key
AWS_SECRET_ACCESS_KEY=local-secret
AWS_REGION=us-east-1
S3_FORCE_PATH_STYLE=true
```

### 2. Migrate Existing Files

```bash
# Copy existing uploads to S3 server storage
cp -r /path/to/exam-platform/uploads/storage/buckets/uploads/
```

### 3. Start Services

```bash
# Terminal 1: Start S3 server
cd sbyte-local-node-s3
npm start

# Terminal 2: Start exam platform
cd /path/to/exam-platform
npm start
```

## 🎯 Benefits

- **🚀 Fast Development** - No network latency
- **💾 Local Data** - Full control over storage
- **🔄 Hot Reload** - Development mode with nodemon
- **🛡️ Secure** - CORS and validation
- **📊 Monitoring** - Built-in health checks
- **🔌 Compatible** - Drop-in replacement for AWS S3

## 📝 Notes

- Data persists in `./storage/buckets/` directory
- No authentication required (development mode)
- Supports all major S3 operations
- Compatible with existing AWS SDK code
- Perfect for testing and development

## 🐛 Troubleshooting

**Port already in use:**
```bash
lsof -ti:4569 | xargs kill -9
```

**Permission denied:**
```bash
chmod +x server.js
```

**CORS issues:**
- Update CORS origins in server.js
- Check frontend URL matches allowed origins
