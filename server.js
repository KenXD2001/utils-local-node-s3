require('dotenv').config();
const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs-extra');
const path = require('path');
const cors = require('cors');
const { URL } = require('url');

const app = express();
const PORT = process.env.PORT || 4569;

// AWS S3-compatible authentication middleware
const awsAuth = (req, res, next) => {
  // Set AWS S3 compatible headers
  res.set('x-amz-request-id', crypto.randomUUID());
  res.set('x-amz-id-2', crypto.randomUUID());
  res.set('Server', 'AmazonS3');
  
  // Basic AWS signature validation (simplified for local development)
  const authHeader = req.get('Authorization');
  if (authHeader && process.env.NODE_ENV === 'production') {
    // In production, you'd implement proper AWS signature validation here
    // For local development, we'll accept any auth header
  }
  
  next();
};

// AWS S3-compatible XML response helpers
const createAWSErrorResponse = (code, message, resource) => {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Error>
  <Code>${code}</Code>
  <Message>${message}</Message>
  <Resource>${resource}</Resource>
  <RequestId>${crypto.randomUUID()}</RequestId>
</Error>`;
};

const createListBucketsResponse = (buckets) => {
  const bucketList = buckets.map(bucket => 
    `    <Bucket>
      <Name>${bucket.Name}</Name>
      <CreationDate>${bucket.CreationDate}</CreationDate>
    </Bucket>`
  ).join('\n');
  
  return `<?xml version="1.0" encoding="UTF-8"?>
<ListAllMyBucketsResult>
  <Owner>
    <ID>local-s3-owner</ID>
    <DisplayName>Local S3 Owner</DisplayName>
  </Owner>
  <Buckets>
${bucketList}
  </Buckets>
</ListAllMyBucketsResult>`;
};

const createListObjectsResponse = (bucket, objects) => {
  const objectList = objects.map(obj => 
    `    <Contents>
      <Key>${obj.Key}</Key>
      <LastModified>${obj.LastModified}</LastModified>
      <ETag>${obj.ETag}</ETag>
      <Size>${obj.Size}</Size>
      <StorageClass>STANDARD</StorageClass>
    </Contents>`
  ).join('\n');
  
  return `<?xml version="1.0" encoding="UTF-8"?>
<ListBucketResult>
  <Name>${bucket}</Name>
  <Prefix></Prefix>
  <Marker></Marker>
  <MaxKeys>1000</MaxKeys>
  <IsTruncated>false</IsTruncated>
${objectList}
</ListBucketResult>`;
};

// Middleware
const allowedOrigins = (process.env.CORS_ORIGINS || '').split(',').map(origin => origin.trim()).filter(Boolean);
const allowAllOrigins = process.env.ALLOW_ALL_ORIGINS === 'true';
app.use(cors({
  origin: allowAllOrigins ? true : (origin, callback) => {
    if (!origin) {
      return callback(null, true);
    }
    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Not allowed by CORS'));
  },
  credentials: process.env.CORS_CREDENTIALS === 'true'
}));
app.use(express.json({ limit: process.env.MAX_BODY_SIZE || '50mb' }));
app.use(express.urlencoded({ extended: true, limit: process.env.MAX_BODY_SIZE || '50mb' }));

// Raw body parser for binary data
app.use(express.raw({ type: '*/*', limit: process.env.MAX_FILE_SIZE || '50mb' }));

// Apply AWS authentication to all S3 routes
app.use('/health', awsAuth);
app.use('/', awsAuth);

// Storage directory
const STORAGE_DIR = path.resolve(process.env.STORAGE_DIR || path.join(__dirname, 'storage'));
const BUCKETS_DIR = path.resolve(process.env.BUCKETS_DIR || path.join(STORAGE_DIR, 'buckets'));

// Ensure storage directories exist
fs.ensureDirSync(STORAGE_DIR);
fs.ensureDirSync(BUCKETS_DIR);

// In-memory storage for objects
const objects = new Map();

// Helper functions
const getBucketPath = (bucket) => path.join(BUCKETS_DIR, bucket);
const getObjectPath = (bucket, key) => path.join(getBucketPath(bucket), key);
const generateETag = (data) => `"${crypto.createHash('md5').update(data).digest('hex')}"`;
const generateLastModified = () => new Date().toUTCString();

// Initialize buckets
const ensureBucket = async (bucket) => {
  const bucketPath = getBucketPath(bucket);
  await fs.ensureDir(bucketPath);
  
  // Load existing objects from filesystem recursively
  if (!objects.has(bucket)) {
    objects.set(bucket, new Map());
    try {
      await loadFilesRecursively(bucketPath, '', bucket);
    } catch (error) {
      console.log(`No existing files to load for bucket ${bucket}`);
    }
  }
};

// Recursively load files from subdirectories
const loadFilesRecursively = async (dirPath, keyPrefix, bucket) => {
  try {
    const items = await fs.readdir(dirPath);
    
    for (const item of items) {
      const itemPath = path.join(dirPath, item);
      const stats = await fs.stat(itemPath);
      
      if (stats.isDirectory()) {
        // Recursively load subdirectory
        await loadFilesRecursively(itemPath, `${keyPrefix}${item}/`, bucket);
      } else {
        // Load file
        const data = await fs.readFile(itemPath);
        const key = `${keyPrefix}${item}`;
        objects.get(bucket).set(key, {
          data,
          etag: generateETag(data),
          lastModified: stats.mtime.toUTCString(),
          size: stats.size
        });
        console.log(`Loaded file: ${key}`);
      }
    }
  } catch (error) {
    console.log(`Error loading directory ${dirPath}:`, error.message);
  }
};

// S3-compatible endpoints

// Health check (must be before bucket routes)
app.get('/health', (req, res) => {
  res.json({ 
    status: 'healthy', 
    timestamp: new Date().toISOString(),
    buckets: Array.from(objects.keys())
  });
});

// List buckets (AWS S3 compatible XML response)
app.get('/', async (req, res) => {
  try {
    const buckets = await fs.readdir(BUCKETS_DIR);
    const bucketData = buckets.map(name => ({
      Name: name,
      CreationDate: new Date().toISOString().replace(/\.\d{3}/, '') + 'Z'
    }));
    
    // Check if client wants XML response (AWS SDK default)
    const acceptHeader = req.get('Accept') || '';
    if (acceptHeader.includes('application/xml') || acceptHeader.includes('*/*')) {
      res.set('Content-Type', 'application/xml');
      res.send(createListBucketsResponse(bucketData));
    } else {
      // Fallback to JSON for browser requests
      res.json({
        Buckets: bucketData
      });
    }
  } catch (error) {
    res.status(500).set('Content-Type', 'application/xml')
       .send(createAWSErrorResponse('InternalError', error.message, '/'));
  }
});

// Create bucket
app.put('/:bucket', async (req, res) => {
  try {
    const { bucket } = req.params;
    await ensureBucket(bucket);
    res.status(200).send();
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// List objects in bucket (AWS S3 compatible XML response)
app.get('/:bucket', async (req, res) => {
  try {
    const { bucket } = req.params;
    await ensureBucket(bucket);
    
    const bucketObjects = Array.from(objects.get(bucket).entries()).map(([key, obj]) => ({
      Key: key,
      LastModified: new Date(obj.lastModified).toISOString().replace(/\.\d{3}/, '') + 'Z',
      ETag: obj.etag,
      Size: obj.size,
      StorageClass: 'STANDARD'
    }));
    
    // Check if client wants XML response (AWS SDK default)
    const acceptHeader = req.get('Accept') || '';
    if (acceptHeader.includes('application/xml') || acceptHeader.includes('*/*')) {
      res.set('Content-Type', 'application/xml');
      res.send(createListObjectsResponse(bucket, bucketObjects));
    } else {
      // Fallback to JSON for browser requests
      res.json({
        Contents: bucketObjects,
        IsTruncated: false,
        MaxKeys: bucketObjects.length,
        CommonPrefixes: []
      });
    }
  } catch (error) {
    res.status(500).set('Content-Type', 'application/xml')
       .send(createAWSErrorResponse('InternalError', error.message, `/${req.params.bucket}`));
  }
});

// Get object with AWS S3 compatible headers
app.get('/:bucket/:key(*)', async (req, res) => {
  try {
    const { bucket, key } = req.params;
    await ensureBucket(bucket);
    
    const obj = objects.get(bucket).get(key);
    if (!obj) {
      res.status(404).set('Content-Type', 'application/xml')
         .send(createAWSErrorResponse('NoSuchKey', 'The specified key does not exist.', `/${bucket}/${key}`));
      return;
    }
    
    // AWS S3 compatible headers
    res.set('ETag', obj.etag);
    res.set('Last-Modified', obj.lastModified);
    res.set('Content-Type', getContentType(key));
    res.set('Content-Length', obj.size);
    res.set('Accept-Ranges', 'bytes');
    res.set('x-amz-storage-class', 'STANDARD');
    res.set('x-amz-request-id', crypto.randomUUID());
    
    res.send(obj.data);
  } catch (error) {
    res.status(500).set('Content-Type', 'application/xml')
       .send(createAWSErrorResponse('InternalError', error.message, `/${req.params.bucket}/${req.params.key}`));
  }
});

// Put object with AWS S3 compatible response
app.put('/:bucket/:key(*)', async (req, res) => {
  try {
    const { bucket, key } = req.params;
    await ensureBucket(bucket);
    
    let data;
    let etag;
    
    // Check if this is a multipart form upload
    const contentType = req.get('Content-Type') || '';
    if (contentType.includes('multipart/form-data')) {
      // Handle multipart form data
      const multer = require('multer');
      const upload = multer({ storage: multer.memoryStorage() }).single('file');
      
      upload(req, res, async (err) => {
        if (err) {
          res.status(400).set('Content-Type', 'application/xml')
             .send(createAWSErrorResponse('InvalidRequest', err.message, `/${bucket}/${key}`));
          return;
        }
        
        try {
          let uploadData;
          if (req.file) {
            uploadData = req.file.buffer;
          } else {
            uploadData = Buffer.from(JSON.stringify(req.body));
          }
          
          const uploadEtag = generateETag(uploadData);
          
          // Save to filesystem
          const filePath = getObjectPath(bucket, key);
          await fs.ensureDir(path.dirname(filePath));
          await fs.writeFile(filePath, uploadData);
          
          // Update in-memory storage
          objects.get(bucket).set(key, {
            data: uploadData,
            etag: uploadEtag,
            lastModified: generateLastModified(),
            size: uploadData.length
          });
          
          // AWS S3 compatible response
          res.set('ETag', uploadEtag);
          res.set('x-amz-request-id', crypto.randomUUID());
          res.set('x-amz-version-id', crypto.randomUUID());
          res.status(200).send();
        } catch (error) {
          res.status(500).set('Content-Type', 'application/xml')
             .send(createAWSErrorResponse('InternalError', error.message, `/${bucket}/${key}`));
        }
      });
      return;
    } else {
      // Handle raw body upload (AWS SDK)
      data = req.body;
      if (!Buffer.isBuffer(data)) {
        data = Buffer.from(data);
      }
      etag = generateETag(data);
    }
    
    // Save to filesystem
    const filePath = getObjectPath(bucket, key);
    await fs.ensureDir(path.dirname(filePath));
    await fs.writeFile(filePath, data);
    
    // Update in-memory storage
    objects.get(bucket).set(key, {
      data,
      etag,
      lastModified: generateLastModified(),
      size: data.length
    });
    
    // AWS S3 compatible response
    res.set('ETag', etag);
    res.set('x-amz-request-id', crypto.randomUUID());
    res.set('x-amz-version-id', crypto.randomUUID());
    res.status(200).send();
  } catch (error) {
    res.status(500).set('Content-Type', 'application/xml')
       .send(createAWSErrorResponse('InternalError', error.message, `/${req.params.bucket}/${req.params.key}`));
  }
});

// Delete object with AWS S3 compatible response
app.delete('/:bucket/:key(*)', async (req, res) => {
  try {
    const { bucket, key } = req.params;
    await ensureBucket(bucket);
    
    const obj = objects.get(bucket).get(key);
    if (!obj) {
      res.status(404).set('Content-Type', 'application/xml')
         .send(createAWSErrorResponse('NoSuchKey', 'The specified key does not exist.', `/${bucket}/${key}`));
      return;
    }
    
    // Delete from filesystem
    const filePath = getObjectPath(bucket, key);
    await fs.remove(filePath);
    
    // Remove from in-memory storage
    objects.get(bucket).delete(key);
    
    // AWS S3 returns 204 with no content for successful delete
    res.status(204).set('x-amz-request-id', crypto.randomUUID()).send();
  } catch (error) {
    res.status(500).set('Content-Type', 'application/xml')
       .send(createAWSErrorResponse('InternalError', error.message, `/${req.params.bucket}/${req.params.key}`));
  }
});

// Head object with AWS S3 compatible headers
app.head('/:bucket/:key(*)', async (req, res) => {
  try {
    const { bucket, key } = req.params;
    await ensureBucket(bucket);
    
    const obj = objects.get(bucket).get(key);
    if (!obj) {
      res.status(404).set('Content-Type', 'application/xml')
         .send(createAWSErrorResponse('NoSuchKey', 'The specified key does not exist.', `/${bucket}/${key}`));
      return;
    }
    
    // AWS S3 compatible headers
    res.set('ETag', obj.etag);
    res.set('Last-Modified', obj.lastModified);
    res.set('Content-Type', getContentType(key));
    res.set('Content-Length', obj.size);
    res.set('Accept-Ranges', 'bytes');
    res.set('x-amz-storage-class', 'STANDARD');
    res.set('x-amz-request-id', crypto.randomUUID());
    res.status(200).send();
  } catch (error) {
    res.status(500).send();
  }
});

// Helper function to determine content type
function getContentType(key) {
  const ext = path.extname(key).toLowerCase();
  const types = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.pdf': 'application/pdf',
    '.txt': 'text/plain',
    '.json': 'application/json',
    '.csv': 'text/csv'
  };
  return types[ext] || 'application/octet-stream';
}

// Error handling middleware (AWS S3 compatible)
app.use((error, req, res, next) => {
  console.error('Server error:', error);
  res.status(500).set('Content-Type', 'application/xml')
     .send(createAWSErrorResponse('InternalError', error.message, req.url));
});

// 404 handler (AWS S3 compatible)
app.use((req, res) => {
  res.status(404).set('Content-Type', 'application/xml')
     .send(createAWSErrorResponse('NoSuchBucket', 'The specified bucket does not exist.', req.url));
});

// Start server
app.listen(PORT, () => {
  const HOST = process.env.HOST || 'localhost';
  const IP = process.env.IP || 'localhost';
  console.log(`🚀 Local S3 Server running on port ${PORT}`);
  console.log(`📁 Storage directory: ${STORAGE_DIR}`);
  console.log(`🌐 Health check: http://${HOST}:${PORT}/health`);
  console.log(`🔧 S3-compatible endpoint: http://${IP}:${PORT}`);
  console.log('');
  console.log('Available buckets:');
  console.log('- GET  /                    - List buckets');
  console.log('- PUT  /:bucket             - Create bucket');
  console.log('- GET  /:bucket             - List objects');
  console.log('- GET  /:bucket/:key         - Get object');
  console.log('- PUT  /:bucket/:key         - Put object');
  console.log('- HEAD /:bucket/:key         - Head object');
  console.log('- DELETE /:bucket/:key       - Delete object');
});
