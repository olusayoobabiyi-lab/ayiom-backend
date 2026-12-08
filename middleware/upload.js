import multer from "multer";
import { ApiError } from "../utils/apiResponse.js";
import "dotenv/config";
import { env } from "../config/env.js"

const storage = multer.memoryStorage();
const fileSize = parseInt(env.FILE_UPLOAD_SIZE, 10) || 10;
const mediaFileSize = Math.max(fileSize, 50);

export const upload = multer({
  storage,
  limits: {
    fileSize: fileSize * 1024 * 1024, // Image upload limit
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new ApiError(400, "Only image files are allowed!"), false);
    }
  },
});

export const uploadMedia = multer({
  storage,
  limits: {
    fileSize: mediaFileSize * 1024 * 1024, // Supports short videos up to 50MB+
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/") || file.mimetype.startsWith("video/")) {
      cb(null, true);
    } else {
      cb(new ApiError(400, "Only image and video files are allowed!"), false);
    }
  },
});
