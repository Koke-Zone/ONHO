const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '../../public/uploads');

function storage(sub) {
  const dir = path.join(ROOT, sub);
  fs.mkdirSync(dir, { recursive: true });
  return multer.diskStorage({
    destination: dir,
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '');
      cb(null, `${Date.now()}-${crypto.randomBytes(5).toString('hex')}${ext}`);
    },
  });
}

const MIME = {
  docs: ['application/pdf', 'image/jpeg', 'image/png'],
  images: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml', 'image/avif', 'video/mp4'],
};

function uploader(sub, kind, maxMb) {
  return multer({
    storage: storage(sub),
    limits: { fileSize: maxMb * 1024 * 1024, files: 6 },
    fileFilter: (req, file, cb) => {
      if (MIME[kind].includes(file.mimetype)) return cb(null, true);
      const err = new Error(kind === 'docs' ? 'Supported formats: PDF, JPG, PNG.' : 'Unsupported file type.');
      err.userFacing = true;
      cb(err);
    },
  });
}

const publicUrl = (sub, filename) => `/uploads/${sub}/${filename}`;

/** Count pages of an uploaded PDF (images count as one page). */
async function countPages(filePath, mime) {
  if (mime !== 'application/pdf') return 1;
  const { PDFDocument } = require('pdf-lib');
  try {
    const doc = await PDFDocument.load(fs.readFileSync(filePath), { ignoreEncryption: true });
    return doc.getPageCount();
  } catch {
    return 1;
  }
}

module.exports = { uploader, publicUrl, countPages, ROOT };
